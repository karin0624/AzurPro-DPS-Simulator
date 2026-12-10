import type { Combat, ObservedHit } from "./combat.ts";
import { inputAction } from "./execution.ts";
import { type Decision, explore } from "./search.ts";
import type { Action, Member } from "./types.ts";

export function* evaluateActionHits<T>(
  combat: Combat,
  member: Member,
  actions: readonly Action[],
  measure: (combat: Readonly<Combat>, hit: ObservedHit) => T | undefined,
  {
    sample = "first",
    continueAfterDeadline,
  }: { sample?: "first" | "last"; continueAfterDeadline?: boolean } = {},
): Decision<T | undefined> {
  const firstCast = combat.timeline.length;
  let result: T | undefined;
  const finished = () => sample === "first" && result !== undefined;

  return yield* explore(
    combat,
    (branch) => {
      let through = branch.time;
      for (const action of actions) {
        const cast = inputAction(branch, member, action);
        if (cast === undefined || finished()) break;
        through = Math.max(
          through,
          branch.lastPendingHitAt(cast) ?? branch.time,
        );
      }
      if (!finished() && through > branch.time) branch.advanceUntil(through);
      return result;
    },
    {
      continueAfterDeadline,
      stopWhen: finished,
      observe: {
        hit(state, event) {
          if (
            !finished() &&
            event.cast >= firstCast &&
            event.actor === member.character.actor &&
            event.phase === "action" &&
            event.action &&
            actions.includes(event.action)
          ) {
            const value = measure(state, event);
            if (value !== undefined) result = value;
          }
        },
      },
    },
  );
}
