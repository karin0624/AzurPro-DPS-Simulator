import type { Combat } from "./combat.ts";
import { type Decision, resolveDecision } from "./search.ts";
import type { Action, Marks, Member, PlannedAction } from "./types.ts";

export function* rotationFor(
  combat: Combat,
  member: Member,
  missingMarks?: Readonly<Marks>,
): Decision<readonly PlannedAction[]> {
  return yield* resolveDecision(
    member.character.rotation(combat, member, missingMarks),
  );
}

export function* supportRotationsFor(combat: Combat, member: Member) {
  return yield* resolveDecision(
    member.character.supportRotations?.(combat, member) ?? [],
  );
}

export function* resolveActions(
  combat: Combat,
  planned: PlannedAction,
): Decision<readonly Action[]> {
  const resolved = yield* resolveDecision(
    typeof planned === "function" ? planned(combat) : planned,
  );
  return Array.isArray(resolved) ? resolved : [resolved];
}

export function enterMember(combat: Combat, member: Member): boolean {
  if (combat.active !== member) {
    combat.advanceUntil(
      Math.max(combat.specialResumeAt, combat.inputReadyAt()),
    );
    if (combat.stopped || combat.time >= combat.actionDeadline) return false;
    combat.switchTo(member, { waitForEffects: false });
  }
  return !combat.stopped;
}

export function inputAction(
  combat: Combat,
  member: Member,
  action: Action,
  following?: readonly PlannedAction[],
): number | undefined {
  if (!enterMember(combat, member)) return;
  combat.advanceUntil(actionInputAt(combat, action));
  if (
    combat.stopped ||
    combat.time >= combat.actionDeadline ||
    combat.inputRejection(member.character.actor, action)
  )
    return;
  const cast = combat.timeline.length;
  combat.startAction(member, action, following);
  return cast;
}

export function actionInputAt(combat: Combat, action: Action): number {
  return Math.max(
    combat.time,
    combat.specialResumeAt,
    combat.inputReadyAt({ category: "星響スキル" }),
    combat.inputReadyAt(action),
  );
}
