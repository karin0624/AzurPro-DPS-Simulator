import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { readSimulationQuery } from "../src/components/simulation-query.ts";
import { actorKey } from "../src/simulation/characters/identity.ts";
import { second } from "../src/simulation/combat.ts";
import {
  availableMembers,
  partyPresets,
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

test("各主力の推奨編成を保存し、DPSが変化した編成だけを表示する", (t) => {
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
  } = JSON.parse(run("--recommended", "--json", "--jobs", "2"));

  assert.deepEqual(
    new Set(snapshot.runs.map(({ members }) => members[0])),
    new Set(
      availableMembers
        .filter(({ isMain }) => isMain)
        .map(({ character }) => actorKey(character.actor)),
    ),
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

  first.teamDps /= 2;
  writeFileSync(baseline, JSON.stringify(snapshot));

  const comparison = run(
    "--baseline",
    baseline,
    "--changed-only",
    "--jobs",
    "1",
  );
  const rows = comparison.split("\n").filter((line) => /^\| \d/.test(line));
  assert.equal(rows.length, 1);
  assert.match(rows[0], /\(\+100%\)/);
});

test("指定した主力と戦闘時間の推奨編成をキボも含めて保存する", () => {
  const { runs } = JSON.parse(
    run("--recommended", "--main", rubinaId, "--duration", "240", "--json"),
  );
  assert.equal(runs.length, 1);
  const { selection } = readSimulationQuery(new URLSearchParams(runs[0].query));
  assert.equal(selection.duration, 240 * second);
  const party = partyPresets[selection.duration]?.[rubinaId];
  assert.ok(party);
  assert.deepEqual(
    selection.members.map(({ id, loadout }) => ({ id, kibo: loadout.kibo })),
    [{ id: rubinaId, kibo: party.mainKibo }, ...party.supports],
  );
});

test("実行時間を保存し、比較時にも同じ編成で計測する", (t) => {
  const directory = mkdtempSync(join(tmpdir(), "azurpro-dps-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const baseline = join(directory, "before.json");
  const snapshot = JSON.parse(run("--benchmark", "--json"));
  assert.ok(snapshot.runs[0].elapsedMs > 0);
  writeFileSync(baseline, JSON.stringify(snapshot));
  const { comparisons } = JSON.parse(run("--baseline", baseline, "--json"));
  assert.equal(comparisons.length, 1);
  const [{ before, after, elapsedMsDelta, teamDpsDelta }] = comparisons;
  assert.equal(before.elapsedMs, snapshot.runs[0].elapsedMs);
  assert.equal(after.query, snapshot.runs[0].query);
  assert.ok(after.elapsedMs > 0);
  assert.equal(elapsedMsDelta, after.elapsedMs - before.elapsedMs);
  assert.equal(teamDpsDelta, 0);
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
  const snapshot = JSON.parse(run("--regression", "--json"));
  assert.equal(snapshot.runs.length, 1);
  assert.equal(snapshot.runs[0].duration, 60);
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
