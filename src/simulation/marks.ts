import { evaluateActionHits } from "./action-evaluation.ts";
import { type Combat, markLimit, type ObservedHit } from "./combat.ts";
import { type Decision, explore } from "./search.ts";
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

function startMarkInput(
  combat: Combat,
  member: Member,
  actor: Actor,
  action: Action,
): boolean {
  if (combat.time >= combat.actionDeadline) return false;
  if (actor === member.character.actor) {
    if (
      combat.active !== member ||
      combat.specialResumeAt > combat.time ||
      !combat.inputReady({ category: "星響スキル" }) ||
      combat.inputRejection(actor, action)
    )
      return false;
    combat.startAction(member, action);
    return true;
  }
  if (
    actor !== member.kibo.actor ||
    action !== member.kibo.special ||
    !combat.canStartKiboSpecial(member) ||
    combat.actionRejection(actor, action)
  )
    return false;
  combat.startKiboSpecial(member);
  return true;
}

export function* observeMarkInput(
  combat: Combat,
  actor: Actor,
  action: Action,
  inputAt = combat.time,
): Decision<{
  hits: readonly ObservedHit[];
  stock: MarkStock;
  at: number;
  started: boolean;
}> {
  const member = combat.members.find(
    ({ character, kibo }) => actor === character.actor || actor === kibo.actor,
  );
  const hits: ObservedHit[] = [];
  let cast = Infinity;
  return yield* explore(
    combat,
    (branch) => {
      branch.advanceUntil(inputAt);
      cast = branch.timeline.length;
      const started = member
        ? startMarkInput(branch, member, actor, action)
        : false;
      const at = Math.min(
        branch.lastPendingEffectAt(cast, Infinity) ?? branch.time,
        branch.actionDeadline,
      );
      branch.advanceUntil(at);
      return { hits, stock: branch.markStock(), at: branch.time, started };
    },
    {
      observe: {
        hit(_branch, hit) {
          if (hit.cast === cast) hits.push(hit);
        },
      },
    },
  );
}

export function* markStockAt(combat: Combat, at: number): Decision<MarkStock> {
  return yield* explore(combat, (branch) => {
    branch.advanceUntil(at);
    return branch.markStock();
  });
}

export function* requestsForActions(
  combat: Combat,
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
  combat: Combat,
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
    return yield* explore(
      combat,
      (branch) => {
        let pendingInput = inputAt;
        const stocks = relevant.map(({ at, pendingOrder }) => {
          if (pendingInput !== undefined && pendingInput <= at) {
            branch.advanceUntil(pendingInput);
            startMarkInput(branch, supplier, actor, action);
            pendingInput = undefined;
          }
          branch.advanceUntil(at);
          return (
            (pendingOrder === undefined
              ? undefined
              : before.get(pendingOrder)) ?? branch.markStock()
          );
        });
        return { stocks, repetition };
      },
      {
        omitReservedMarkGrants,
        observe: {
          event: requestedOrders.size
            ? (state, { order }) => {
                if (requestedOrders.has(order) && !before.has(order))
                  before.set(order, state.markStock());
              }
            : undefined,
          repeatMark(_state, { at, order, element }) {
            if (
              order !== undefined &&
              repeats.some(
                (repeat) => repeat.order === order && repeat.at === at,
              )
            )
              repetition.push({ at, order, element });
          },
        },
      },
    );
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
