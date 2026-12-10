import {
  type Combat,
  consumedMarks,
  markLimit,
  type ObservedHit,
  wantedMarks,
} from "./combat.ts";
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

export function resolveActions(
  combat: Combat,
  planned: PlannedAction,
): readonly Action[] {
  const resolved = typeof planned === "function" ? planned(combat) : planned;
  return Array.isArray(resolved) ? resolved : [resolved];
}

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
  rotation: (combat: Combat) => readonly PlannedAction[];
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

export function markRequestForHit(
  hit: Pick<Hit, "consumes" | "minimumMarks">,
  before: Readonly<Required<Marks>>,
): { missing: Marks; consumed: number } | undefined {
  const wanted = wantedMarks(hit, before);
  if (!wanted) return;
  let consumed = 0;
  for (const element of elements)
    consumed +=
      consumedMarks(before[element], wanted[element] ?? 0, hit.minimumMarks) ??
      0;
  return { missing: missingMarks(hit, before, wanted, consumed), consumed };
}

type MarkStock = Readonly<Required<Marks>>;
type MarkRepeat = { order: number; at: number; element?: Element };

export function pendingMarkConflict(
  combat: Combat,
  actor: Actor,
  action: Action,
  requests: readonly MarkRequest[],
): number | undefined {
  const relevant = requests
    .filter(
      ({ at, missing }) =>
        at <= combat.actionDeadline && Object.keys(missing).length,
    )
    .sort((a, b) => a.at - b.at);
  const last = relevant.at(-1);
  if (!last) return;
  const repeats = new Set(combat.pendingMarkRepeats(last.at));
  if (!repeats.size) return;
  const supplier = combat.members.find(
    ({ character, kibo }) => actor === character.actor || actor === kibo.actor,
  );
  if (!supplier) return;

  if (supplier.disabledKibo && actor === supplier.kibo.actor) return;
  const stocks = (
    inputAt: number,
    observeRepeat?: (order: number, at: number, element?: Element) => void,
  ) =>
    combat.markStocksAt(
      relevant,
      combat.ready(actor, action, inputAt)
        ? combat.actionMarkEvents(actor, action, inputAt)
        : [],
      false,
      observeRepeat,
    );
  const withoutGrants = combat.markStocksAt(relevant, [], true);
  const reservedRepeats: MarkRepeat[] = [];
  const reserved = combat.markStocksAt(
    relevant,
    [],
    false,
    (order, at, element) => reservedRepeats.push({ order, at, element }),
  );
  let immediate: readonly MarkStock[] | undefined;
  const changedRepeats: MarkRepeat[] = [];
  let repeatIndex = 0;
  const conflicts = relevant.flatMap(({ at, missing, pendingOrder }, index) => {
    const required: Marks = {};
    for (const element of elements) {
      const shortage = missing[element];
      if (!shortage) continue;
      const count = withoutGrants[index][element] + shortage;
      if (reserved[index][element] >= count) required[element] = count;
    }
    if (
      Object.keys(required).length &&
      !holdsAnyMarks(required, (element) => {
        immediate ??= stocks(combat.time, (_order, _at, obtained) => {
          const repeat = reservedRepeats[repeatIndex++];
          if (repeat.element && repeat.element !== obtained)
            changedRepeats.push(repeat);
        });
        return immediate[index][element];
      }) &&
      changedRepeats.some(
        (repeat) =>
          repeat.element &&
          required[repeat.element] !== undefined &&
          (repeat.at < at ||
            (repeat.at === at &&
              (pendingOrder === undefined || repeat.order < pendingOrder))),
      )
    )
      return [{ index, required }];
    return [];
  });
  if (!conflicts.length) return;
  const deadline = Math.min(
    ...conflicts.map(({ index }) => relevant[index].at),
  );
  for (const at of repeats) {
    if (at >= deadline) break;
    const delayed = stocks(at);
    if (
      conflicts.every(({ index, required }) =>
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
