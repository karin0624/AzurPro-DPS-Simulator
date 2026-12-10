import type { Combat, CombatState } from "./combat.ts";
import { type Decision, resolveDecision } from "./search.ts";
import type { Action, Marks, Member, PlannedAction } from "./types.ts";

export function* rotationFor(
  combat: CombatState,
  member: Member,
  missingMarks?: Readonly<Marks>,
): Decision<readonly PlannedAction[]> {
  return yield* resolveDecision(
    member.character.rotation(combat, member, missingMarks),
  );
}

export function* supportRotationsFor(combat: CombatState, member: Member) {
  return yield* resolveDecision(
    member.character.supportRotations?.(combat, member) ?? [],
  );
}

export function* resolveActions(
  combat: CombatState,
  planned: PlannedAction,
): Decision<readonly Action[]> {
  const resolved = yield* resolveDecision(
    typeof planned === "function" ? planned(combat) : planned,
  );
  return Array.isArray(resolved) ? resolved : [resolved];
}

export function waitForMemberInput(combat: Combat, member: Member): boolean {
  if (combat.active !== member) {
    combat.advanceUntil(
      Math.max(combat.specialResumeAt, combat.inputReadyAt()),
    );
    if (combat.time >= combat.actionDeadline) return false;
  }
  return !combat.stopped;
}

export function enterMember(combat: Combat, member: Member): boolean {
  if (!waitForMemberInput(combat, member)) return false;
  if (combat.active !== member)
    combat.switchTo(member, { waitForEffects: false });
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

export function actionInputAt(combat: CombatState, action: Action): number {
  return Math.max(
    combat.time,
    combat.specialResumeAt,
    combat.inputReadyAt({ category: "星響スキル" }),
    combat.inputReadyAt(action),
  );
}

export function* performExplicitRotation(
  combat: Combat,
  member: Member,
  rotation: readonly PlannedAction[],
  special: Action | undefined,
  skip?: ReadonlySet<string>,
): Decision<void> {
  if (special && !combat.stopped && combat.canStartKiboSpecial(member))
    combat.startKiboSpecial(member, rotation[0]);
  for (const planned of rotation) {
    combat.advanceUntil(
      Math.max(
        combat.specialResumeAt,
        combat.inputReadyAt({ category: "星響スキル" }),
      ),
    );
    if (combat.stopped || combat.time >= combat.actionDeadline) return;
    const actions = yield* resolveActions(combat, planned);
    for (const [index, action] of actions.entries())
      if (!skip?.has(action.id))
        inputAction(combat, member, action, actions.slice(index + 1));
  }
}
