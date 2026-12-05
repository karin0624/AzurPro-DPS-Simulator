import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { extname } from "node:path";
import { parse as parseAstro } from "@astrojs/compiler";
import { parse } from "@babel/parser";
import { TokenType, tokenize } from "@csstools/css-tokenizer";
import { parseDocument, visit } from "yaml";

function scriptHasComments(source, jsx = false) {
  return (
    parse(source, {
      sourceType: "unambiguous",
      plugins: jsx ? ["typescript", "jsx"] : ["typescript"],
    }).comments.length > 0
  );
}

function cssHasComments(source) {
  return tokenize({ css: source }).some(([type]) => type === TokenType.Comment);
}

function yamlHasComments(source) {
  const document = parseDocument(source);
  let hasComments = Boolean(document.comment || document.commentBefore);
  visit(document, (_, node) => {
    hasComments ||= Boolean(node?.comment || node?.commentBefore);
  });
  return hasComments;
}

function expressionHasComments(source) {
  return scriptHasComments(`[${source}\n]`);
}

function astroNodeHasComments(node) {
  const children = node.children ?? [];
  if (node.type === "comment") return true;
  if (node.type === "frontmatter") return scriptHasComments(node.value);
  if (
    node.attributes?.some((attribute) => {
      if (attribute.kind === "template-literal")
        return expressionHasComments(attribute.raw);
      if (attribute.kind === "spread")
        return expressionHasComments(`...${attribute.name}`);
      return (
        ["expression", "shorthand"].includes(attribute.kind) &&
        expressionHasComments(attribute.value || attribute.name)
      );
    })
  )
    return true;
  if (node.type === "expression") {
    const expression = children
      .map((child) => (child.type === "text" ? child.value : "null"))
      .join("");
    if (expressionHasComments(expression)) return true;
  }
  if (node.name === "style" || node.name === "script") {
    const body = children.map((child) => child.value).join("");
    return node.name === "style"
      ? cssHasComments(body)
      : scriptHasComments(body);
  }
  return children.some(astroNodeHasComments);
}

async function markupHasComments(source) {
  const { ast } = await parseAstro(source);
  return astroNodeHasComments(ast);
}

const checks = new Map([
  ...[".js", ".cjs", ".mjs", ".ts", ".cts", ".mts"].map((extension) => [
    extension,
    scriptHasComments,
  ]),
  ...[".jsx", ".tsx"].map((extension) => [
    extension,
    (source) => scriptHasComments(source, true),
  ]),
  ...[".astro", ".html", ".svg"].map((extension) => [
    extension,
    markupHasComments,
  ]),
  [".css", cssHasComments],
  [".yml", yamlHasComments],
  [".yaml", yamlHasComments],
]);

const staged = process.argv.includes("--staged");
const files = execFileSync(
  "git",
  staged
    ? ["diff", "--cached", "--name-only", "--diff-filter=ACMR", "-z"]
    : ["ls-files", "--cached", "--others", "--exclude-standard", "-z"],
  { encoding: "utf8" },
)
  .split("\0")
  .filter(Boolean);

for (const file of files) {
  const check = checks.get(extname(file));
  if (!check || (!staged && !existsSync(file))) continue;
  const source = staged
    ? execFileSync("git", ["show", `:${file}`], { encoding: "utf8" })
    : readFileSync(file, "utf8");
  if (await check(source)) {
    console.error(`${file} にコードコメントがあります。`);
    process.exitCode = 1;
  }
}
