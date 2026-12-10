import { evaluateActionHits, evaluateAt } from "./action-evaluation.ts";
import { type CombatState, markLimit, type ObservedHit } from "./combat.ts";
import {
  advanceTo,
  type Decision,
  project,
  projectExactAction,
  projectedState,
} from "./search.ts";
import {
  type Action,
  type Actor,
  type Element,
  elements,
  type Hit,
  type MarkRequest,
  type Marks,
  type Member,
  type PlannedAction,
} from "./types.ts";

export type { MarkRequest } from "./types.ts";

export type MarkConsumption = {
  attack?: Action;
  actorId: string;
  count: number;
  byElement: Marks;
  pendingOrder?: number;
};

export type MemberPlan = {
  recipient: Member;
  reenterVia?: Member;
  rotation?: readonly PlannedAction[];
  special?: Action;
};

export type MarkDemand = MemberPlan & {
  missing: Marks;
  consumed: number;
  attack?: Action;
  request?: MarkRequest;
  plannedRotation?: readonly Action[];
};

export function holdsAnyMarks(
  alternatives: Readonly<Marks>,
  count: (element: Element) => number,
): boolean {
  return elements.some(
    (element) => count(element) >= (alternatives[element] ?? Infinity),
  );
}

export function markRequestFromHit(
  event: ObservedHit,
): MarkRequest | undefined {
  const { action, actor, at, before, consumed, hit, index, phase, wanted } =
    event;
  if (!wanted) return;
  const total = Object.values(consumed).reduce((sum, count) => sum + count, 0);
  return {
    at,
    attack: action,
    phase: phase === "afterEnd" ? `afterEnd/${index ?? 0}` : index,
    actorId: actor.id,
    missing: missingMarks(hit, before, wanted, total),
    consumed: total,
    occurrence: 0,
  };
}

function missingMarks(
  hit: Pick<Hit, "consumes">,
  before: Readonly<Required<Marks>>,
  wanted: Marks,
  consumed: number,
): Marks {
  const requested = Object.values(wanted).reduce(
    (sum, count) => sum + count,
    0,
  );
  const missing: Marks = {};
  if (requested === 0 || consumed < requested) {
    for (const element of elements) {
      const demand =
        typeof hit.consumes === "function"
          ? hit.consumes({ ...before, [element]: markLimit })[element]
          : wanted[element];
      if (demand && demand > before[element])
        missing[element] = demand - before[element];
    }
  }
  return missing;
}

type MarkStock = Readonly<Required<Marks>>;
type MarkRepeat = { order: number; at: number; element?: Element };

export function* observeMarkInput(
  combat: CombatState,
  actor: Actor,
  action: Action,
  inputAt = combat.time,
): Decision<{
  hits: readonly ObservedHit[];
  stock: MarkStock;
  at: number;
}> {
  const member = combat.members.find(
    ({ character, kibo }) => actor === character.actor || actor === kibo.actor,
  );
  const hits: ObservedHit[] = [];
  let cast = Infinity;
  function* observeInput() {
    yield* advanceTo(inputAt);
    const state = yield* projectedState();
    cast = state.timeline.length;
    if (member) yield* projectExactAction(member, actor, action);
    const through = state.lastPendingEffectAt(cast, Infinity);
    if (through !== undefined) yield* advanceTo(through);
    return { hits, stock: state.markStock(), at: state.time };
  }
  return yield* project(combat, observeInput(), {
    observe: {
      hit(_state, hit) {
        if (hit.cast === cast) hits.push(hit);
      },
    },
  });
}

export function* markStockAt(combat: CombatState, at: number) {
  return yield* evaluateAt(combat, at, (state) => state.markStock());
}

export function* requestsForActions(
  combat: CombatState,
  member: Member,
  actions: readonly Action[],
  hitCount: number,
): Decision<readonly MarkRequest[]> {
  const requests: MarkRequest[] = [];
  yield* evaluateActionHits(
    combat,
    member,
    actions,
    (_branch, hit) => {
      const request = markRequestFromHit(hit);
      if (!request) return;
      requests.push(request);
      if (requests.length === hitCount) return true;
    },
    { continueAfterDeadline: true },
  );
  return requests;
}

