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

function partyCases(
  duration: number,
  mainId: string | undefined,
  recommended: boolean,
) {
  return (mainId === undefined ? mains : [mainId]).flatMap((main) => {
    const base = { main, duration: String(duration) };
    if (recommended) {
      const party = partyPresets[duration * second]?.[main];
      if (!party)
        throw new Error(`${main}の${duration}秒の推奨編成がありません。`);
      const [first, last] = party.supports;
      return [
        new URLSearchParams({
          ...base,
          support1: first.id,
          support2: last.id,
          "main.kibo": party.mainKibo,
          "support1.kibo": first.kibo,
          "support2.kibo": last.kibo,
        }).toString(),
      ];
    }
    return supports.flatMap((support1) =>
      supports
        .filter((id) => id !== support1)
        .map((support2) =>
          new URLSearchParams({ ...base, support1, support2 }).toString(),
        ),
    );
  });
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

function measure(scenario: Parameters<typeof simulate>[0]) {
  for (let i = 1; i < 3; i++) simulate(scenario);
  const times = Array.from({ length: 20 }, () => {
    const start = performance.now();
    simulate(scenario);
    return performance.now() - start;
  }).sort((a, b) => a - b);
  return (times[9] + times[10]) / 2;
}

function runBatch(
  cases: SimulationCase[],
  regression: boolean,
  benchmark = false,
) {
  return cases.map(({ query, selection }) => {
    const scenario = scenarioFromSelection(selection);
    const duration = scenario.duration / second;
    const members = selection.members.map(({ id }) => id);
    const result = simulate(scenario);
    const elapsedMs = benchmark ? measure(scenario) : undefined;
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
      elapsedMs,
      teamDps: result.damagePerSecond,
      memberDps: members.map((id) => (damageByMember.get(id) ?? 0) / duration),
      ...(regression ? { fingerprints: fingerprints(result) } : {}),
    };
  });
}

