import assert from "node:assert/strict";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

import { actorKey } from "../src/simulation/characters/identity.ts";
import {
  faridahId,
  mapleId,
  metsaId,
  nonoId,
  rubinaId,
  tushanXiaoyuId,
} from "../tests/characters/identities.ts";

const [basePath, repetitions = "20", ...extra] = process.argv.slice(2);
const rounds = Number(repetitions);
if (!basePath || extra.length || !Number.isSafeInteger(rounds) || rounds < 1)
  throw new Error(
    "使い方: npm run benchmark -- <変更前のディレクトリ> [測定回数]",
  );

async function load(root) {
  const [{ simulate }, { scenarioWithParty }, { BattleClock }] =
    await Promise.all(
      ["simulate", "preset", "timing"].map(
        (file) => import(new URL(`src/simulation/${file}.ts`, root)),
      ),
    );
  return { simulate, scenarioWithParty, BattleClock };
}

const versions = await Promise.all([
  load(pathToFileURL(`${resolve(basePath)}/`)),
  load(new URL("../", import.meta.url)),
]);

function clockWorkload(Clock) {
  const action = {
    name: "星極スキル",
    category: "星極スキル",
    battleClockPause: 2,
  };
  let sum = 0;
  for (let iteration = 0; iteration < 10_000; iteration++) {
    const clock = new Clock(240_000);
    for (let at = 0; at < 240_000; at += 12_000) {
      clock.applyAction(at, action);
      const branch = clock.fork();
      branch.applyAction(at + 1_000, action);
      sum += branch.deadline + clock.elapsedAt(at / 2) + branch.actionAt(at);
    }
  }
  return sum;
}

function snapshot(result) {
  return JSON.stringify(result, (key, value) => {
    if (key === "actor") return actorKey(value);
    if (value instanceof Map)
      return Array.from(value, ([actor, amount]) => [actorKey(actor), amount]);
    return value;
  });
}

function statistics(times) {
  const sorted = times.toSorted((a, b) => a - b);
  const middle = (sorted.length - 1) / 2;
  return {
    median: (sorted[Math.floor(middle)] + sorted[Math.ceil(middle)]) / 2,
    p95: sorted[Math.ceil(0.95 * sorted.length) - 1],
  };
}

function report(label, samples) {
  const before = statistics(samples.map((pair) => pair[0]));
  const after = statistics(samples.map((pair) => pair[1]));
  function format(key) {
    return `${before[key].toFixed(2)} → ${after[key].toFixed(2)} ms (${(after[key] / before[key]).toFixed(3)}倍)`;
  }
  console.log(`${label}: 中央値 ${format("median")}, p95 ${format("p95")}`);
}

function benchmark(cases) {
  const samples = cases.map(() => []);
  const totals = [];
  for (let round = -3; round < rounds; round++) {
    const total = [0, 0];
    for (const [i, { label, runs }] of cases.entries()) {
      const results = [];
      const times = [];
      for (const version of round % 2 === 0 ? [0, 1] : [1, 0]) {
        const start = performance.now();
        results[version] = runs[version]();
        times[version] = performance.now() - start;
        total[version] += times[version];
      }
      assert.ok(
        snapshot(results[0]) === snapshot(results[1]),
        `${label} の結果が一致しません`,
      );
      if (round >= 0) samples[i].push(times);
    }
    if (round >= 0) totals.push(total);
  }
  for (const [i, { label }] of cases.entries()) report(label, samples[i]);
  if (cases.length > 1) report("シミュレーションの合計時間", totals);
}

console.log(`各条件でウォームアップ3回、測定${rounds}回（変更前 → 変更後）`);
benchmark([
  {
    label: "BattleClock",
    runs: versions.map(
      ({ BattleClock }) =>
        () =>
          clockWorkload(BattleClock),
    ),
  },
]);

const cases = [];
for (const party of [
  [tushanXiaoyuId, metsaId, mapleId],
  [rubinaId, nonoId, faridahId],
]) {
  for (const seconds of [60, 240]) {
    const runs = versions.map(({ simulate, scenarioWithParty }) => {
      const scenario = {
        ...scenarioWithParty(party),
        duration: seconds * 1000,
      };
      return () => simulate(scenario);
    });
    cases.push({ label: `${party.join("/")} ${seconds}秒`, runs });
  }
}
benchmark(cases);
