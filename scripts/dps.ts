import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import { parseArgs } from "node:util";
import {
  isMainThread,
  parentPort,
  Worker,
  workerData,
} from "node:worker_threads";
import {
  migrateSimulationQuery,
  readSimulationQuery,
  type SimulationSelection,
  scenarioFromSelection,
  writeSimulationQuery,
} from "../src/components/simulation-query.ts";
import { actorKey, actorLabel } from "../src/simulation/characters/identity.ts";
import { second } from "../src/simulation/combat.ts";
import {
  availableMembers,
  battleDurations,
  partyPresets,
  preset,
} from "../src/simulation/preset.ts";
import { simulate } from "../src/simulation/simulate.ts";
import type { Result } from "../src/simulation/types.ts";

const durations = battleDurations.map((duration) => duration / second);
const defaultDuration = preset.duration / second;
const names = new Map(
  availableMembers.map(({ character: { actor } }) => [
    actorKey(actor),
    actorLabel(actor),
  ]),
);
const mains = availableMembers.flatMap(({ isMain, character }) =>
  isMain ? [actorKey(character.actor)] : [],
);
const supports = availableMembers.flatMap(({ isMain, character }) =>
  isMain ? [] : [actorKey(character.actor)],
);

function rosterCases(duration: number): string[] {
  return mains.flatMap((main) => {
    const recommended = partyPresets[duration * second]?.[main];
    const support1 = recommended?.supports[0].id ?? supports[0];
    return supports
      .filter((support2) => support2 !== support1)
      .map((support2) =>
        new URLSearchParams({
          main,
          support1,
          support2,
          duration: String(duration),
          ...(recommended
            ? {
                "main.kibo": recommended.mainKibo,
                "support1.kibo": recommended.supports[0].kibo,
              }
            : {}),
        }).toString(),
      );
  });
}

function regressionCases(durations: number[]): string[] {
  return durations.flatMap((duration) =>
    mains.flatMap((main) =>
      supports.flatMap((support1) =>
        supports
          .filter((support2) => support2 !== support1)
          .map((support2) =>
            new URLSearchParams({
              main,
              support1,
              support2,
              duration: String(duration),
            }).toString(),
          ),
      ),
    ),
  );
}

