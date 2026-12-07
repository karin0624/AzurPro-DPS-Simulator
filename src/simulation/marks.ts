import { type Combat, markLimit } from "./combat.ts";
import { actionHits, lastHitTime } from "./hits.ts";
import {
  type Action,
  type Actor,
  elements,
  type Hit,
  type Marks,
  type PlannedAction,
} from "./types.ts";

export function resolveActions(
  combat: Combat,
  planned: PlannedAction,
): readonly Action[] {
  const resolved = typeof planned === "function" ? planned(combat) : planned;
  return Array.isArray(resolved) ? resolved : [resolved];
}

type ActorAction = readonly [Actor, Action, startsAt?: number];
type MarkEvent = Pick<Hit, "grantsMarks" | "consumes" | "refundsMarks"> & {
  at: number;
};

export type MarkDemand = {
  actions: readonly ActorAction[];
  missing: Marks;
};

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
) {
  const stock = { ...initialStock };
  const missing: Marks = {};
  const events: MarkEvent[] = [];
  let nextActionAt = 0;
  for (const [actor, action, startsAt] of actions) {
    if (!combat.ready(actor, action)) continue;
    const at = startsAt ?? nextActionAt;
    const hits = actionHits(combat, actor, action);
    const end =
      at + (hits.length ? lastHitTime(hits) : (action.effectDuration ?? 0));
    const grantsMarks = combat.marksGrantedBy(actor, action);
    if (grantsMarks) events.push({ at, grantsMarks });
    for (const hit of hits) {
      if (hit.consumes || hit.grantsMarks)
        events.push({ ...hit, at: at + hit.at });
    }
    if (action.grantsMarksOnEnd)
      events.push({ at: end, grantsMarks: action.grantsMarksOnEnd });
    for (const hit of action.hitsAfterEnd ?? []) {
      if (hit.consumes || hit.grantsMarks)
        events.push({ ...hit, at: end + hit.at });
    }
    nextActionAt = Math.max(nextActionAt, end);
  }

  events.sort((a, b) => a.at - b.at);
  for (const event of events) {
    const consumes =
      typeof event.consumes === "function"
        ? event.consumes(stock)
        : event.consumes;
    for (const element of elements) {
      const requested = consumes?.[element] ?? 0;
      const difference = stock[element] - requested;
      if (difference < 0)
        missing[element] = (missing[element] ?? 0) - difference;
      const refund =
        requested > 0 && difference >= 0
          ? (event.refundsMarks?.[element] ?? 0)
          : 0;
      stock[element] = Math.min(
        markLimit,
        Math.max(0, difference) + refund + (event.grantsMarks?.[element] ?? 0),
      );
    }
  }
  return { stock, missing };
}

export function suppliesMissingMarks(
  combat: Combat,
  actions: readonly ActorAction[],
  demand: MarkDemand,
): boolean {
  const { stock } = projectMarks(combat, actions);
  const remaining = projectMarks(combat, demand.actions, stock).missing;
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
