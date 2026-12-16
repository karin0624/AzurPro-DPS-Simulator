import { readdirSync, readFileSync, realpathSync } from "node:fs";
import { SourceMap } from "node:module";
import { extname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { convertToTSX } from "@astrojs/compiler";
import { TokenType, tokenize } from "@csstools/css-tokenizer";
import ts from "typescript";

const root = fileURLToPath(new URL("../", import.meta.url));
const characters = join(root, "src", "simulation", "characters");
const actorSource = join(root, "src", "simulation", "types.ts");
const sourceExtensions = new Set([
  ".astro",
  ".cjs",
  ".css",
  ".cts",
  ".js",
  ".jsx",
  ".mjs",
  ".mts",
  ".ts",
  ".tsx",
]);
const identityFields = new Set(["id", "name"]);

function sourceFiles(directory) {
  return readdirSync(directory, { recursive: true, withFileTypes: true })
    .filter(
      (entry) => entry.isFile() && sourceExtensions.has(extname(entry.name)),
    )
    .map((entry) => join(entry.parentPath, entry.name))
    .sort();
}

function inside(directory, path) {
  const fromCharacters = relative(directory, path);
  return (
    fromCharacters !== ".." &&
    !fromCharacters.startsWith(`..${sep}`) &&
    !isAbsolute(fromCharacters)
  );
}

const requestedPaths = process.argv.slice(2);
const paths = requestedPaths.length
  ? [...new Set(requestedPaths.map((path) => realpathSync(resolve(path))))]
  : [
      ...sourceFiles(join(root, "src")),
      ...sourceFiles(join(root, "scripts")),
      ...sourceFiles(join(root, "tests")),
    ];
const definitions = sourceFiles(characters).filter(
  (path) => extname(path) !== ".css",
);
const generatedAstro = new Map();
for (const path of paths) {
  if (extname(path) !== ".astro") continue;
  const source = readFileSync(path, "utf8");
  const { code, map } = await convertToTSX(source, { filename: path });
  generatedAstro.set(`${path}.tsx`, { code, map: new SourceMap(map) });
}

function sourcePath(path) {
  return extname(path) === ".astro" ? `${path}.tsx` : path;
}

const compilerOptions = {
  allowJs: true,
  allowImportingTsExtensions: true,
  jsx: ts.JsxEmit.Preserve,
  module: ts.ModuleKind.NodeNext,
  noEmit: true,
  strict: true,
  types: [],
};
const host = ts.createCompilerHost(compilerOptions);
const getSourceFile = host.getSourceFile.bind(host);
host.getSourceFile = (path, ...args) => {
  const astro = generatedAstro.get(path);
  return astro
    ? ts.createSourceFile(path, astro.code, ts.ScriptTarget.Latest, true)
    : getSourceFile(path, ...args);
};
const program = ts.createProgram(
  [
    ...new Set([
      actorSource,
      ...definitions,
      ...paths.filter((path) => extname(path) !== ".css").map(sourcePath),
    ]),
  ],
  compilerOptions,
  host,
);
const checker = program.getTypeChecker();
const actorDefinition = program
  .getSourceFile(actorSource)
  .statements.find(
    (node) => ts.isTypeAliasDeclaration(node) && node.name.text === "Actor",
  );
const actorType = checker.getTypeAtLocation(actorDefinition);

function walk(node, visit) {
  visit(node);
  ts.forEachChild(node, (child) => walk(child, visit));
}

function unwrap(node) {
  while (
    node &&
    (ts.isParenthesizedExpression(node) ||
      ts.isAsExpression(node) ||
      ts.isTypeAssertionExpression(node) ||
      ts.isSatisfiesExpression(node) ||
      ts.isNonNullExpression(node))
  ) {
    node = node.expression;
  }
  return node;
}

function declarationFor(node) {
  let symbol = checker.getSymbolAtLocation(node);
  if (symbol?.flags & ts.SymbolFlags.Alias)
    symbol = checker.getAliasedSymbol(symbol);
  return symbol?.valueDeclaration;
}

function staticString(node, followIdentifiers = true, seen = new Set()) {
  node = unwrap(node);
  if (!node || seen.has(node)) return undefined;
  seen.add(node);
  if (ts.isStringLiteralLike(node)) return node.text;
  if (
    ts.isBinaryExpression(node) &&
    node.operatorToken.kind === ts.SyntaxKind.PlusToken
  ) {
    const left = staticString(node.left, followIdentifiers, new Set(seen));
    const right = staticString(node.right, followIdentifiers, new Set(seen));
    if (left !== undefined && right !== undefined) return left + right;
  }
  if (
    followIdentifiers &&
    (ts.isIdentifier(node) || ts.isPropertyAccessExpression(node))
  ) {
    return staticString(declarationFor(node)?.initializer, true, seen);
  }
  if (ts.isTemplateExpression(node)) {
    let value = node.head.text;
    for (const span of node.templateSpans) {
      const item = staticString(
        span.expression,
        followIdentifiers,
        new Set(seen),
      );
      if (item === undefined) return undefined;
      value += item + span.literal.text;
    }
    return value;
  }
  return undefined;
}

function propertyName(node) {
  if (!node) return undefined;
  if (ts.isIdentifier(node) || ts.isStringLiteralLike(node)) return node.text;
  if (ts.isComputedPropertyName(node)) return staticString(node.expression);
  return undefined;
}

function objectProperty(object, name, seen = new Set()) {
  object = unwrap(object);
  if (!object || seen.has(object)) return undefined;
  seen.add(object);
  if (ts.isIdentifier(object)) {
    const declaration = declarationFor(object);
    return objectProperty(declaration?.initializer, name, seen);
  }
  if (!ts.isObjectLiteralExpression(object)) return undefined;
  for (const property of [...object.properties].reverse()) {
    if (ts.isSpreadAssignment(property)) {
      const value = objectProperty(property.expression, name, new Set(seen));
      if (value) return value;
    }
    if (propertyName(property.name) !== name) continue;
    if (ts.isPropertyAssignment(property)) return property.initializer;
    if (ts.isShorthandPropertyAssignment(property)) {
      return checker.getShorthandAssignmentValueSymbol(property)
        ?.valueDeclaration?.initializer;
    }
  }
  return undefined;
}

const ids = new Set();
const names = new Set();
const characterDeclarations = new Map();
for (const path of definitions) {
  const source = program.getSourceFile(path);
  if (!source) continue;
  walk(source, (node) => {
    if (!ts.isVariableDeclaration(node) && !ts.isExportAssignment(node)) return;
    const value = node.initializer ?? node.expression;
    const actor = objectProperty(value, "actor");
    if (
      !actor ||
      (!objectProperty(value, "normalAttack") &&
        checker.getTypeAtLocation(node).aliasSymbol?.name !== "Character")
    )
      return;
    const id = staticString(objectProperty(actor, "id"));
    const name = staticString(objectProperty(actor, "name"));
    if (!id || !name) {
      throw new Error(
        `${relative(root, path)} のキャラクターの名前と ID を取得できません。`,
      );
    }
    ids.add(id);
    names.add(name);
    characterDeclarations.set(node, name);
  });
}
if (!ids.size) throw new Error("キャラクターの名前と ID を取得できません。");

const idsInText = new RegExp(
  `(?<![\\w])(?:${[...ids].map(RegExp.escape).join("|")})(?![\\w])`,
  "iu",
);
const namesInText = [...names].map((name) => {
  const katakana = "[\\p{Script=Katakana}ー]";
  return new RegExp(
    `${/^[\p{Script=Katakana}ー]/u.test(name) ? `(?<!${katakana})` : ""}${RegExp.escape(name)}${/[\p{Script=Katakana}ー]$/u.test(name) ? `(?!${katakana})` : ""}`,
    "u",
  );
});

function actorMember(node) {
  if (ts.isPropertyAccessExpression(node)) return node.name.text;
  if (ts.isElementAccessExpression(node))
    return staticString(node.argumentExpression);
  return undefined;
}

function isActorType(type) {
  if (
    type === actorType ||
    (type.aliasSymbol && type.aliasSymbol === actorType.aliasSymbol)
  )
    return true;
  if (type.isUnionOrIntersection()) return type.types.some(isActorType);
  if (
    type.flags &
    (ts.TypeFlags.Any | ts.TypeFlags.Unknown | ts.TypeFlags.Never)
  )
    return false;
  return (
    !!(type.flags & (ts.TypeFlags.Object | ts.TypeFlags.TypeParameter)) &&
    checker.isTypeAssignableTo(type, actorType)
  );
}

function bindingIsActor(pattern) {
  const parent = pattern.parent;
  const type = checker.getTypeAtLocation(pattern);
  if (isActorType(type)) return true;
  if (
    !(type.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) &&
    !ts.isVariableDeclaration(parent)
  )
    return false;
  if (ts.isBindingElement(parent))
    return propertyName(parent.propertyName) === "actor";
  return Boolean(parent.initializer && actorExpression(parent.initializer));
}

function actorExpression(node, seen = new Set()) {
  node = unwrap(node);
  const type = checker.getTypeAtLocation(node);
  if (isActorType(type)) return true;
  if (actorMember(node) === "actor") {
    const owner = unwrap(node.expression);
    if (
      actorMember(owner) === "character" ||
      (ts.isIdentifier(owner) && owner.text === "character")
    )
      return true;
  }
  if (!(type.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown))) return false;
  if (seen.has(node)) return false;
  seen.add(node);
  if (actorMember(node) === "actor") return true;
  if (ts.isObjectLiteralExpression(node))
    return node.properties.some(
      (p) => ts.isSpreadAssignment(p) && actorExpression(p.expression, seen),
    );
  if (!ts.isIdentifier(node)) return false;
  if (node.text === "actor") return true;
  const declaration = declarationFor(node);
  if (declaration && ts.isBindingElement(declaration)) {
    return (
      propertyName(declaration.propertyName ?? declaration.name) === "actor"
    );
  }
  return Boolean(
    declaration?.initializer && actorExpression(declaration.initializer, seen),
  );
}

