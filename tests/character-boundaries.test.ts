import { strict as assert } from "node:assert";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { actorKey, actorLabel } from "../src/simulation/characters/identity.ts";
import { availableMembers } from "../src/simulation/preset.ts";

test("キャラクター固有の名前と ID、直接参照をファイルと行番号付きで報告する", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "character-boundaries-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const fields = availableMembers.flatMap(({ character }) => [
    actorKey(character.actor),
    actorLabel(character.actor),
  ]);
  const examples = [
    "member.character.actor.id",
    'const source = member?.character?.actor; source?.["name"]',
    "const { id: key } = member.character.actor",
    "const copy = {...member.character.actor}; copy.id",
    ...fields.map((value) => `use(${JSON.stringify(value)})`),
  ];
  const invalid = join(dir, "invalid.mjs");
  const typed = join(dir, "typed.ts");
  const types = JSON.stringify(resolve("src/simulation/types.ts"));
  writeFileSync(
    typed,
    [
      `import type { Actor, Character } from ${types};`,
      "function get<T extends Actor>(value: T) { return value.id; }",
      "declare const person: Character; declare const field: 'id'|'name'; person.actor[field];",
      "const copy = {...person.actor}; copy.name;",
      `const pattern = /${fields[1]}/;`,
    ].join("\n"),
  );
  const valid = join(dir, "valid.ts");
  const astro = join(dir, "display.astro");
  const css = join(dir, "colors.css");
  writeFileSync(invalid, examples.join("\n"));
  writeFileSync(
    valid,
    "actorKey(member.character.actor); action.id; buff.name; const other = {actor:{id:42}}; other.actor.id;",
  );
  writeFileSync(astro, "<span>{member.character.actor.name}</span>");
  writeFileSync(css, `[data-member="${fields[0]}"] { color: red; }`);
  const run = spawnSync(
    process.execPath,
    [
      "scripts/check-character-boundaries.mjs",
      invalid,
      valid,
      astro,
      css,
      typed,
    ],
    { encoding: "utf8" },
  );
  assert.equal(run.status, 1, run.stderr);
  for (let i = 1; i <= examples.length; i++)
    assert.ok(run.stderr.includes(`invalid.mjs:${i}:`), run.stderr);
  for (let i = 2; i <= 5; i++)
    assert.ok(run.stderr.includes(`typed.ts:${i}:`), run.stderr);
  assert.match(run.stderr, /display\.astro:1:/);
  assert.match(run.stderr, /colors\.css:1:/);
  assert.doesNotMatch(run.stderr, /valid\.ts:/);
});
