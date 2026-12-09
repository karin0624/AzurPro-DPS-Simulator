import { elements, type Result } from "../simulation/types.ts";
import type { TraceAction, TraceDecision } from "../simulation/validation.ts";
import type {
  BattleTimeline,
  JsonValue,
  TimelineCoverage,
  TimelineEvent,
  TimelinePhase,
  TimelineRange,
} from "./timeline.ts";

type SimulationTimelineOptions = {
  id: string;
  label?: string;
  duration?: number;
  provenance?: BattleTimeline["provenance"];
};

const actionId = (id: number) => `action-${id}`;
const inputId = (id: number) => `input-${id}`;

function time({
  at,
  battleAt,
}: {
  at: number;
  battleAt: number;
}): TimelineEvent["time"] {
  return { elapsed: [at, at], battle: [battleAt, battleAt] };
}

function definedDetails(
  values: Record<string, JsonValue | undefined>,
): Record<string, JsonValue> {
  return Object.fromEntries(
    Object.entries(values).filter(
      (entry): entry is [string, JsonValue] => entry[1] !== undefined,
    ),
  );
}

function eventPhase(action: TraceAction): TimelinePhase {
  if (action.actionId === "switch") return "switch";
  if (action.actionId === "break") return "state";
  return "activation";
}

function selectedInput(
  decision: TraceDecision,
  action?: TraceAction,
): TimelineEvent | undefined {
  const { selected } = decision;
  let actorId: string | undefined;
  let skillId: string | undefined;
  if (selected.kind === "action") {
    ({ actorId, actionId: skillId } = selected);
  } else if (selected.kind === "switch") {
    actorId = selected.memberId;
    skillId = "switch";
  } else if (selected.kind === "joint") {
    actorId = decision.activeMemberId ?? action?.actorId;
    skillId = "joint";
  } else if (selected.kind === "special") {
    actorId = action?.actorId;
    skillId = action?.actionId;
  }
  if (!actorId || !skillId) return;
  return {
    id: inputId(decision.id),
    phase: "input",
    actorId,
    skillId,
    label: action?.name,
    time: time(decision),
    details: definedDetails({
      ...decision,
      at: undefined,
      battleAt: undefined,
      stateFingerprint: undefined,
      kind: selected.kind,
      inputSource: "selection",
    }),
  };
}

function actionEvents(
  action: TraceAction,
  inputs: ReadonlyMap<number, TimelineEvent>,
): TimelineEvent[] {
  const id = actionId(action.id);
  const phase = eventPhase(action);
  const identity = {
    actorId: phase === "state" ? "enemy" : action.actorId,
    skillId: action.actionId,
  };
  const input =
    action.decision === undefined ? undefined : inputs.get(action.decision);
  const relation =
    phase === "activation" || phase === "switch" ? input?.id : undefined;
  const parentId = phase === "activation" ? id : undefined;
  return [
    {
      id,
      ...identity,
      phase,
      inputId: relation,
      label: action.name,
      time: time(action),
      details: definedDetails({
        memberId: action.memberId,
        category: action.category,
        source: action.source,
        decision: action.decision,
        causedBy:
          action.causedBy === undefined ? undefined : actionId(action.causedBy),
        causedByActorId: phase === "state" ? action.actorId : undefined,
        ...action.state,
        timing: action.timing && definedDetails(action.timing),
        damageEvents: action.damageEvents.map(definedDetails),
        markChanges: action.markChanges,
      }),
    },
    ...action.hits.map(
      (hit, index): TimelineEvent => ({
        id: `${id}-hit-${index + 1}`,
        ...identity,
        phase: "hit",
        parentId,
        time: time(hit),
        details: definedDetails({
          index: hit.index,
          phase: hit.phase,
          element: hit.element,
          multiplier: hit.multiplier,
          stanceBefore: hit.stanceBefore,
          stanceAfter: hit.stanceAfter,
          stanceDamage: hit.stanceDamage,
          marksBefore: hit.marksBefore,
          marksAfter: hit.marksAfter,
          damage: hit.damage,
          breakDamage: hit.breakDamage,
          duringBreak: hit.duringBreak,
        }),
      }),
    ),
    ...action.markChanges.map(
      (change, index): TimelineEvent => ({
        id: `${id}-mark-${index + 1}`,
        phase: "effect",
        actorId: action.actorId,
        skillId: `mark:${change.element}`,
        parentId,
        time: time(change),
        details: { before: change.before, after: change.after },
      }),
    ),
    ...action.damageEvents.flatMap((damage, index): TimelineEvent[] =>
      damage.hitId === undefined
        ? [
            {
              id: `${id}-damage-${index + 1}`,
              phase: "effect",
              actorId: damage.actorId,
              skillId: `damage:${damage.category}`,
              label: damage.category,
              parentId,
              time: time(damage),
              details: {
                damage: damage.damage,
                duringBreak: damage.duringBreak,
              },
            },
          ]
        : [],
    ),
  ];
}

