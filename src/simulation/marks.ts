import {
  buildsBreakPursuit,
  type Combat,
  type MarkEffect,
  markLimit,
  resolveMarkGrant,
  second,
} from "./combat.ts";
import { actionHits, actionHitsAfterEnd } from "./hits.ts";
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

type MarkState = { stock: Required<Marks>; lastMark?: Element };

function currentMarks(combat: Combat): MarkState {
  return {
    stock: Object.fromEntries(
      elements.map((element) => [element, combat.countMarks(element)]),
    ) as Required<Marks>,
    lastMark: combat.lastObtainedMark,
  };
}

function grantMarks(
  state: MarkState,
  grant: MarkEffect["grantsMarks"],
  at: number,
  gained?: Marks,
): void {
  const marks = resolveMarkGrant(grant, state.stock, state.lastMark, at);
  if (!marks) return;
  for (const element of elements)
    gainMark(state, element, marks[element] ?? 0, gained);
}

function gainMark(
  state: MarkState,
  element: Element,
  amount: number,
  gained?: Marks,
): void {
  const count = Math.min(amount, markLimit - state.stock[element]);
  if (count <= 0) return;
  state.lastMark = element;
  state.stock[element] += count;
  if (gained) gained[element] = (gained[element] ?? 0) + count;
}

function marksToConsume(effect: MarkEffect, stock: Readonly<Marks>) {
  return typeof effect.consumes === "function"
    ? effect.consumes(stock)
    : effect.consumes;
}