type Runs = ReturnType<typeof runBatch>;
type Snapshot = {
  version: 1;
  benchmark?: true;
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
    (baseline.benchmark !== undefined && baseline.benchmark !== true) ||
    !Array.isArray(baseline.runs) ||
    baseline.runs.length === 0 ||
    !baseline.runs.every(
      (run) =>
        typeof run?.query === "string" &&
        Array.isArray(run.members) &&
        run.members.every((id: string) => names.has(id)) &&
        (!baseline.benchmark || Number.isFinite(run.elapsedMs)) &&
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

function damageChanged(run: Runs[number], before: Runs[number]) {
  return (
    run.teamDps !== before.teamDps ||
    run.memberDps.some((v, i) => v !== before.memberDps[i])
  );
}

function caseTable(runs: Runs, baseline?: Runs, changedOnly = false) {
  const metrics =
    runs[0].elapsedMs === undefined
      ? ["編成DPS"]
      : ["編成DPS", "実行時間 (ms)"];
  return [
    "| ケース | 秒 | 編成 | " +
      metrics
        .map((label) => (baseline ? `${label} 前→後 | 増減` : label))
        .join(" | ") +
      " |",
    "| ---: | ---: | --- |" +
      " ---: |".repeat(metrics.length * (baseline ? 2 : 1)),
    ...runs.flatMap((run, index) => {
      const before = baseline?.[index];
      if (changedOnly && before && run.teamDps === before.teamDps) return [];
      const party = run.members.map((id) => names.get(id)).join(" / ");
      const time =
        run.elapsedMs === undefined
          ? ""
          : ` ${columns(run.elapsedMs, before?.elapsedMs)} |`;
      return [
        `| ${index + 1} | ${run.duration} | ${party} | ${columns(run.teamDps, before?.teamDps)} |${time}`,
      ];
    }),
  ].join("\n");
}

function regressionReport(
  runs: Runs,
  baseline: Runs,
  changedOnly = false,
): string {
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
    if (changedOnly && run.teamDps === before.teamDps) return [];
    const order = run.fingerprints?.order !== before.fingerprints?.order;
    const timing = run.fingerprints?.timing !== before.fingerprints?.timing;
    const effects = run.fingerprints?.effects !== before.fingerprints?.effects;
    if (order) orderChanges += 1;
    if (timing) timingChanges += 1;
    if (effects) effectChanges += 1;
    const damage = damageChanged(run, before);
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
      recommended: { type: "boolean" },
      "all-parties": { type: "boolean" },
      main: { type: "string" },
      regression: { type: "boolean" },
      benchmark: { type: "boolean" },
      duration: { type: "string" },
      jobs: { type: "string" },
      json: { type: "boolean" },
      baseline: { type: "string" },
      "changed-only": { type: "boolean" },
      help: { type: "boolean", short: "h" },
    },
  });
  if (values.help) {
    console.log(`node scripts/dps.ts [URLまたはクエリ...] [オプション]
node scripts/dps.ts --baseline FILE [--changed-only] [--json] [--jobs N]

計算対象（指定しない場合は初期編成）
  --cases FILE      Web版のURLまたはクエリを1行ずつ読み込む（- は標準入力）
  --recommended     主力ごとに戦闘時間に応じた推奨編成を使う
  --all-parties     主力とサポート2人の組み合わせを並び順も区別して列挙する
  --main ID         --recommended または --all-parties の主力を絞る
  --duration 秒     初期編成、推奨編成、全組み合わせの戦闘時間（${durations.join("、")}秒、既定は${defaultDuration}秒）

計算と比較
  --regression      行動順、発動時刻、効果も記録して比較する
  --benchmark       1編成ずつ実行時間を計測する（3回の準備後、20回の中央値）
  --jobs N          並列数を指定する（速度計測時は1）
  --json            計算条件と結果、または比較結果をJSONで出力する
  --baseline FILE   保存したJSONの条件で再計算し、編成ごとの差分を表示する
  --changed-only    --baseline で編成DPSが変化したケースだけを表示する
  -h, --help        この説明を表示する`);
    return;
  }
  const custom = positionals.length > 0 || values.cases !== undefined;
  const generated = values.recommended || values["all-parties"];
  if (
    (values.recommended && values["all-parties"]) ||
    (custom && (generated || values.duration !== undefined)) ||
    (values.baseline !== undefined &&
      (custom ||
        generated ||
        values.regression ||
        values.benchmark ||
        values.duration !== undefined))
  )
    throw new Error(
      "ケースの指定方法を1つ選んでください。--help で使い方を確認できます。",
    );
  if (values.main !== undefined && (!generated || !mains.includes(values.main)))
    throw new Error(
      "--main は --recommended または --all-parties と併用し、主力のIDを指定してください。",
    );
  if (values["changed-only"] && values.baseline === undefined)
    throw new Error("--changed-only には --baseline が必要です。");
  const baseline =
    values.baseline === undefined ? undefined : readBaseline(values.baseline);
  const regression = values.regression ?? baseline?.regression ?? false;
  const benchmark = values.benchmark ?? baseline?.benchmark ?? false;
  const duration = Number(values.duration ?? defaultDuration);
  if (!durations.includes(duration))
    throw new Error(
      `戦闘時間は ${durations.join(" または ")} 秒を指定してください。`,
    );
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
      : generated
        ? partyCases(duration, values.main, !!values.recommended)
        : [`duration=${duration}`]);
  if (inputs.length === 0) throw new Error("ケースが1件も指定されていません。");
  const cases = inputs.map(readCase);
  const jobs = Number(
    values.jobs ??
      (benchmark
        ? 1
        : Math.min(availableParallelism(), cases.length > 64 ? 4 : 2)),
  );
  if (!Number.isSafeInteger(jobs) || jobs < 1)
    throw new Error("--jobs には1以上の整数を指定してください。");
  if (benchmark && jobs !== 1)
    throw new Error("速度計測時の --jobs には1を指定してください。");
  return {
    cases,
    jobs,
    regression,
    benchmark,
    baseline,
    json: values.json,
    changedOnly: values["changed-only"] ?? false,
  };
}

async function main() {
  const options = readOptions();
  if (!options) return;
  const { cases, jobs, regression, benchmark, baseline, json, changedOnly } =
    options;
  const runs = benchmark
    ? runBatch(cases, regression, true)
    : await runCases(cases, Math.min(jobs, cases.length), regression);
  if (json && baseline) {
    const comparisons = runs.flatMap((after, index) => {
      const before = baseline.runs[index];
      if (changedOnly && after.teamDps === before.teamDps) return [];
      return [
        {
          case: index + 1,
          before,
          after,
          teamDpsDelta: after.teamDps - before.teamDps,
          elapsedMsDelta:
            after.elapsedMs !== undefined && before.elapsedMs !== undefined
              ? after.elapsedMs - before.elapsedMs
              : undefined,
        },
      ];
    });
    console.log(JSON.stringify({ comparisons }));
    return;
  }
  if (json) {
    const { enemy, windCharge } = preset;
    const snapshot: Snapshot = {
      version: 1,
      ...(regression ? { regression: true } : {}),
      ...(benchmark ? { benchmark: true } : {}),
      enemy,
      windCharge,
      runs,
    };
    console.log(JSON.stringify(snapshot));
    return;
  }
  if (regression && baseline) {
    console.log(regressionReport(runs, baseline.runs, changedOnly));
    if (!benchmark) return;
    console.log();
  }
  console.log(caseTable(runs, baseline?.runs, changedOnly));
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
