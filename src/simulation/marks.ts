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
  withExit?: boolean,
];
type MarkEvent = MarkEffect & {
  at: number;
  heldMarkAlternatives?: Marks;
  trackMissing?: boolean;
};

export type MarkConsumption = {
  attack?: Action;
  count: number;
  byElement: Marks;
};

export type MarkDemand = {
  recipient: Member;
  actions: readonly ActorAction[];
  missing: Marks;
  consumed: number;
  attack?: Action;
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
  preparation?: {
    pursuitThrough: number;
    deadline?: number;
    recipient: Member;
    omitGrantsFrom?: Member;
  },
) {
  const deadline = preparation?.deadline ?? combat.actionDeadline;
  const stock = Object.fromEntries(
    elements.map((element) => [element, combat.countMarks(element)]),
  ) as Required<Marks>;
  let lastMark = combat.lastObtainedMark;
  const missing: Marks = {};
  const events: MarkEvent[] = [];
  let nextActionAt = 0;
  let previousStart = 0;
  for (const [actor, action, startsAt, trackMissing, withExit] of actions) {
    if (!combat.ready(actor, action)) continue;
    const at = startsAt ?? nextActionAt;
    const hits = actionHits(combat, actor, action);
    const effectAt = (offset: number) =>
      (Math.round(at * second) + Math.round(offset * second)) / second;
    const end = effectAt(actionDuration(action, hits));
    const omitted = preparation?.omitGrantsFrom;
    const grants =
      actor !== omitted?.character.actor && actor !== omitted?.kibo.actor;
    const grantsMarks = grants
      ? combat.marksGrantedBy(actor, action)
      : undefined;
    if (grantsMarks || action.heldMarkAlternatives)
      events.splice(withExit ? previousStart : events.length, 0, {
        at,
        grantsMarks,
        heldMarkAlternatives: action.heldMarkAlternatives,
        trackMissing,
      });
    previousStart = events.length;
    for (const hit of hits) {
      if (hit.consumes || hit.grantsMarks)
        events.push({
          ...hit,
          action,
          grantsMarks: grants ? hit.grantsMarks : undefined,
          at: effectAt(hit.at),
          trackMissing,
        });
    }
    if (grants && action.grantsMarksOnEnd)
      events.push({ at: end, grantsMarks: action.grantsMarksOnEnd });
    for (const hit of action.hitsAfterEnd ?? []) {
      if (hit.consumes || hit.grantsMarks)
        events.push({
          ...hit,
          action,
          grantsMarks: grants ? hit.grantsMarks : undefined,
          at: (Math.round(end * second) + Math.round(hit.at * second)) / second,
          trackMissing,
        });
    }
    nextActionAt = Math.max(nextActionAt, end);
  }
  if (preparation) {
    events.unshift(
      ...combat.pendingMarkEffects(deadline).map((effect) => ({
        ...effect,
        at: (effect.at - combat.time) / second,
        trackMissing:
          effect.actor === preparation.recipient.character.actor ||
          effect.actor === preparation.recipient.kibo.actor,
      })),
    );
  }

  let pursuitGain = 0;
  let nextConsumption:
    | { missing: Marks; consumed: number; attack?: Action }
    | undefined;
  const consumption: MarkConsumption[] = [];
  events.sort((a, b) => a.at - b.at);
  for (const event of events) {
    if (preparation && combat.time + Math.round(event.at * second) > deadline)
      break;
    const held = event.heldMarkAlternatives;
    if (
      event.trackMissing !== false &&
      !preparation &&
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
    const tracked = consumes && event.trackMissing !== false;
    const nearest = tracked && !nextConsumption && preparation;
    if (nearest) {
      const missing: Marks = {};
      for (const element of elements) {
        const requested =
          typeof event.consumes === "function"
            ? event.consumes({ ...stock, [element]: markLimit })[element]
            : consumes[element];
        if (requested && requested > stock[element])
          missing[element] = requested - stock[element];
      }
      nextConsumption = { missing, consumed: 0, attack: event.action };
    }
    let consumed = 0;
    const byElement: Marks = {};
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
      consumed += count;
      if (tracked && typeof event.consumes !== "function")
        byElement[element] = count;
      stock[element] -= count;
      const refund =
        count === requested ? (event.refundsMarks?.[element] ?? 0) : 0;
      if (refund && stock[element] < markLimit) lastMark = element;
      stock[element] = Math.min(markLimit, stock[element] + refund);
    }
    if (tracked)
      consumption.push({ attack: event.action, count: consumed, byElement });
    if (nearest && nextConsumption) {
      nextConsumption.consumed = consumed;
      const maximum = Object.values(consumes).reduce(
        (sum, count) => sum + count,
        0,
      );
      if (consumed >= maximum) nextConsumption.missing = {};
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
  return {
    stock,
    missing,
    lastMark,
    pursuitGain,
    nextConsumption,
    consumption,
  };
}

export function onlyGrantsMarks(actor: Actor, action: Action): boolean {
  return Boolean(
    (action.grantsMarks || action.grantsMarksOnEnd) &&
      !action.category &&
      !action.hits &&
      !action.hitsAfterEnd &&
      !action.partyBuffOnEnd &&
      !action.partyBuffsOnStart &&
      !action.onStart &&
      !action.onEnd &&
      !actor.onCast,
  );
}
