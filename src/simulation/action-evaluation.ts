import type { CombatState, ObservedHit, ReadonlyData } from "./combat.ts";
import {
  advanceTo,
  type Decision,
  enterProjection,
  project,
  projectAction,
  projectedState,
} from "./search.ts";
import type { Action, Member } from "./types.ts";

export function* evaluateAt<T>(
  combat: CombatState,
  at: number,
  measure: (state: CombatState) => T,
): Decision<T> {
  function* sample() {
    yield* advanceTo(at);
    return measure(yield* projectedState());
  }
  return yield* project(combat, sample());
}

type Measure<T> = (state: CombatState) => T;

export function* evaluateAfterInputs<T, U>(
  combat: CombatState,
  member: Member,
  actions: readonly Action[],
  afterInputs: Measure<T>,
  afterReturn: {
    member: Member;
    satisfied: (state: CombatState, firstCast: number) => boolean;
  },
  nextInput: { actions: readonly Action[]; measure: Measure<U> },
) {
  function* sample() {
    if (!(yield* enterProjection(member))) return;
    const state = yield* projectedState();
    const firstCast = state.timeline.length;
    let lastHit = state.time;
    for (const action of actions) {
      const cast = yield* projectAction(member, action);
      if (cast !== undefined)
        lastHit = Math.max(lastHit, state.lastPendingHitAt(cast) ?? state.time);
    }
    const immediate = afterInputs(state);
    function* returnToMember() {
      yield* enterProjection(afterReturn.member);
      yield* advanceTo(lastHit);
      return afterReturn.satisfied(yield* projectedState(), firstCast);
    }
    const satisfied =
      afterReturn.satisfied(state, firstCast) ||
      (yield* project(state, returnToMember()));
    yield* advanceTo(
      Math.max(
        ...nextInput.actions.map((action) => state.inputReadyAt(action)),
      ),
    );
    return { immediate, satisfied, next: nextInput.measure(state) };
  }
  return yield* project(combat, sample());
}

export function* evaluateActionHits<T>(
  combat: CombatState,
  member: Member,
  actions: readonly Action[],
  measure: (
    combat: CombatState,
    hit: ReadonlyData<ObservedHit>,
  ) => T | undefined,
  {
    sample = "first",
    continueAfterDeadline,
  }: { sample?: "first" | "last"; continueAfterDeadline?: boolean } = {},
): Decision<T | undefined> {
  const firstCast = combat.timeline.length;
  let result: T | undefined;
  const finished = () => sample === "first" && result !== undefined;

  function* observeHits() {
    const state = yield* projectedState();
    let through = state.time;
    for (const action of actions) {
      const cast = yield* projectAction(member, action);
      if (cast === undefined || finished()) break;
      through = Math.max(through, state.lastPendingHitAt(cast) ?? state.time);
    }
    if (!finished() && through > state.time) yield* advanceTo(through);
    return result;
  }

  return yield* project(combat, observeHits(), {
    continueAfterDeadline,
    stopWhen: finished,
    observe: {
      observesHit: (actor) => actor === member.character.actor,
      hit(state, event) {
        if (
          !finished() &&
          event.cast >= firstCast &&
          event.phase === "action" &&
          event.action &&
          actions.includes(event.action)
        ) {
          const value = measure(state, event);
          if (value !== undefined) result = value;
        }
      },
    },
  });
}