function identityKey(node) {
  const key = actorMember(node);
  if (identityFields.has(key)) return key;
  if (!ts.isElementAccessExpression(node)) return;
  const type = checker.getTypeAtLocation(node.argumentExpression);
  const types = type.isUnion() ? type.types : [type];
  return types.find((t) => t.isStringLiteral() && identityFields.has(t.value))
    ?.value;
}

function assignedActorFields(pattern, isActor, report) {
  pattern = unwrap(pattern);
  if (!ts.isObjectLiteralExpression(pattern)) return;
  for (const property of pattern.properties) {
    const key = propertyName(property.name);
    if (isActor && identityFields.has(key))
      report(property.name, actorMessage(key));
    if (ts.isPropertyAssignment(property)) {
      assignedActorFields(property.initializer, key === "actor", report);
    }
  }
}

function actorMessage(key) {
  return `actor の ${key} を直接参照しています。`;
}

function characterImport(node) {
  let symbol = checker.getSymbolAtLocation(node);
  if (symbol?.flags & ts.SymbolFlags.Alias)
    symbol = checker.getAliasedSymbol(symbol);
  return symbol?.declarations
    ?.map((declaration) => characterDeclarations.get(declaration))
    .find(Boolean);
}

function importsCharacter(node) {
  if (ts.isImportSpecifier(node) || ts.isExportSpecifier(node)) {
    const parent = node.parent.parent;
    if (
      node.isTypeOnly ||
      (ts.isImportClause(parent)
        ? parent.phaseModifier === ts.SyntaxKind.TypeKeyword
        : parent.isTypeOnly)
    )
      return undefined;
    return characterImport(node.name);
  }
  if (
    ts.isImportClause(node) &&
    node.phaseModifier !== ts.SyntaxKind.TypeKeyword &&
    node.name
  ) {
    return characterImport(node.name);
  }
  const modulePath =
    ts.isNamespaceImport(node) &&
    node.parent.phaseModifier !== ts.SyntaxKind.TypeKeyword
      ? node.parent.parent.moduleSpecifier
      : ts.isExportDeclaration(node) &&
          !node.isTypeOnly &&
          (!node.exportClause || ts.isNamespaceExport(node.exportClause))
        ? node.moduleSpecifier
        : ts.isCallExpression(node) &&
            node.expression.kind === ts.SyntaxKind.ImportKeyword
          ? node.arguments[0]
          : undefined;
  if (!modulePath) return undefined;
  const module = checker.getSymbolAtLocation(modulePath);
  if (!module) return undefined;
  for (let symbol of checker.getExportsOfModule(module)) {
    if (symbol.flags & ts.SymbolFlags.Alias)
      symbol = checker.getAliasedSymbol(symbol);
    const name = symbol.declarations
      ?.map((declaration) => characterDeclarations.get(declaration))
      .find(Boolean);
    if (name) return name;
  }
  return undefined;
}

