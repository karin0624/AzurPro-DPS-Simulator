import {
  actionDuration,
  buildsBreakPursuit,
  type Combat,
  type MarkEffect,
  markLimit,
  resolveMarkGrant,
  second,
} from "./combat.ts";
import { actionHits } from "./hits.ts";
import {
  type Action,
  type Actor,
  type Element,
  elements,
  type Marks,
  type Member,
  type PlannedAction,
} from "./types.ts";

export function resolveActions(
  combat: Combat,
  planned: PlannedAction,
): readonly Action[] {
  const resolved = typeof planned === "function" ? planned(combat) : planned;
  return Array.isArray(resolved) ? resolved : [resolved];
}

type ActorAction = readonly [
  Actor,
  Action,
  startsAt?: number,
  trackMissing?: boolean,
];
type MarkEvent = MarkEffect & {
  at: number;
  heldMarkAlternatives?: Marks;
  trackMissing?: boolean;
};

export type MarkDemand = {
  recipient: Member;
  actions: readonly ActorAction[];
  missing: Marks;
  departure?: ActorAction;
};

export function holdsAnyMarks(
  alternatives: Readonly<Marks>,
  count: (element: Element) => number,
): boolean {
  return elements.some(
    (element) => count(element) >= (alternatives[element] ?? Infinity),
  );
}

export function plannedActions(
  combat: Combat,
  actor: Actor,
  rotation: readonly PlannedAction[],
): ActorAction[] {
  return rotation.flatMap((planned) =>
    resolveActions(combat, planned).map((action) => [actor, action] as const),
  );
}

export function projectMarks(
  combat: Combat,
  actions: readonly ActorAction[],
  initialStock = Object.fromEntries(
    elements.map((element) => [element, combat.countMarks(element)]),
  ) as Required<Marks>,
  lastMark = combat.lastObtainedMark,
  preparation?: { pursuitThrough: number; trackHeldMarks?: boolean },
) {
  const stock = { ...initialStock };
  const missing: Marks = {};
  const events: MarkEvent[] = [];
  let nextActionAt = 0;
  for (const [actor, action, startsAt, trackMissing] of actions) {
    if (!combat.ready(actor, action)) continue;
    const at = startsAt ?? nextActionAt;
    const hits = actionHits(combat, actor, action);
    const effectAt = (offset: number) =>
      preparation
        ? (Math.round(at * second) + Math.round(offset * second)) / second
        : at + offset;
    const end = effectAt(actionDuration(action, hits));
    const grantsMarks = combat.marksGrantedBy(actor, action);
    if (grantsMarks || action.heldMarkAlternatives)
      events.push({
        at,
        grantsMarks,
        heldMarkAlternatives: action.heldMarkAlternatives,
        trackMissing,
      });
    for (const hit of hits) {
      if (hit.consumes || hit.grantsMarks)
        events.push({ ...hit, at: effectAt(hit.at), trackMissing });
    }
    if (action.grantsMarksOnEnd)
      events.push({ at: end, grantsMarks: action.grantsMarksOnEnd });
    for (const hit of action.hitsAfterEnd ?? []) {
      if (hit.consumes || hit.grantsMarks)
        events.push({ ...hit, at: end + hit.at, trackMissing });
    }
    nextActionAt = Math.max(nextActionAt, end);
  }
  if (preparation) {
    const through = Math.max(nextActionAt, ...events.map(({ at }) => at));
    events.unshift(
      ...combat
        .pendingMarkEffects(combat.time + Math.round(through * second))
        .map((effect) => ({
          ...effect,
          at: (effect.at - combat.time) / second,
          trackMissing: false,
        })),
    );
  }

  let pursuitGain = 0;
  events.sort((a, b) => a.at - b.at);
  for (const event of events) {
    const held = event.heldMarkAlternatives;
    if (
      event.trackMissing !== false &&
      preparation?.trackHeldMarks !== false &&
      held &&
      !holdsAnyMarks(held, (element) => stock[element])
    ) {
      for (const element of elements) {
        const required = held[element];
        if (required)
          missing[element] = Math.max(
            missing[element] ?? 0,
            required - stock[element],
          );
      }
    }
    const consumes =
      typeof event.consumes === "function"
        ? event.consumes(stock)
        : event.consumes;
    const buildsPursuit = buildsBreakPursuit(event);
    for (const element of elements) {
      const requested = consumes?.[element] ?? 0;
      const count = Math.min(requested, stock[element]);
      if (event.trackMissing !== false && count < requested)
        missing[element] = (missing[element] ?? 0) + requested - count;
      if (count < (event.minimumMarks ?? 1)) continue;
      if (
        count > 0 &&
        buildsPursuit &&
        event.at <= (preparation?.pursuitThrough ?? Infinity)
      ) {
        pursuitGain += count;
      }
      stock[element] -= count;
      const refund =
        count === requested ? (event.refundsMarks?.[element] ?? 0) : 0;
      if (refund && stock[element] < markLimit) lastMark = element;
      stock[element] = Math.min(markLimit, stock[element] + refund);
    }
    const grants = resolveMarkGrant(
      event.grantsMarks,
      stock,
      lastMark,
      combat.time + Math.round(event.at * second),
    );
    for (const element of elements) {
      const granted = grants?.[element] ?? 0;
      if (granted && stock[element] < markLimit) lastMark = element;
      stock[element] = Math.min(markLimit, stock[element] + granted);
    }
  }
  return { stock, missing, lastMark, pursuitGain };
}

export function suppliesMissingMarks(
  combat: Combat,
  actions: readonly ActorAction[],
  demand: MarkDemand,
  supplier?: Member,
): boolean {
  const destruction = demand.recipient !== combat.main;
  const active = combat.active?.character;
  const departure =
    destruction && supplier && combat.active !== supplier && active?.onExit
      ? ([active.actor, active.onExit, 0] as const)
      : undefined;
  const { stock, lastMark } = projectMarks(
    combat,
    departure ? [departure, ...actions] : actions,
  );
  const missingAfterSupply = ({ departure: exit, actions }: MarkDemand) =>
    projectMarks(
      combat,
      exit && !departure ? [exit, ...actions] : actions,
      stock,
      lastMark,
    ).missing;
  const remaining = missingAfterSupply(demand);
  if (destruction) {
    const total = (marks: Marks) =>
      Object.values(marks).reduce((sum, count) => sum + count, 0);
    return total(remaining) < total(demand.missing);
  }
  return elements.some(
    (element) => (remaining[element] ?? 0) < (demand.missing[element] ?? 0),
  );
}

export function onlyGrantsMarks(actor: Actor, action: Action): boolean {
  return Boolean(
    (action.grantsMarks || action.grantsMarksOnEnd) &&
      !action.category &&
      !action.hits &&
      !action.hitsAfterEnd &&
      !action.partyBuffOnEnd &&
      !action.onStart &&
      !action.onEnd &&
      !actor.onCast,
  );
}
