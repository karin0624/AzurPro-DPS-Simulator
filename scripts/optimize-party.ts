import { execFileSync } from "node:child_process";
import { readFileSync, renameSync, writeFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import { fileURLToPath } from "node:url";
import { parentPort, Worker, workerData } from "node:worker_threads";
import {
  readSimulationQuery,
  scenarioFromSelection,
} from "../src/components/simulation-query.ts";
import { actorKey } from "../src/simulation/characters/identity.ts";
import {
  memberPresets,
  type PartyPreset,
} from "../src/simulation/characters/presets.ts";
import { second } from "../src/simulation/combat.ts";
import type { KiboId } from "../src/simulation/kibo-catalog.ts";
import {
  battleDurations,
  partyPresets,
  preset,
} from "../src/simulation/preset.ts";
import { simulate } from "../src/simulation/simulate.ts";

// Even with the same break count, a burst can land just outside a break.
// Use the median so one unusually good or bad alignment cannot dominate.
const stanceValues = [19_000, 19_500, 20_000, 20_500, 21_000];

export function medianPartyDps(
  main: string,
  duration: number,
  party: PartyPreset,
) {
  const [first, secondSupport] = party.supports;
  const { selection } = readSimulationQuery(
    new URLSearchParams({
      main,
      support1: first.id,
      support2: secondSupport.id,
      "main.kibo": party.mainKibo,
      "support1.kibo": first.kibo,
      "support2.kibo": secondSupport.kibo,
    }),
    duration,
  );
  const scenario = scenarioFromSelection(selection);
  const scores = stanceValues.map((max) => {
    const enemy = { ...preset.enemy, stance: { ...preset.enemy.stance, max } };
    return simulate({ ...scenario, enemy }).damagePerSecond;
  });
  if (!scores.every(Number.isFinite))
    throw new Error(`${main}のDPSを計算できませんでした。`);
  return scores.sort((a, b) => a - b)[Math.floor(scores.length / 2)];
}

// Keep former recommendations in contention even if a later run replaces them.
const sharedKibos: KiboId[] = ["kibo-500056", "kibo-500220", "kibo-500814"];
const mainKibos = new Set<KiboId>(["radiva", "kibo-500933", ...sharedKibos]);
const supportKibos = new Set(sharedKibos);
const mainIds: string[] = [];
const supportIds: string[] = [];
for (const member of memberPresets) {
  if (member.isMain) {
    mainIds.push(actorKey(member.character.actor));
    mainKibos.add(member.kibo);
    continue;
  }
  supportIds.push(actorKey(member.character.actor));
  supportKibos.add(member.kibo);
  for (const choices of Object.values(member.kibosByMain ?? {})) {
    for (const kibo of choices ?? []) supportKibos.add(kibo);
  }
}

export function partyCandidates(main: string, duration: number) {
  const current = partyPresets[duration]?.[main];
  if (!current)
    throw new Error(
      `推奨編成がありません（${main}、${duration / second}秒）。`,
    );
  const choices = new Map<string, PartyPreset>();
  function add(party: PartyPreset) {
    const [a, b] = party.supports;
    if (a.id === b.id || new Set([party.mainKibo, a.kibo, b.kibo]).size !== 3)
      return;
    choices.set(JSON.stringify(party), party);
  }
  add(current);
  for (const time of battleDurations) {
    const party = partyPresets[time]?.[main];
    if (party) add(party);
  }
  const {
    mainKibo,
    supports: [a, b],
  } = current;
  add({ mainKibo, supports: [b, a] });
  add({
    mainKibo,
    supports: [
      { ...a, kibo: b.kibo },
      { ...b, kibo: a.kibo },
    ],
  });
  for (const id of supportIds) {
    add({ mainKibo, supports: [{ ...a, id }, b] });
    add({ mainKibo, supports: [a, { ...b, id }] });
  }
  for (const kibo of mainKibos) add({ ...current, mainKibo: kibo });
  for (const kibo of supportKibos) {
    add({ mainKibo, supports: [{ ...a, kibo }, b] });
    add({ mainKibo, supports: [a, { ...b, kibo }] });
  }
  return choices.values();
}

type Task = { main: string; duration: number };

function bestParty({ main, duration }: Task) {
  const candidates = Array.from(partyCandidates(main, duration), (party) => ({
    party,
    dps: medianPartyDps(main, duration, party),
  }));
  const best = candidates.reduce((winner, candidate) =>
    candidate.dps > winner.dps ? candidate : winner,
  );
  return { ...best, candidates: candidates.length };
}

function calculate(task: Task) {
  return new Promise<ReturnType<typeof bestParty>>((resolve, reject) => {
    const worker = new Worker(new URL(import.meta.url), { workerData: task });
    worker.once("message", resolve);
    worker.once("error", reject);
    worker.once("exit", (code) =>
      reject(
        new Error(`計算結果を取得できませんでした（終了コード ${code}）。`),
      ),
    );
  });
}

async function updateParties() {
  const file = fileURLToPath(
    new URL(
      "../src/simulation/characters/recommended-parties.ts",
      import.meta.url,
    ),
  );
  const original = readFileSync(file, "utf8");
  const updated: Record<number, Partial<Record<string, PartyPreset>>> = {};
  const tasks: Task[] = [];
  for (const duration of battleDurations) {
    updated[duration] = { ...partyPresets[duration] };
    for (const main of mainIds) tasks.push({ main, duration });
  }
  const queue = tasks.reverse().values();
  async function run() {
    for (const task of queue) {
      const result = await calculate(task);
      updated[task.duration][task.main] = result.party;
      console.log(
        JSON.stringify({
          main: task.main,
          seconds: task.duration / second,
          ...result,
        }),
      );
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(availableParallelism(), 4) }, run),
  );
  const biome = fileURLToPath(import.meta.resolve("@biomejs/biome/bin/biome"));
  const data = execFileSync(
    process.execPath,
    [biome, "format", "--stdin-file-path", file],
    {
      input: `export default ${JSON.stringify(updated)} as const;\n`,
      encoding: "utf8",
    },
  );
  if (readFileSync(file, "utf8") !== original)
    throw new Error("計算中に推奨編成が変更されたため、更新を中止しました。");
  if (data === original) return;
  const temporary = `${file}.${process.pid}.tmp`;
  writeFileSync(temporary, data);
  renameSync(temporary, file);
}

if (import.meta.main ?? process.argv[1] === import.meta.filename) {
  if (parentPort) parentPort.postMessage(bestParty(workerData));
  else await updateParties();
}