function isModulePath(node) {
  const parent = node.parent;
  if (!parent) return false;
  if (
    ts.isImportDeclaration(parent) ||
    ts.isExportDeclaration(parent) ||
    ts.isExternalModuleReference(parent)
  )
    return true;
  if (ts.isLiteralTypeNode(parent) && ts.isImportTypeNode(parent.parent))
    return true;
  return (
    ts.isCallExpression(parent) &&
    (parent.expression.kind === ts.SyntaxKind.ImportKeyword ||
      (ts.isIdentifier(parent.expression) &&
        parent.expression.text === "require"))
  );
}

function literalValue(node) {
  if (ts.isRegularExpressionLiteral(node)) return node.text;
  if (
    ts.isStringLiteralLike(node) ||
    ts.isJsxText(node) ||
    ts.isTemplateLiteralToken(node)
  ) {
    return isModulePath(node) ? undefined : node.text;
  }
  if (ts.isTemplateExpression(node) || ts.isBinaryExpression(node)) {
    return isModulePath(node) ? undefined : staticString(node, false);
  }
  if (!ts.isIdentifier(node)) return undefined;
  const parent = node.parent;
  if (!parent || (parent.name !== node && parent.propertyName !== node))
    return undefined;
  if (
    ts.isPropertyAccessExpression(parent) ||
    ts.isPropertyAssignment(parent) ||
    ts.isShorthandPropertyAssignment(parent) ||
    (ts.isBindingElement(parent) &&
      ts.isObjectBindingPattern(parent.parent) &&
      !parent.propertyName) ||
    ts.isPropertyDeclaration(parent)
  )
    return node.text;
  return undefined;
}

