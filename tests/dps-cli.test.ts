import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { readSimulationQuery } from "../src/components/simulation-query.ts";
import { actorKey, actorLabel } from "../src/simulation/characters/identity.ts";
import { second } from "../src/simulation/combat.ts";
import {
  availableMembers,
  scenarioWithParty,
} from "../src/simulation/preset.ts";
import { simulate } from "../src/simulation/simulate.ts";
import {
  hanYouyouId,
  hanYouyouName,
  mittyId,
  mittyName,
  rubinaId,
  rubinaName,
} from "./characters/identities.ts";

const script = fileURLToPath(new URL("../scripts/dps.ts", import.meta.url));

function run(...args: string[]) {
  return execFileSync(process.execPath, [script, ...args], {
    encoding: "utf8",
  });
}

test("全キャラを計算し、同じ編成の保存済みDPSから増減を表示する", (t) => {
  const directory = mkdtempSync(join(tmpdir(), "azurpro-dps-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const baseline = join(directory, "before.json");
  const snapshot: {
    runs: {
      query: string;
      members: string[];
      teamDps: number;
      memberDps: number[];
    }[];
  } = JSON.parse(run("--roster", "--json", "--jobs", "2"));

  assert.deepEqual(
    new Set(snapshot.runs.flatMap(({ members }) => members)),
    new Set(availableMembers.map(({ character }) => actorKey(character.actor))),
  );
  const first = snapshot.runs[0];
  const { selection } = readSimulationQuery(new URLSearchParams(first.query));
  const [main, support1, support2] = selection.members;
  const scenario = scenarioWithParty(
    [main.id, support1.id, support2.id],
    selection.members.map(({ loadout }) => loadout),
  );
  const expected = simulate(scenario);
  assert.equal(first.teamDps, expected.damagePerSecond);
  assert.deepEqual(
    first.memberDps,
    scenario.members.map(
      ({ character, kibo }) =>
        expected.timeline
          .filter(
            ({ actor }) =>
              actorKey(actor) === actorKey(character.actor) ||
              actorKey(actor) === actorKey(kibo.actor),
          )
          .reduce((damage, entry) => damage + entry.damage, 0) /
        (scenario.duration / second),
    ),
  );

  for (const entry of snapshot.runs) {
    entry.teamDps /= 2;
    entry.memberDps = entry.memberDps.map((value) => value / 2);
  }
  writeFileSync(baseline, JSON.stringify(snapshot));

  const comparison = run("--baseline", baseline, "--jobs", "1");
  for (const { character } of availableMembers) {
    const row = comparison
      .split("\n")
      .find((line) => line.startsWith(`| ${actorLabel(character.actor)} |`));
    assert.equal(row?.match(/\(\+100%\)/g)?.length, 2);
  }
});

test("共有URLとクエリのケースを一括計算する", (t) => {
  const directory = mkdtempSync(join(tmpdir(), "azurpro-dps-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const cases = join(directory, "cases.txt");
  const query = `main=${rubinaId}&support1=${hanYouyouId}&support2=${mittyId}`;
  writeFileSync(
    cases,
    [
      `https://karin0624.github.io/AzurPro-DPS-Simulator/?${query}&duration=240&result=1`,
      `${query}&main.characterStage=1`,
    ].join("\n"),
  );

  const output = run("--cases", cases);
  assert.match(
    output,
    new RegExp(
      `\\| 1 \\| 240 \\| ${rubinaName} \\/ ${hanYouyouName} \\/ ${mittyName} \\|`,
    ),
  );
  assert.match(
    output,
    new RegExp(
      `\\| 2 \\| 60 \\| ${rubinaName} \\/ ${hanYouyouName} \\/ ${mittyName} \\|`,
    ),
  );
  const invalid = spawnSync(
    process.execPath,
    [
      script,
      `https://karin0624.github.io/AzurPro-DPS-Simulator/?${query}&main.charaterStage=1`,
    ],
    { encoding: "utf8" },
  );
  assert.equal(invalid.status, 1);
  assert.match(invalid.stderr, /ケース 1 の main\.charaterStage/);
});

test("回帰比較では時刻の差を行動順や効果の差と区別する", (t) => {
  const directory = mkdtempSync(join(tmpdir(), "azurpro-dps-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const baseline = join(directory, "before.json");
  const snapshot = JSON.parse(run("duration=60", "--regression", "--json"));
  const [{ fingerprints }] = snapshot.runs;
  for (const field of ["order", "timing", "effects"])
    assert.match(fingerprints[field], /^[a-f0-9]{64}$/);
  writeFileSync(baseline, JSON.stringify(snapshot));
  assert.match(
    run("--baseline", baseline),
    /差分 0件、行動順 0件、時刻 0件、効果 0件/,
  );

  fingerprints.timing = "0".repeat(64);
  writeFileSync(baseline, JSON.stringify(snapshot));
  assert.match(
    run("--baseline", baseline),
    /差分 1件、行動順 0件、時刻 1件、効果 0件/,
  );
});
