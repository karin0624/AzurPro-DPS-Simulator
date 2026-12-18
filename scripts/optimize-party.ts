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
  type PresetMember,
} from "../src/simulation/characters/presets.ts";
import { second } from "../src/simulation/combat.ts";
import type { KiboId } from "../src/simulation/kibo-catalog.ts";
import {
  battleDurations,
  partyPresets,
  preset,
  resolvePartyLoadouts,
} from "../src/simulation/preset.ts";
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

// Keep former recommendations in contention even if a later run replaces them.
const sharedKibos: KiboId[] = ["kibo-500056", "kibo-500220", "kibo-500814"];
const mainKibos = new Set<KiboId>(["radiva", "kibo-500933", ...sharedKibos]);
const supportKibos = new Set(sharedKibos);
const mainIds: string[] = [];
const supports: PresetMember[] = [];
for (const member of memberPresets) {
  if (member.isMain) {
    mainIds.push(actorKey(member.character.actor));
    mainKibos.add(member.kibo);
    continue;
  }
  supports.push(member);
  supportKibos.add(member.kibo);
  for (const choices of Object.values(member.kibosByMain ?? {})) {
    for (const kibo of choices ?? []) supportKibos.add(kibo);
  }
}

type Task = { main: string; duration: number; current: PartyPreset };
type ScoredParty = { party: PartyPreset; dps: number };
type Team = readonly [PresetMember, PresetMember, PresetMember];

function assignment(
  team: Team,
  mainKibo?: KiboId,
  first?: KiboId,
  secondSupport?: KiboId,
): PartyPreset {
  const [main, a, b] = resolvePartyLoadouts(team, [
    { kibo: mainKibo },
    { kibo: first },
    { kibo: secondSupport },
  ]);
  return {
    mainKibo: main.kibo,
    supports: [
      { id: actorKey(team[1].character.actor), kibo: a.kibo },
      { id: actorKey(team[2].character.actor), kibo: b.kibo },
    ],
  };
}

function supportKey(party: PartyPreset) {
  return party.supports
    .map((s) => s.id)
    .sort()
    .join(",");
}

function* assignments(
  team: Team,
  mainKibo: KiboId,
  shortlist: (parties: PartyPreset[]) => PartyPreset[],
) {
  const options = [...supportKibos].filter((kibo) => kibo !== mainKibo);
  const first = shortlist(
    options.map((kibo) => assignment(team, mainKibo, kibo)),
  );
  const last = shortlist(
    options.map((kibo) => assignment(team, mainKibo, undefined, kibo)),
  );
  const pool = new Set([
    ...first.map((p) => p.supports[0].kibo),
    ...last.map((p) => p.supports[1].kibo),
  ]);
  for (const a of pool) {
    for (const b of pool) {
      if (a !== b) yield assignment(team, mainKibo, a, b);
    }
  }
}

// Keep two alternatives at each step so the final comparison can capture
// interactions between all three slots without expanding every support pair.
const shortlistSize = 2;

export function bestParty(
  { main, duration, current }: Task,
  measure = partyDps,
) {
  const lead = memberPresets.find(
    (m) => m.isMain && actorKey(m.character.actor) === main,
  );
  if (!lead) throw new Error(`主力が見つかりません（${main}）。`);
  const cache = new Map<string, Map<number, number>>();
  let simulations = 0;
  let best: ScoredParty = { party: current, dps: -Infinity };
  function score(party: PartyPreset, cutoff: number) {
    const [a, b] = party.supports;
    if (a.id === current.supports[1].id && b.id === current.supports[0].id)
      party = { ...party, supports: [b, a] };
    const key = JSON.stringify(party);
    const scores = cache.get(key) ?? new Map<number, number>();
    cache.set(key, scores);
    let run: ReturnType<typeof partyDps> | undefined;
    const dps = medianPartyDps((max) => {
      const known = scores.get(max);
      if (known !== undefined) return known;
      run ??= measure(main, duration, party);
      const value = run(max);
      simulations++;
      scores.set(max, value);
      return value;
    }, cutoff);
    if (dps > best.dps) best = { party, dps };
    return dps;
  }

  score(current, -Infinity);
  function shortlist(parties: PartyPreset[]) {
    const top: ScoredParty[] = [];
    for (const party of parties) {
      const dps = score(party, top[shortlistSize - 1]?.dps ?? -Infinity);
      if (dps === -Infinity) continue;
      top.push({ party, dps });
      top.sort((a, b) => b.dps - a.dps);
      if (top.length > shortlistSize) top.pop();
    }
    return top.map((entry) => entry.party);
  }

  const teams = new Map<string, Team>();
  const defaults = [];
  for (const [i, a] of supports.entries()) {
    for (const b of supports.slice(i + 1)) {
      const team: Team = [lead, a, b];
      const party = assignment(team);
      teams.set(supportKey(party), team);
      defaults.push(party);
    }
  }
  // Keep the incumbent pair in contention even when its default kibos rank poorly.
  const finalists = new Set(shortlist(defaults).map(supportKey));
  finalists.add(supportKey(current));
  for (const pair of finalists) {
    const team = teams.get(pair);
    if (!team) throw new Error(`サポートの組み合わせが不正です（${pair}）。`);
    const mains = shortlist(Array.from(mainKibos, (k) => assignment(team, k)));
    for (const { mainKibo } of mains) {
      for (const party of assignments(team, mainKibo, shortlist))
        score(party, best.dps);
    }
  }
  return { ...best, candidates: cache.size, simulations };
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
