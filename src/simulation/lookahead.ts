import type { Combat, ObservedHit } from "./combat.ts";
import type { Action, Member } from "./types.ts";

export function enterLookaheadMember(branch: Combat, member: Member): boolean {
  if (branch.active !== member) {
    branch.advanceUntil(
      Math.max(branch.specialResumeAt, branch.inputReadyAt()),
    );
    if (branch.stopped || branch.time >= branch.actionDeadline) return false;
    branch.switchTo(member, { waitForEffects: false });
  }
  return !branch.stopped;
}

export function startLookaheadAction(
  branch: Combat,
  member: Member,
  action: Action,
): number | undefined {
  if (!enterLookaheadMember(branch, member)) return;
  branch.advanceUntil(
    Math.max(
      branch.specialResumeAt,
      branch.inputReadyAt({ category: "星響スキル" }),
      branch.inputReadyAt(action),
    ),
  );
  if (
    branch.stopped ||
    branch.time >= branch.actionDeadline ||
    branch.inputRejection(member.character.actor, action)
  )
    return;
  const cast = branch.timeline.length;
  branch.startAction(member, action);
  return cast;
}

export function observeActionHits(
  combat: Combat,
  member: Member,
  actions: readonly Action[],
  observe: (branch: Combat, hit: ObservedHit) => boolean | undefined,
): void {
  const firstCast = combat.timeline.length;
  let finished = false;
  const branch = combat.fork({
    observe: {
      hit(state, event) {
        if (
          !finished &&
          event.cast >= firstCast &&
          event.actor === member.character.actor &&
          event.phase === "action" &&
          event.action &&
          actions.includes(event.action)
        )
          finished = observe(state, event) === true;
      },
    },
  });
  branch.runUntil(
    () => finished,
    () => {
      let lastHit = branch.time;
      for (const action of actions) {
        const cast = startLookaheadAction(branch, member, action);
        if (cast === undefined || finished) break;
        lastHit = Math.max(
          lastHit,
          branch.lastPendingHitAt(cast) ?? branch.time,
        );
      }
      if (!finished && lastHit > branch.time) branch.advanceUntil(lastHit);
    },
  );
}
