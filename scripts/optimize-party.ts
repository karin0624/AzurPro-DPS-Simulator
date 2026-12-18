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
  partyCandidates,
  referenceSupport,
} from "../src/simulation/characters/party-candidates.ts";
import {
  memberPresets,
  type PartyPreset,
} from "../src/simulation/characters/presets.ts";
import { second } from "../src/simulation/combat.ts";
import {
  battleDurations,
  partyPresets,
  preset,
  resolvePartyLoadouts,
} from "../src/simulation/preset.ts";
import { characterRoles } from "../src/simulation/roles.ts";
import { simulate } from "../src/simulation/simulate.ts";

// Even with the same break count, a burst can land just outside a break.
// Use the median so one unusually good or bad alignment cannot dominate.
const stanceValues = [19_000, 19_500, 20_000, 20_500, 21_000];

export function partyDps(main: string, duration: number, party: PartyPreset) {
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
  return (max: number) => {
    const enemy = { ...preset.enemy, stance: { ...preset.enemy.stance, max } };
    return simulate({ ...scenario, enemy }).damagePerSecond;
  };
}

export function medianPartyDps(
  measure: (max: number) => number,
  cutoff = -Infinity,
) {
  const middle = Math.floor(stanceValues.length / 2);
  const scores = [];
  let misses = 0;
  for (const max of stanceValues) {
    const score = measure(max);
    if (!Number.isFinite(score)) throw new Error("DPSを計算できませんでした。");
    // Once a majority cannot beat the cutoff, neither can the median.
    if (score <= cutoff) misses++;
    if (misses > middle) return -Infinity;
    scores.push(score);
  }
  return scores.sort((a, b) => a - b)[middle];
}

const members = new Map(
  memberPresets.map((m) => [actorKey(m.character.actor), m]),
);
const mainIds = [...members.keys()].filter((id) => members.get(id)?.isMain);

type Task = { main: string; duration: number; current: PartyPreset };

function defaultParty(main: string, a: string, b: string): PartyPreset {
  const lead = members.get(main);
  const first = members.get(a);
  const last = members.get(b);
  if (!lead?.isMain || !first || !last || first.isMain || last.isMain)
    throw new Error(`編成が不正です（${main}、${a}、${b}）。`);
  const [x, y, z] = resolvePartyLoadouts([lead, first, last], []);
  return {
    mainKibo: x.kibo,
    supports: [
      { id: a, kibo: y.kibo },
      { id: b, kibo: z.kibo },
    ],
  };
}

export function bestParty(
  { main, duration, current }: Task,
  measure = partyDps,
) {
  const choices = partyCandidates[main];
  if (!choices) throw new Error(`候補がありません（${main}）。`);
  const evaluated = new Map<string, number>();
  let simulations = 0;
  let best = { party: current, dps: -Infinity };
  function score(party: PartyPreset, cutoff = -Infinity) {
    const key = JSON.stringify([
      party.mainKibo,
      party.supports.map((s) => [s.id, s.kibo]).sort(),
    ]);
    const known = evaluated.get(key);
    if (known !== undefined) return known;
    const run = measure(main, duration, party);
    const dps = medianPartyDps((max) => {
      simulations++;
      return run(max);
    }, cutoff);
    evaluated.set(key, dps);
    if (dps > best.dps) best = { party, dps };
    return dps;
  }
  score(current);

  // Compare each support with the same partner for its role. Also try both
  // strongest replacements together, so neither slot has to stay fixed.
  const a = choices.destruction;
  const b = referenceSupport;
  const reference = defaultParty(main, a, b);
  score(reference);
  type Candidate = { party: PartyPreset; dps: number };
  let first: Candidate | undefined;
  let last: Candidate | undefined;
  let challenger: Candidate | undefined;
  for (const [id, member] of members) {
    if (member.isMain || id === a || id === b) continue;
    const destruction = characterRoles[id] === "destruction";
    const party = destruction
      ? defaultParty(main, id, b)
      : defaultParty(main, a, id);
    const cutoff = (destruction ? first : last)?.dps ?? -Infinity;
    const dps = score(party, cutoff);
    if (dps <= cutoff) continue;
    const candidate = { party, dps };
    if (destruction) first = candidate;
    else last = candidate;
    if (!challenger || dps > challenger.dps) challenger = candidate;
  }
  if (!challenger) throw new Error("交代できるサポートがいません。");
  if (first && last) {
    const party = defaultParty(
      main,
      first.party.supports[0].id,
      last.party.supports[1].id,
    );
    const dps = score(party, challenger.dps);
    if (dps > challenger.dps) challenger = { party, dps };
  }

  // Keep the reference even when its default kibos are weak. Two pairs
  // leave room for 48 assignments after screening up to 16 parties.
  for (const {
    supports: [first, last],
  } of [reference, challenger.party]) {
    for (const mainKibo of choices.main) {
      for (const x of choices.support) {
        if (x === mainKibo) continue;
        for (const y of choices.support) {
          if (y === mainKibo || x === y) continue;
          score(
            {
              mainKibo,
              supports: [
                { id: first.id, kibo: x },
                { id: last.id, kibo: y },
              ],
            },
            best.dps,
          );
        }
      }
    }
  }
  return { ...best, candidates: evaluated.size, simulations };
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
    for (const main of mainIds) {
      const current = partyPresets[duration]?.[main];
      if (!current)
        throw new Error(
          `推奨編成がありません（${main}、${duration / second}秒）。`,
        );
      tasks.push({ main, duration, current });
    }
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