function consumeMarks(
  state: MarkState,
  event: MarkEffect,
  consumes: Marks | undefined,
  consumedMarks?: Marks,
  grantedMarks?: Marks,
  missing?: Marks,
): number {
  if (!consumes) return 0;
  const { stock } = state;
  let consumed = 0;
  for (const element of elements) {
    const requested = consumes[element] ?? 0;
    const count = Math.min(requested, stock[element]);
    if (missing && count < requested)
      missing[element] = (missing[element] ?? 0) + requested - count;
    if (count < (event.minimumMarks ?? 1)) continue;
    consumed += count;
    if (consumedMarks) consumedMarks[element] = count;
    stock[element] -= count;
    const refund =
      count === requested ? (event.refundsMarks?.[element] ?? 0) : 0;
    if (refund) gainMark(state, element, refund, grantedMarks);
  }
  return consumed;
}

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
  const state = currentMarks(combat);
  const { stock } = state;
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
    const end = effectAt(combat.motionDuration(actor, action, hits));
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
    for (const [index, hit] of actionHitsAfterEnd(
      combat,
      actor,
      action,
    ).entries()) {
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
  for (const event of events) {
    const at = combat.time + Math.round(event.at * second);
    if (preparation && at > deadline) break;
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
    const consumes = marksToConsume(event, stock);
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
    const byElement: Marks | undefined =
      tracked && consumes && typeof event.consumes !== "function"
        ? (consumedMarks ?? {})
        : undefined;
    const consumed = consumeMarks(
      state,
      event,
      consumes,
      consumedMarks ?? byElement,
      grantedMarks,
      tracked ? missing : undefined,
    );
    if (
      consumed &&
      buildsBreakPursuit(event) &&
      event.at <= (preparation?.pursuitThrough ?? Infinity)
    )
      pursuitGain += consumed;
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
    if (consumed)
      grantMarks(state, event.grantsMarksOnConsume, at, grantedMarks);
    grantMarks(state, event.grantsMarks, at, grantedMarks);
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
    lastMark: state.lastMark,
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
  const lastRepeat = effects.findLast(
    ({ grantsMarks }) => grantsMarks === "repeatLast",
  );
  if (!lastRepeat) return;
  const hits = actionHits(combat, actor, action);
  const end =
    time + Math.round(combat.motionDuration(actor, action, hits) * second);
  const grants = [
    { at: time, marks: combat.marksGrantedBy(actor, action) },
    ...hits.map(({ at, grantsMarks }) => ({
      at: time + Math.round(at * second),
      marks: grantsMarks,
    })),
    { at: end, marks: action.grantsMarksOnEnd },
    ...actionHitsAfterEnd(combat, actor, action).map(({ at, grantsMarks }) => ({
      at: end + Math.round(at * second),
      marks: grantsMarks,
    })),
  ].filter(({ at, marks }) => marks && at <= deadline);
  if (!grants.some(({ at }) => at < lastRepeat.at)) return;
  const scheduled: MarkState = prefix
    ? projectMarks(combat, prefix.actions, {
        recipient: prefix.recipient,
        pursuitThrough: 0,
        deadline: time,
      })
    : currentMarks(combat);
  const withInput: MarkState = {
    stock: { ...scheduled.stock },
    lastMark: scheduled.lastMark,
  };
  const reservations: Partial<
    Record<Element, { at: number; redirected: boolean }[]>
  > = {};
  const events = [
    ...requests
      .filter(({ at }) => at <= deadline)
      .map((request) => ({
        at: request.at,
        order: request.pendingOrder ?? Number.MAX_SAFE_INTEGER,
        request,
      })),
    ...effects.map((effect) => ({
      at: effect.at,
      order: effect.pendingOrder,
      effect,
    })),
    ...grants.map(({ at, marks }) => ({
      at,
      order: Number.MAX_SAFE_INTEGER - 1,
      marks,
    })),
  ].sort((a, b) => a.at - b.at || a.order - b.order);

  let waitUntil = time;
  for (const event of events) {
    if ("marks" in event) {
      grantMarks(withInput, event.marks, event.at);
      continue;
    }
    if ("request" in event) {
      let requiredUntil = Infinity;
      for (const element of elements) {
        const required = event.request.missing[element];
        if (!required) continue;
        const reserved = reservations[element] ?? [];
        const needed = scheduled.stock[element] - reserved.length + required;
        if (withInput.stock[element] >= needed) {
          requiredUntil = time;
          break;
        }
        if (reserved.length < required) continue;
        const redirected = reserved.filter(({ redirected }) => redirected);
        const index =
          Math.min(needed - withInput.stock[element], redirected.length) - 1;
        const conflict = redirected[index];
        if (conflict) requiredUntil = Math.min(requiredUntil, conflict.at);
      }
      if (Number.isFinite(requiredUntil))
        waitUntil = Math.max(waitUntil, requiredUntil);
      continue;
    }

    const { effect, at } = event;
    const consumed = consumeMarks(
      scheduled,
      effect,
      marksToConsume(effect, scheduled.stock),
    );
    const consumedWithInput = consumeMarks(
      withInput,
      effect,
      marksToConsume(effect, withInput.stock),
    );
    const directGrants: Marks = {};
    if (consumed) {
      for (const element of elements) {
        const reserved = reservations[element];
        if (reserved && reserved.length > scheduled.stock[element])
          reserved.length = scheduled.stock[element];
      }
      grantMarks(scheduled, effect.grantsMarksOnConsume, at, directGrants);
    }
    if (consumedWithInput)
      grantMarks(withInput, effect.grantsMarksOnConsume, at);
    const isRepeat = effect.grantsMarks === "repeatLast";
    const repeated: Marks | undefined = isRepeat ? {} : undefined;
    const repeatedWithInput: Marks | undefined = isRepeat ? {} : undefined;
    grantMarks(scheduled, effect.grantsMarks, at, repeated ?? directGrants);
    grantMarks(withInput, effect.grantsMarks, at, repeatedWithInput);
    for (const element of elements) {
      const direct = directGrants[element] ?? 0;
      const count = direct + (repeated?.[element] ?? 0);
      if (!count) continue;
      reservations[element] ??= [];
      for (let index = 0; index < count; index++)
        reservations[element].push({
          at,
          redirected: index >= direct && !repeatedWithInput?.[element],
        });
    }
  }
  if (waitUntil > time) return waitUntil;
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
