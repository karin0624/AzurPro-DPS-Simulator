import { type Combat, markLimit, resolveMarkGrant, second } from "./combat.ts";
import { actionHits, lastHitTime } from "./hits.ts";
import {
  type Action,
  type Actor,
  type Element,
  elements,
  type Hit,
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

type ActorAction = readonly [Actor, Action, startsAt?: number];
type MarkEvent = Pick<
  Hit,
  "grantsMarks" | "consumes" | "refundsMarks" | "minimumMarks"
> & {
  at: number;
  heldMarkAlternatives?: Marks;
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
    if (grantsMarks || action.heldMarkAlternatives)
      events.push({
        at,
        grantsMarks,
        heldMarkAlternatives: action.heldMarkAlternatives,
      });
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
    const held = event.heldMarkAlternatives;
    if (held && !holdsAnyMarks(held, (element) => stock[element])) {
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
    for (const element of elements) {
      const requested = consumes?.[element] ?? 0;
      const count = Math.min(requested, stock[element]);
      if (count < requested)
        missing[element] = (missing[element] ?? 0) + requested - count;
      if (count < (event.minimumMarks ?? 1)) continue;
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
  return { stock, missing, lastMark };
}

export function suppliesMissingMarks(
  combat: Combat,
  actions: readonly ActorAction[],
  demand: MarkDemand,
  supplier?: Member,
  mainDemand?: MarkDemand,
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
    if (mainDemand) {
      const remainingForMain = missingAfterSupply(mainDemand);
      if (
        elements.some(
          (element) =>
            (remainingForMain[element] ?? 0) >
            (mainDemand.missing[element] ?? 0),
        )
      )
        return false;
    }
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
