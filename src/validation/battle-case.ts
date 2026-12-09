import { simulate } from "../simulation/simulate.ts";
import type { Actor, Result, Scenario } from "../simulation/types.ts";
import type {
  InputChoice,
  Intervention,
  SimulationTrace,
} from "../simulation/validation.ts";
import {
  invalid,
  type Json,
  json,
  oneOf,
  optional,
  readEvidence,
  record,
  shape,
  string,
} from "./case-evidence.ts";
import { type BattleExperiment, buildCaseScenario } from "./case-scenario.ts";
import {
  type BattleTimeline,
  type JsonValue,
  parseTimeline,
} from "./timeline.ts";
import { timelineFromSimulation } from "./timeline-simulation.ts";

export type { BattleExperiment } from "./case-scenario.ts";

export type BattleCaseOptions = {
  hypothesis?: string;
  intervention?: Intervention;
  experiment?: BattleExperiment;
  experimentModule?: string;
  experimentHash?: string;
  revision?: Readonly<Record<string, JsonValue>>;
};

export function readInputChoice(value: unknown): InputChoice {
  const input = record(value, "/input");
  const kind = oneOf(input.kind, "/input/kind", [
    "action",
    "switch",
    "special",
    "joint",
    "wait",
  ]);
  if (kind === "action") {
    shape(input, "/input", ["kind", "actorId", "actionId"]);
    return {
      kind,
      actorId: string(input.actorId, "/input/actorId"),
      actionId: string(input.actionId, "/input/actionId"),
    };
  }
  if (kind === "switch") {
    shape(input, "/input", ["kind", "memberId"]);
    return { kind, memberId: string(input.memberId, "/input/memberId") };
  }
  shape(input, "/input", ["kind"]);
  return { kind };
}

function snapshotActor({
  id,
  name,
  level,
  baseAttack,
  baseDefense,
  defense,
  baseHp,
  maxHp,
  baseExStrength,
  breakValue,
  flatAttack,
  chargePerSecond,
  elementBonuses,
  actionBonuses,
  bonuses,
}: Actor) {
  return {
    id,
    name,
    level,
    baseAttack,
    baseDefense,
    defense,
    baseHp,
    maxHp,
    baseExStrength,
    breakValue,
    flatAttack,
    chargePerSecond,
    elementBonuses,
    actionBonuses,
    bonuses,
  };
}

function snapshotScenario(scenario: Scenario) {
  return {
    durationMs: scenario.duration,
    enemy: scenario.enemy,
    windCharge: scenario.windCharge,
    members: scenario.members.map((member) => ({
      id: member.character.actor.id,
      main: member.isMain,
      tuning: member.characterStage,
      stats: snapshotActor(member.character.actor),
      anima: member.disabledAnima
        ? null
        : { id: member.anima, stage: member.animaStage },
      equipment: member.disabledEquipment ? null : member.equipment,
      affixes: member.equipmentAffixes,
      kibo: member.disabledKibo ? null : snapshotActor(member.kibo.actor),
    })),
  };
}

export function experimentReference(value: unknown) {
  return optional(value, "/experiment", (value, path) => {
    const input = shape(value, path, ["module", "version", "parameters"]);
    return {
      module: optional(input.module, "/experiment/module", string),
      version: optional(input.version, "/experiment/version", string),
      parameters:
        input.parameters === undefined
          ? {}
          : (record(
              json(input.parameters, "/experiment/parameters"),
              "/experiment/parameters",
            ) as Record<string, Json>),
    };
  });
}

export function resolveBattleCase(
  input: unknown,
  options: BattleCaseOptions = {},
) {
  const {
    values,
    evidence,
    input: source,
  } = readEvidence(input, options.hypothesis);
  shape(values, "", [
    "version",
    "id",
    "label",
    "durationMs",
    "members",
    "enemy",
    "windCharge",
    "initialState",
    "timingOverrides",
    "experiment",
    "observations",
  ]);
  const id = string(values.id, "/id");
  const label = optional(values.label, "/label", string) ?? id;
  const experiment = experimentReference(values.experiment);
  if (experiment && !options.experiment)
    invalid("/experiment", "requires the declared experiment module");
  const version =
    options.experiment &&
    string(options.experiment.version, "/experiment/version");
  if (experiment?.version && experiment.version !== version)
    invalid("/experiment/version", "does not match the loaded module");
  const parameters = experiment?.parameters ?? {};
  const models = options.experiment?.setup({ id, parameters });
  const resolved = buildCaseScenario(values, models);
  const initial = resolved.initialState;
  const opening = initial?.opening ?? "battle-start";
  const main = resolved.scenario.members.find((member) => member.isMain);
  const ignored = evidence
    .filter(({ state }) => state === "unknown" || state === "absent")
    .map(({ path, state }) => ({
      path,
      reason:
        state === "unknown"
          ? "Unknown. Any simulation fallback is recorded separately in effective inputs and model notes."
          : "Observed or declared absent.",
      state,
    }));
  const provenance = {
    source,
    hypothesis: options.hypothesis,
    evidence,
    ignored,
    factorsAndModels: resolved.memberInputs,
    notes: resolved.notes,
    revision: options.revision,
    experiment: options.experiment && {
      module: experiment?.module ?? options.experimentModule,
      version,
      parameters,
      sha256: options.experimentHash,
    },
    effective: {
      ...snapshotScenario(resolved.scenario),
      initialState: {
        ...initial,
        opening,
        battleStartEffects:
          initial?.battleStartEffects ?? opening === "battle-start",
        activeMemberId:
          initial?.activeMemberId ??
          (opening === "already-active" ? main?.character.actor.id : undefined),
        stance: initial?.stance ?? resolved.scenario.enemy.stance?.max,
      },
      timingOverrides: resolved.timingOverrides,
    },
  };
  return { id, label, provenance, ...resolved };
}