export function timelineFromSimulation(
  result: Result,
  options: SimulationTimelineOptions,
): BattleTimeline {
  const { trace } = result;
  if (!trace) throw new Error("Simulation timeline requires an enabled trace");
  const executed = new Map<number, TraceAction>();
  for (const action of trace.actions) {
    if (
      action.source !== "input" ||
      action.decision === undefined ||
      executed.has(action.decision)
    )
      continue;
    executed.set(action.decision, action);
  }
  const inputs = new Map<number, TimelineEvent>();
  for (const decision of trace.decisions) {
    const input = selectedInput(decision, executed.get(decision.id));
    if (input) inputs.set(decision.id, input);
  }
  const events: TimelineEvent[] = [];
  const emitted = new Set<number>();
  for (const action of trace.actions) {
    const decision = action.decision;
    const input = decision === undefined ? undefined : inputs.get(decision);
    if (decision !== undefined && input && !emitted.has(decision)) {
      events.push(input);
      emitted.add(decision);
    }
    events.push(...actionEvents(action, inputs));
  }
  for (const [decision, input] of inputs) {
    if (!emitted.has(decision)) events.push(input);
  }
  events.sort((left, right) => left.time.elapsed[0] - right.time.elapsed[0]);
  const battleEnd = events.reduce(
    (end, event) => Math.max(end, event.time.battle[1]),
    trace.endedAt?.battleAt ?? options.duration ?? 0,
  );
  const elapsedEnd = Math.max(
    trace.endedAt?.at ?? 0,
    events.at(-1)?.time.elapsed[1] ?? 0,
  );
  const start = events[0];
  const battleStart = Math.min(0, start?.time.battle[0] ?? 0);
  const elapsedStart = Math.min(0, start?.time.elapsed[0] ?? 0);
  const coverage: TimelineCoverage[] = [];
  const clocks = [
    ["battle", [battleStart, battleEnd]],
    ["elapsed", [elapsedStart, elapsedEnd]],
  ] as const satisfies readonly (readonly [string, TimelineRange])[];
  for (const [clock, range] of clocks) {
    coverage.push({
      clock,
      range,
      phases: ["input", "activation", "switch", "hit"],
    });
    coverage.push({
      clock,
      range,
      phases: ["state"],
      actorId: "enemy",
      skillId: "break",
    });
    for (const element of elements)
      coverage.push({
        clock,
        range,
        phases: ["effect"],
        skillId: `mark:${element}`,
      });
  }
  return {
    version: 1,
    id: options.id,
    source: { kind: "simulation", label: options.label ?? options.id },
    provenance: {
      ...options.provenance,
      simulation: definedDetails({
        totalDamage: result.totalDamage,
        damagePerSecond: result.damagePerSecond,
        breakWindows: result.breakWindows,
        intervention:
          trace.intervention &&
          definedDetails({
            ...trace.intervention,
            request: definedDetails(trace.intervention.request),
          }),
        unusedOverrides: trace.unusedOverrides,
      }),
    },
    clocks: [
      { id: "battle", unit: "ms" },
      { id: "elapsed", unit: "ms" },
    ],
    coverage,
    events,
  };
}