export function* pendingMarkConflict(
  combat: CombatState,
  actor: Actor,
  action: Action,
  requests: readonly MarkRequest[],
): Decision<number | undefined> {
  const relevant = requests
    .filter(
      ({ at, missing }) =>
        at <= combat.actionDeadline && Object.keys(missing).length,
    )
    .sort((a, b) => a.at - b.at);
  const last = relevant.at(-1);
  if (!last) return;
  const repeats = combat.pendingMarkRepeats(last.at);
  if (!repeats.length) return;
  const supplier = combat.members.find(
    ({ character, kibo }) => actor === character.actor || actor === kibo.actor,
  );
  if (!supplier) return;

  if (supplier.disabledKibo && actor === supplier.kibo.actor) return;
  const requestedOrders = new Set(
    relevant.flatMap(({ pendingOrder }) =>
      pendingOrder === undefined ? [] : [pendingOrder],
    ),
  );
  const observeReservations = function* (
    inputAt?: number,
    omitReservedMarkGrants = false,
  ) {
    const before = new Map<number, MarkStock>();
    const repetition: MarkRepeat[] = [];
    function* measureStocks(supplier: Member) {
      const state = yield* projectedState();
      const stocks: MarkStock[] = [];
      for (const { at, pendingOrder } of relevant) {
        if (inputAt !== undefined && inputAt <= at) {
          yield* advanceTo(inputAt);
          yield* projectExactAction(supplier, actor, action);
          inputAt = undefined;
        }
        yield* advanceTo(at);
        stocks.push(
          (pendingOrder === undefined ? undefined : before.get(pendingOrder)) ??
            state.markStock(),
        );
      }
      return { stocks, repetition };
    }
    return yield* project(combat, measureStocks(supplier), {
      omitReservedMarkGrants,
      observe: {
        event: requestedOrders.size
          ? (state, { order }) => {
              if (requestedOrders.has(order))
                before.set(order, state.markStock());
            }
          : undefined,
        repeatMark(_state, { at, order, element }) {
          if (
            order !== undefined &&
            repeats.some((repeat) => repeat.order === order && repeat.at === at)
          )
            repetition.push({ at, order, element });
        },
      },
    });
  };
  const reserved = yield* observeReservations();
  const precedesRequest = (
    repeat: MarkRepeat,
    { at, pendingOrder }: Pick<MarkRequest, "at" | "pendingOrder">,
  ) =>
    repeat.at < at ||
    (repeat.at === at &&
      (pendingOrder === undefined || repeat.order < pendingOrder));
  const relevantRepeats = reserved.repetition.filter((repeat) => {
    const { element } = repeat;
    return (
      element !== undefined &&
      relevant.some(
        (request) =>
          request.missing[element] && precedesRequest(repeat, request),
      )
    );
  });
  if (!relevantRepeats.length) return;
  const withoutGrants = (yield* observeReservations(undefined, true)).stocks;
  const conflicts = relevant.flatMap(({ at, missing, pendingOrder }, index) => {
    const required: Marks = {};
    for (const element of elements) {
      const shortage = missing[element];
      if (!shortage) continue;
      const count = withoutGrants[index][element] + shortage;
      if (reserved.stocks[index][element] >= count) required[element] = count;
    }
    return Object.keys(required).length
      ? [{ index, required, at, pendingOrder }]
      : [];
  });
  if (!conflicts.length) return;
  const immediate = yield* observeReservations(combat.time);
  const changedRepeats = relevantRepeats.filter(
    ({ at, order, element }) =>
      !immediate.repetition.some(
        (repeat) =>
          repeat.at === at &&
          repeat.order === order &&
          repeat.element === element,
      ),
  );
  const endangered = conflicts.filter(
    ({ index, required, at, pendingOrder }) =>
      !holdsAnyMarks(required, (element) => immediate.stocks[index][element]) &&
      changedRepeats.some(
        (repeat) =>
          repeat.element &&
          required[repeat.element] !== undefined &&
          precedesRequest(repeat, { at, pendingOrder }),
      ),
  );
  if (!endangered.length) return;
  const deadline = Math.min(...endangered.map(({ at }) => at));
  for (const at of new Set(repeats.map(({ at }) => at))) {
    if (at >= deadline) break;
    const delayed = (yield* observeReservations(at)).stocks;
    if (
      endangered.every(({ index, required }) =>
        holdsAnyMarks(required, (element) => delayed[index][element]),
      )
    )
      return at;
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