function digest(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

function fingerprints(result: Result) {
  return {
    order: digest([
      result.timeline.map(({ actor, memberId, action, category }) => [
        actorKey(actor),
        memberId,
        action,
        category,
      ]),
      result.damageEvents.map(({ actor, category, actionCategory }) => [
        actorKey(actor),
        category,
        actionCategory,
      ]),
    ]),
    timing: digest([
      result.timeline.map(({ at }) => at),
      result.damageEvents.map(({ at }) => at),
      result.breakWindows.map(({ start, end }) => [start, end]),
    ]),
    effects: digest([
      result.timeline.map(({ marks, damage, damageEvents }) => [
        Object.entries(marks).sort(),
        damage,
        damageEvents.map(({ actor, category, damage }) => [
          actorKey(actor),
          category,
          damage,
        ]),
      ]),
      result.damageEvents.map(
        ({
          actor,
          category,
          actionCategory,
          damage,
          duringBreak,
          calculation,
        }) => [
          actorKey(actor),
          category,
          actionCategory,
          damage,
          duringBreak,
          calculation.kind,
          calculation.multiplier,
          calculation.breakMultiplier,
          calculation.pursuitStacks,
          Object.entries(calculation.bonuses).sort(),
          calculation.kind === "true"
            ? null
            : [
                calculation.element,
                calculation.defense?.base,
                calculation.defense?.rate,
              ],
        ],
      ),
      Array.from(result.stanceDamageByActor, ([actor, amount]) => [
        actorKey(actor),
        amount,
      ]).sort(),
      Array.from(result.jointAttackStanceDamageByKibo, ([actor, amount]) => [
        actorKey(actor),
        amount,
      ]).sort(),
    ]),
  };
}

function readCase(source: string, index: number) {
  const isUrl = /^https?:\/\//i.test(source);
  const query = isUrl
    ? new URL(source).searchParams
    : new URLSearchParams(source);
  migrateSimulationQuery(query);
  const { selection } = readSimulationQuery(query);
  const canonical = new URLSearchParams();
  writeSimulationQuery(canonical, selection, false);
  for (const [key, value] of query) {
    if (key === "result") continue;
    const simulationKey = /^(main|support1|support2)\./.test(key);
    if (
      canonical.has(key)
        ? canonical.get(key) !== value
        : !isUrl || simulationKey
    )
      throw new Error(
        `ケース ${index + 1} の ${key} に無効な値が指定されています。`,
      );
  }
  return { query: canonical.toString(), selection };
}

type SimulationCase = {
  query: string;
  selection: SimulationSelection;
};

function runBatch(cases: SimulationCase[], regression: boolean) {
  return cases.map(({ query, selection }) => {
    const scenario = scenarioFromSelection(selection);
    const duration = scenario.duration / second;
    const members = selection.members.map(({ id }) => id);
    const result = simulate(scenario);
    const damageByMember = new Map<string, number>();
    for (const { memberId, damage } of result.timeline)
      damageByMember.set(
        memberId,
        (damageByMember.get(memberId) ?? 0) + damage,
      );
    return {
      query,
      duration,
      members,
      teamDps: result.damagePerSecond,
      memberDps: members.map((id) => (damageByMember.get(id) ?? 0) / duration),
      ...(regression ? { fingerprints: fingerprints(result) } : {}),
    };
  });
}

type Runs = ReturnType<typeof runBatch>;
type Snapshot = {
  version: 1;
  byCharacter: boolean;
  regression?: true;
  enemy: typeof preset.enemy;
  windCharge: typeof preset.windCharge;
  runs: Runs;
};

async function runCases(
  cases: SimulationCase[],
  jobs: number,
  regression: boolean,
): Promise<Runs> {
  if (jobs === 1) return runBatch(cases, regression);
  const workers = Array.from(
    { length: jobs },
    (_, job) =>
      new Worker(new URL(import.meta.url), {
        workerData: {
          cases: cases.filter((_, index) => index % jobs === job),
          regression,
        },
      }),
  );
  try {
    const runs = await Promise.all(
      workers.map(
        (worker) =>
          new Promise<Runs>((resolve, reject) => {
            worker.once("message", resolve);
            worker.once("error", reject);
            worker.once("exit", (code) =>
              reject(
                new Error(`計算ワーカーが結果を返さず終了しました (${code})。`),
              ),
            );
          }),
      ),
    );
    return cases.map(
      (_, index) => runs[index % jobs][Math.floor(index / jobs)],
    );
  } finally {
    await Promise.all(workers.map((worker) => worker.terminate()));
  }
}

function readBaseline(path: string): Snapshot {
  const baseline: Snapshot = JSON.parse(readFileSync(path, "utf8"));
  if (
    baseline?.version !== 1 ||
    typeof baseline.byCharacter !== "boolean" ||
    !Array.isArray(baseline.runs) ||
    baseline.runs.length === 0 ||
    !baseline.runs.every(
      (run) =>
        typeof run?.query === "string" &&
        Array.isArray(run.members) &&
        run.members.every((id: string) => names.has(id)) &&
        Number.isFinite(run.teamDps) &&
        Array.isArray(run.memberDps) &&
        run.memberDps.length === run.members.length &&
        run.memberDps.every(Number.isFinite) &&
        (!baseline.regression ||
          (/^[a-f0-9]{64}$/.test(run.fingerprints?.order ?? "") &&
            /^[a-f0-9]{64}$/.test(run.fingerprints?.timing ?? "") &&
            /^[a-f0-9]{64}$/.test(run.fingerprints?.effects ?? ""))),
    )
  ) {
    throw new Error("比較元には --json で保存した結果を指定してください。");
  }
  return baseline;
}

function averages(runs: Runs) {
  const totals = new Map<
    string,
    { count: number; member: number; team: number }
  >();
  for (const { members, memberDps, teamDps } of runs) {
    members.forEach((id, index) => {
      const total = totals.get(id) ?? { count: 0, member: 0, team: 0 };
      total.count += 1;
      total.member += memberDps[index];
      total.team += teamDps;
      totals.set(id, total);
    });
  }
  for (const total of totals.values()) {
    total.member /= total.count;
    total.team /= total.count;
  }
  return totals;
}

const dps = new Intl.NumberFormat("ja-JP", { maximumFractionDigits: 1 });
const delta = new Intl.NumberFormat("ja-JP", {
  maximumFractionDigits: 1,
  signDisplay: "exceptZero",
});
const percent = new Intl.NumberFormat("ja-JP", {
  style: "percent",
  maximumFractionDigits: 2,
  signDisplay: "exceptZero",
});

function columns(after: number, before?: number) {
  if (before === undefined) return dps.format(after);
  const change = after - before;
  const rate = before === 0 ? "—" : percent.format(change / before);
  return `${dps.format(before)} → ${dps.format(after)} | ${delta.format(change)} (${rate})`;
}

function characterTable(runs: Runs, baseline?: Runs) {
  const current = averages(runs);
  const previous = baseline && averages(baseline);
  return [
    `${runs.length}ケースの平均`,
    "",
    baseline
      ? "| キャラクター | 編成数 | 本人＋キボDPS 前→後 | 増減 | 編成DPS 前→後 | 増減 |"
      : "| キャラクター | 編成数 | 本人＋キボDPS | 編成DPS |",
    baseline
      ? "| --- | ---: | ---: | ---: | ---: | ---: |"
      : "| --- | ---: | ---: | ---: |",
    ...Array.from(names).flatMap(([id, name]) => {
      const after = current.get(id);
      if (!after) return [];
      const before = previous?.get(id);
      return [
        `| ${name} | ${after.count} | ${columns(after.member, before?.member)} | ${columns(after.team, before?.team)} |`,
      ];
    }),
  ].join("\n");
}

function caseTable(runs: Runs, baseline?: Runs) {
  return [
    baseline
      ? "| ケース | 秒 | 編成 | 編成DPS 前→後 | 増減 |"
      : "| ケース | 秒 | 編成 | 編成DPS |",
    baseline
      ? "| ---: | ---: | --- | ---: | ---: |"
      : "| ---: | ---: | --- | ---: |",
    ...runs.map(({ members, duration, teamDps }, index) => {
      const party = members.map((id) => names.get(id)).join(" / ");
      return `| ${index + 1} | ${duration} | ${party} | ${columns(teamDps, baseline?.[index].teamDps)} |`;
    }),
  ].join("\n");
}

function regressionReport(runs: Runs, baseline: Runs): string {
  const scope = new Map<number, number>();
  for (const { duration } of runs)
    scope.set(duration, (scope.get(duration) ?? 0) + 1);
  const counts = [...scope].map(
    ([duration, count]) => `${duration}秒 ${count}件`,
  );
  const summary = `${runs.length}ケース（${counts.join("、")}）`;
  let orderChanges = 0;
  let timingChanges = 0;
  let effectChanges = 0;
  const rows = runs.flatMap((run, index) => {
    const before = baseline[index];
    const order = run.fingerprints?.order !== before.fingerprints?.order;
    const timing = run.fingerprints?.timing !== before.fingerprints?.timing;
    const effects = run.fingerprints?.effects !== before.fingerprints?.effects;
    if (order) orderChanges += 1;
    if (timing) timingChanges += 1;
    if (effects) effectChanges += 1;
    const damage =
      run.teamDps !== before.teamDps ||
      run.memberDps.some((value, index) => value !== before.memberDps[index]);
    if (!order && !timing && !effects && !damage) return [];
    const party = run.members.map((id) => names.get(id)).join(" / ");
    return [
      `| ${index + 1} | ${run.duration} | ${party} | ${order ? "変更" : "—"} | ${timing ? "変更" : "—"} | ${effects ? "変更" : "—"} | ${columns(run.teamDps, before.teamDps)} | \`${run.query}\` |`,
    ];
  });
  return [
    `${summary}。差分 ${rows.length}件、行動順 ${orderChanges}件、時刻 ${timingChanges}件、効果 ${effectChanges}件。`,
    ...(rows.length === 0
      ? []
      : [
          "",
          "| ケース | 秒 | 編成 | 行動順 | 時刻 | 効果・ダメージ | 編成DPS 前→後 | 増減 | ケースクエリ |",
          "| ---: | ---: | --- | --- | --- | --- | ---: | ---: | --- |",
          ...rows,
        ]),
  ].join("\n");
}

function readOptions() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      cases: { type: "string" },
      roster: { type: "boolean" },
      regression: { type: "boolean" },
      "by-character": { type: "boolean" },
      duration: { type: "string" },
      jobs: { type: "string" },
      json: { type: "boolean" },
      baseline: { type: "string" },
      help: { type: "boolean", short: "h" },
    },
  });
  if (values.help) {
    console.log(`node scripts/dps.ts [URLまたはクエリ...] [--cases FILE] [--jobs N] [--regression] [--json | --by-character]
node scripts/dps.ts --duration ${durations.join("|")}
node scripts/dps.ts --roster [--duration ${durations.join("|")}] [--jobs N] [--json]
node scripts/dps.ts --regression [--duration ${durations.join("|")}] [--jobs N] [--json]
node scripts/dps.ts --baseline FILE [--jobs N] [--by-character]`);
    return;
  }
  const custom = positionals.length > 0 || values.cases !== undefined;
  if (
    (values.roster && values.regression) ||
    (custom && (values.roster || values.duration !== undefined)) ||
    (values.baseline !== undefined &&
      (custom ||
        values.roster ||
        values.regression ||
        values.duration !== undefined ||
        values.json))
  )
    throw new Error(
      "ケースの指定方法を1つ選んでください。--help で使い方を確認できます。",
    );
  const baseline =
    values.baseline === undefined ? undefined : readBaseline(values.baseline);
  const regression = values.regression || baseline?.regression || false;
  const duration = Number(values.duration ?? defaultDuration);
  if (!durations.includes(duration))
    throw new Error(
      `戦闘時間は ${durations.join(" または ")} 秒を指定してください。`,
    );
  const byCharacter =
    values["by-character"] ?? baseline?.byCharacter ?? values.roster ?? false;
  const lines =
    values.cases === undefined
      ? []
      : readFileSync(values.cases === "-" ? 0 : values.cases, "utf8")
          .split(/\r?\n/)
          .map((line) => line.trim())
          .filter(Boolean);
  const inputs =
    baseline?.runs.map(({ query }) => query) ??
    (custom
      ? [...positionals, ...lines]
      : regression
        ? regressionCases(
            values.duration === undefined ? durations : [duration],
          )
        : values.roster
          ? rosterCases(duration)
          : [`duration=${duration}`]);
  if (inputs.length === 0) throw new Error("ケースが1件も指定されていません。");
  const cases = inputs.map(readCase);
  const jobs = Number(
    values.jobs ?? Math.min(availableParallelism(), cases.length > 64 ? 4 : 2),
  );
  if (!Number.isSafeInteger(jobs) || jobs < 1)
    throw new Error("--jobs には1以上の整数を指定してください。");
  return { cases, jobs, regression, byCharacter, baseline, json: values.json };
}

async function main() {
  const options = readOptions();
  if (!options) return;
  const { cases, jobs, regression, byCharacter, baseline, json } = options;
  const runs = await runCases(cases, Math.min(jobs, cases.length), regression);
  const { enemy, windCharge } = preset;
  const snapshot: Snapshot = {
    version: 1,
    byCharacter,
    ...(regression ? { regression: true } : {}),
    enemy,
    windCharge,
    runs,
  };
  console.log(
    json
      ? JSON.stringify(snapshot)
      : regression && baseline
        ? [
            regressionReport(runs, baseline.runs),
            ...(byCharacter ? [characterTable(runs, baseline.runs)] : []),
          ].join("\n\n")
        : byCharacter
          ? characterTable(runs, baseline?.runs)
          : caseTable(runs, baseline?.runs),
  );
}

if (isMainThread) {
  try {
    await main();
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
} else {
  const { cases, regression } = workerData as {
    cases: SimulationCase[];
    regression: boolean;
  };
  parentPort?.postMessage(runBatch(cases, regression));
}
