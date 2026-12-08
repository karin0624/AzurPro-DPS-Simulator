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
  type ActionProjection,
  type Actor,
  type Element,
  elements,
  type MarkRequest,
  type Marks,
  type Member,
  type PlannedAction,
  type TimedAction,
} from "./types.ts";

export type { MarkRequest } from "./types.ts";

export function resolveActions(
  combat: Combat,
  planned: PlannedAction,
  projection?: ActionProjection,
): readonly Action[] {
  const resolved =
    typeof planned === "function" ? planned(combat, projection) : planned;
  return Array.isArray(resolved) ? resolved : [resolved];
}

type MarkEvent = MarkEffect & {
  at: number;
  pendingOrder?: number;
  heldMarkAlternatives?: Marks;
  trackMissing?: boolean;
  cast?: number;
  phase?: "start" | "end" | number;
};

export type MarkObservation = {
  before: Readonly<Required<Marks>>;
  after: Readonly<Required<Marks>>;
  consumed: Readonly<Marks>;
  granted: Readonly<Marks>;
};

export type MarkConsumption = {
  attack?: Action;
  cast?: number;
  count: number;
  byElement: Marks;
};

export type MarkDemand = {
  recipient: Member;
  actions: readonly (readonly [Actor, PlannedAction])[];
  missing: Marks;
  consumed: number;
  attack?: Action;
  request?: MarkRequest;
  consumption?: readonly MarkConsumption[];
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
): TimedAction[] {
  return rotation.flatMap((planned) =>
    resolveActions(combat, planned).map((action) => [actor, action] as const),
  );
}