function characterIn(value) {
  return (
    idsInText.exec(value)?.[0] ??
    namesInText.map((pattern) => pattern.exec(value)?.[0]).find(Boolean)
  );
}

function literalMessage(match) {
  return `キャラクター固有の名前または ID「${match}」を直接記述しています。`;
}

function emit(file, line, column, message) {
  const output = `${file}:${line + 1}:${column + 1} ${message}`;
  console.error(output);
  process.exitCode = 1;
}

function lintCss(path) {
  const css = readFileSync(path, "utf8");
  const file = relative(process.cwd(), path);
  const textTokens = new Set([
    TokenType.Ident,
    TokenType.Hash,
    TokenType.String,
    TokenType.URL,
  ]);
  for (const [type, , offset, , data] of tokenize({ css })) {
    if (!textTokens.has(type)) continue;
    const value = data.value.replace(/^(?:--|character-|member-)/u, "");
    const match = characterIn(value);
    if (!match) continue;
    const lines = css.slice(0, offset).split(/\r\n?|\n/u);
    emit(file, lines.length - 1, lines.at(-1).length, literalMessage(match));
  }
}

function lint(path) {
  const astro = generatedAstro.get(sourcePath(path));
  const source = program.getSourceFile(sourcePath(path));
  if (!source) throw new Error(`${path} を検査できません。`);
  const file = relative(process.cwd(), path);
  const reported = new Set();

  function report(node, message) {
    const { line, character } = source.getLineAndCharacterOfPosition(
      node.getStart(source),
    );
    const original = astro?.map.findEntry(line, character);
    const originalLine = original?.originalLine ?? line;
    const originalColumn = original?.originalColumn ?? character;
    const key = `${originalLine}:${originalColumn} ${message}`;
    if (reported.has(key)) return;
    reported.add(key);
    emit(file, originalLine, originalColumn, message);
  }

  walk(source, (node) => {
    const imported = importsCharacter(node);
    if (imported)
      report(
        node,
        `キャラクター「${imported}」を個別にインポートまたは再エクスポートしています。`,
      );
    const key = identityKey(node);
    if (key && actorExpression(node.expression)) {
      report(node, actorMessage(key));
    }
    if (ts.isBindingElement(node) && ts.isObjectBindingPattern(node.parent)) {
      const field = propertyName(node.propertyName ?? node.name);
      if (identityFields.has(field) && bindingIsActor(node.parent)) {
        report(node, actorMessage(field));
      }
    }
    if (
      ts.isBinaryExpression(node) &&
      node.operatorToken.kind === ts.SyntaxKind.EqualsToken
    ) {
      const left = unwrap(node.left);
      if (ts.isObjectLiteralExpression(left)) {
        assignedActorFields(left, actorExpression(node.right), report);
      }
    }

    const value = literalValue(node);
    const match = value && characterIn(value);
    if (match) report(node, literalMessage(match));
  });
}

for (const path of paths) {
  if (
    inside(characters, path) ||
    inside(join(root, "tests", "characters"), path)
  )
    continue;
  if (extname(path) === ".css") lintCss(path);
  else lint(path);
}