export type BattleCaseRun = {
  version: 1;
  id: string;
  inputs: Readonly<Record<string, JsonValue>>;
  summary: {
    durationMs: number;
    totalDamage: number;
    damagePerSecond: number;
    breakWindows: Result["breakWindows"];
    damageByMember: Record<string, number>;
  };
  timeline: BattleTimeline;
  trace: SimulationTrace;
};

export function runBattleCase(
  input: unknown,
  options: BattleCaseOptions = {},
): BattleCaseRun {
  return runResolvedBattleCase(
    resolveBattleCase(input, options),
    options.intervention,
  );
}

export function runResolvedBattleCase(
  resolved: ReturnType<typeof resolveBattleCase>,
  intervention?: Intervention,
): BattleCaseRun {
  const result = simulate(resolved.scenario, {
    trace: true,
    initialState: resolved.initialState,
    timingOverrides: resolved.timingOverrides,
    intervention,
  });
  const { trace } = result;
  if (!trace) throw new Error("Validation simulation did not return a trace.");
  const id = [
    resolved.id,
    resolved.provenance.hypothesis,
    intervention && "alternative",
  ]
    .filter(Boolean)
    .join("/");
  const damageByMember: Record<string, number> = Object.fromEntries(
    resolved.scenario.members.map(({ character }) => [character.actor.id, 0]),
  );
  for (const { memberId, damage } of result.timeline)
    damageByMember[memberId] = (damageByMember[memberId] ?? 0) + damage;

  const openingState = trace.initial;
  const {
    marks,
    resources,
    charges,
    activeMemberId,
    lastObtainedMark,
    stance,
    duringBreak,
  } = openingState ?? {};
  const chargesByActor = Object.fromEntries(
    resolved.scenario.members.flatMap(({ character, kibo, disabledKibo }) =>
      (disabledKibo ? [character.actor] : [character.actor, kibo.actor]).map(
        ({ id }) => [id, charges?.[id] ?? 0],
      ),
    ),
  );
  const unknownStartingValues = resolved.provenance.evidence.flatMap(
    ({ path, state }) => {
      if (state !== "unknown") return [];
      const match = /^\/initialState\/(marks|charges|resources)\/([^/]+)$/.exec(
        path,
      );
      if (!match) return [];
      const [, collection, encodedKey] = match;
      const key = encodedKey.replaceAll("~1", "/").replaceAll("~0", "~");
      const values = { marks, charges: chargesByActor, resources }[
        collection as "marks" | "charges" | "resources"
      ];
      const value = (values as Record<string, number> | undefined)?.[key] ?? 0;
      return [
        {
          path,
          status: "computed",
          detail: `Starts at ${value} after modeled start effects.`,
        },
      ];
    },
  );
  const unusedCooldowns = (trace.unreferencedCooldowns ?? []).map(
    (cooldown) => ({
      path: `/initialState/cooldowns/${resolved.initialState?.cooldowns?.indexOf(cooldown)}`,
      status: "unsupported",
      detail: `The simulation never queried ${cooldown.actorId}/${cooldown.actionId}. This initial cooldown had no effect in this run.`,
    }),
  );
  const unusedTimings = (trace.unusedOverrides ?? []).map(
    ({ actorId, actionId }) => ({
      path: `/timingOverrides/${resolved.timingOverrides.findIndex((entry) => entry.actorId === actorId && entry.actionId === actionId)}`,
      status: "ignored",
      detail: `The simulation did not apply this override for ${actorId}/${actionId}.`,
    }),
  );
  const inputs = JSON.parse(
    JSON.stringify({
      ...resolved.provenance,
      notes: [
        ...resolved.provenance.notes,
        ...unknownStartingValues,
        ...unusedCooldowns,
        ...unusedTimings,
      ],
      effective: {
        ...resolved.provenance.effective,
        intervention,
        openingState: openingState && {
          marks,
          resources,
          charges: chargesByActor,
          activeMemberId,
          lastObtainedMark,
          stance,
          duringBreak,
        },
      },
      unusedOverrides: trace.unusedOverrides,
    }),
  ) as Readonly<Record<string, JsonValue>>;
  const timeline = timelineFromSimulation(result, {
    id,
    label: resolved.label,
    duration: resolved.scenario.duration,
    provenance: inputs,
  });
  return {
    version: 1,
    id,
    inputs,
    summary: {
      durationMs: resolved.scenario.duration,
      totalDamage: result.totalDamage,
      damagePerSecond: result.damagePerSecond,
      breakWindows: result.breakWindows,
      damageByMember,
    },
    timeline,
    trace,
  };
}

export function readBattleTimeline(input: unknown): BattleTimeline {
  const object = record(input, "/");
  return parseTimeline(object.timeline ?? object);
}