export function projectMarks(
  combat: Combat,
  actions: readonly TimedAction[],
  preparation?: {
    pursuitThrough: number;
    deadline?: number;
    recipient: Member;
    omitGrantsFrom?: Member;
    allRequests?: boolean;
    observe?: (event: MarkEvent, observation: MarkObservation) => void;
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
  const observe = preparation?.observe;
  for (const [
    cast,
    [actor, action, startsAt, trackMissing, withExit],
  ] of actions.entries()) {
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
    if (grantsMarks || action.heldMarkAlternatives || observe)
      events.splice(withExit ? previousStart : events.length, 0, {
        at,
        action,
        cast,
        phase: "start",
        grantsMarks,
        heldMarkAlternatives: action.heldMarkAlternatives,
        trackMissing,
      });
    previousStart = events.length;
    for (const [phase, hit] of hits.entries()) {
      if (hit.consumes || hit.grantsMarks || observe)
        events.push({
          ...hit,
          action,
          cast,
          phase,
          grantsMarks: grants ? hit.grantsMarks : undefined,
          grantsMarksOnConsume: grants ? hit.grantsMarksOnConsume : undefined,
          at: effectAt(hit.at),
          trackMissing,
        });
    }
    if ((grants && action.grantsMarksOnEnd) || observe)
      events.push({
        at: end,
        cast,
        phase: "end",
        grantsMarks: grants ? action.grantsMarksOnEnd : undefined,
      });
    for (const [index, hit] of (action.hitsAfterEnd ?? []).entries()) {
      if (hit.consumes || hit.grantsMarks || observe)
        events.push({
          ...hit,
          action,
          cast,
          phase: hits.length + index,
          grantsMarks: grants ? hit.grantsMarks : undefined,
          grantsMarksOnConsume: grants ? hit.grantsMarksOnConsume : undefined,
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
  const requests: MarkRequest[] = [];
  const occurrences = preparation?.allRequests
    ? new Map<MarkRequest["attack"], Map<MarkRequest["phase"], number>>()
    : undefined;
  const consumption: MarkConsumption[] = [];
  events.sort((a, b) => a.at - b.at);
  function recordRequest(
    { action: attack, at, phase, pendingOrder, cast }: MarkEvent,
    missing: Marks,
    consumed: number,
  ) {
    const phases = occurrences?.get(attack);
    const occurrence = phases?.get(phase) ?? 0;
    if (phases) phases.set(phase, occurrence + 1);
    else occurrences?.set(attack, new Map([[phase, 1]]));
    requests.push({
      at: combat.time + Math.round(at * second),
      missing,
      consumed,
      attack,
      phase,
      occurrence,
      pendingOrder,
      cast,
    });
  }
  function grant(
    markGrant: MarkEffect["grantsMarks"],
    at: number,
    gained?: Marks,
  ) {
    const grants = resolveMarkGrant(
      markGrant,
      stock,
      lastMark,
      combat.time + Math.round(at * second),
    );
    for (const element of elements) {
      const granted = Math.min(
        grants?.[element] ?? 0,
        markLimit - stock[element],
      );
      if (!granted) continue;
      lastMark = element;
      stock[element] += granted;
      if (gained) gained[element] = (gained[element] ?? 0) + granted;
    }
  }
  for (const event of events) {
    if (preparation && combat.time + Math.round(event.at * second) > deadline)
      break;
    const before = observe ? { ...stock } : undefined;
    const consumedMarks: Marks | undefined = observe ? {} : undefined;
    const grantedMarks: Marks | undefined = observe ? {} : undefined;
    const held = event.heldMarkAlternatives;
    const tracked = event.trackMissing !== false;
    const recordsRequest =
      tracked && preparation && (preparation.allRequests || !requests.length);
    if (held && recordsRequest) {
      const met = holdsAnyMarks(held, (element) => stock[element]);
      const missing: Marks = {};
      if (!met) {
        for (const element of elements) {
          const required = held[element];
          if (required) missing[element] = required - stock[element];
        }
      }
      recordRequest(event, missing, Number(met));
    }
    if (
      tracked &&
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
    let requestMissing: Marks | undefined;
    if (consumes && recordsRequest) {
      requestMissing = {};
      for (const element of elements) {
        const requested =
          typeof event.consumes === "function"
            ? event.consumes({ ...stock, [element]: markLimit })[element]
            : consumes[element];
        if (requested && requested > stock[element])
          requestMissing[element] = requested - stock[element];
      }
    }
    let consumed = 0;
    const byElement: Marks | undefined =
      tracked && consumes && typeof event.consumes !== "function"
        ? {}
        : undefined;
    const buildsPursuit = buildsBreakPursuit(event);
    for (const element of elements) {
      const requested = consumes?.[element] ?? 0;
      const count = Math.min(requested, stock[element]);
      if (tracked && count < requested)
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
      if (consumedMarks) consumedMarks[element] = count;
      if (byElement) byElement[element] = count;
      stock[element] -= count;
      const refund =
        count === requested ? (event.refundsMarks?.[element] ?? 0) : 0;
      if (refund && stock[element] < markLimit) lastMark = element;
      if (refund && grantedMarks)
        grantedMarks[element] = Math.min(refund, markLimit - stock[element]);
      stock[element] = Math.min(markLimit, stock[element] + refund);
    }
    if (tracked && consumes)
      consumption.push({
        attack: event.action,
        cast: event.cast,
        count: consumed,
        byElement: byElement ?? {},
      });
    if (requestMissing && consumes) {
      const maximum = Object.values(consumes).reduce(
        (sum, count) => sum + count,
        0,
      );
      recordRequest(
        event,
        maximum > 0 && consumed >= maximum ? {} : requestMissing,
        consumed,
      );
    }
    if (consumed) grant(event.grantsMarksOnConsume, event.at, grantedMarks);
    grant(event.grantsMarks, event.at, grantedMarks);
    if (observe && before && consumedMarks && grantedMarks)
      observe(event, {
        before,
        after: { ...stock },
        consumed: consumedMarks,
        granted: grantedMarks,
      });
  }
  return {
    stock,
    missing,
    lastMark,
    pursuitGain,
    requests: requests as readonly MarkRequest[],
    consumption,
  };
}

export function pendingMarkConflict(
  combat: Combat,
  actor: Actor,
  action: Action,
  requests: readonly MarkRequest[],
  prefix?: { actions: readonly TimedAction[]; at: number; recipient: Member },
): number | undefined {
  if (!requests.length) return;
  const deadline = Math.min(
    combat.actionDeadline,
    Math.max(...requests.map(({ at }) => at)),
  );
  const time = prefix?.at ?? combat.time;
  const effects = combat
    .pendingMarkEffects(deadline)
    .filter(({ at }) => at > time);
  if (!effects.some(({ grantsMarks }) => grantsMarks === "repeatLast")) return;
  const projected =
    prefix &&
    projectMarks(combat, prefix.actions, {
      recipient: prefix.recipient,
      pursuitThrough: 0,
      deadline: time,
    });
  const lastMark = projected ? projected.lastMark : combat.lastObtainedMark;
  if (!lastMark) return;
  const stock =
    projected?.stock ??
    (Object.fromEntries(
      elements.map((element) => [element, combat.countMarks(element)]),
    ) as Required<Marks>);
  const pending = effects.find((effect) => {
    if (effect.grantsMarks === "repeatLast") return true;
    const grants = effect.grantsMarks;
    const consumes =
      typeof effect.consumes === "function"
        ? effect.consumes(stock)
        : effect.consumes;
    return elements.some(
      (element) =>
        ((grants?.[element] ?? 0) > 0 && stock[element] < markLimit) ||
        ((effect.grantsMarksOnConsume || effect.refundsMarks) &&
          Math.min(consumes?.[element] ?? 0, stock[element]) >=
            (effect.minimumMarks ?? 1)),
    );
  });
  if (pending?.grantsMarks !== "repeatLast" || pending.consumes) return;
  const hits = actionHits(combat, actor, action);
  const end = time + Math.round(actionDuration(action, hits) * second);
  const grants = [
    { at: time, marks: combat.marksGrantedBy(actor, action) },
    ...hits.map(({ at, grantsMarks }) => ({
      at: time + Math.round(at * second),
      marks: grantsMarks,
    })),
    { at: end, marks: action.grantsMarksOnEnd },
    ...(action.hitsAfterEnd ?? []).map(({ at, grantsMarks }) => ({
      at: end + Math.round(at * second),
      marks: grantsMarks,
    })),
  ].filter(({ at, marks }) => marks && at < pending.at);
  if (!grants.length) return;
  const stockAfter = { ...stock };
  const gained: Marks = {};
  let lastAfter = lastMark;
  for (const { at, marks } of grants.sort((a, b) => a.at - b.at)) {
    const generated = resolveMarkGrant(marks, stockAfter, lastAfter, at);
    for (const element of elements) {
      const supply = Math.min(
        generated?.[element] ?? 0,
        markLimit - stockAfter[element],
      );
      if (supply <= 0) continue;
      stockAfter[element] += supply;
      gained[element] = (gained[element] ?? 0) + supply;
      lastAfter = element;
    }
  }
  const reserved = resolveMarkGrant(
    pending.grantsMarks,
    stock,
    lastMark,
    pending.at,
  );
  const remaining = resolveMarkGrant(
    pending.grantsMarks,
    stockAfter,
    lastAfter,
    pending.at,
  );
  for (const { at, missing } of requests) {
    if (pending.at > at) continue;
    const covers = (grants: Marks | undefined, immediate: Marks = {}) =>
      elements.some((element) => {
        const required = missing[element];
        return (
          required &&
          (grants?.[element] ?? 0) + (immediate[element] ?? 0) >= required
        );
      });
    if (covers(reserved) && !covers(remaining, gained)) return pending.at;
  }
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
