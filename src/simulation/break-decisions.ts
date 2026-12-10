import {
  type Combat,
  type CombatState,
  type FinalJointHandoff,
  type JointAttackInput,
  second,
} from "./combat.ts";
import { resolveActions, rotationFor } from "./execution.ts";
import {
  advanceTo,
  type Decision,
  enterProjection,
  isBreakHoldSuppressed,
  project,
  projectAction,
  projectedState,
  projectJoint,
  projectSpecial,
} from "./search.ts";
import type { Action, Actor, Member, PlannedAction } from "./types.ts";

type ActionImpacts = { first: number; finishes: boolean };
type MeasureImpacts = (
  member: Member,
  action: Action,
  beforeBattleTime: number,
  preceding?: readonly Action[],
) => Decision<ActionImpacts | undefined>;

function* withActionImpacts<T>(
  combat: CombatState,
  plan: (measure: MeasureImpacts) => Decision<T>,
  suppressBreakHold = false,
): Decision<T> {
  let actor: Actor | undefined;
  let target: Action | undefined;
  let firstCast = Infinity;
  let firstResolvedHit: number | undefined;
  function* measure(
    member: Member,
    action: Action,
    beforeBattleTime: number,
    preceding: readonly Action[] = [],
  ): Decision<ActionImpacts | undefined> {
    for (const before of preceding)
      if ((yield* projectAction(member, before)) === undefined) return;
    const state = yield* projectedState();
    actor = member.character.actor;
    target = action;
    firstCast = state.timeline.length;
    firstResolvedHit = undefined;
    const cast = yield* projectAction(member, action);
    if (cast === undefined) return;
    const first = firstResolvedHit ?? state.firstPendingHitAt(cast);
    const last = state.lastPendingHitAt(cast) ?? firstResolvedHit;
    if (first === undefined || last === undefined) return;
    return {
      first,
      finishes:
        last <= state.actionDeadline &&
        state.battleTimeAt(last) < beforeBattleTime,
    };
  }
  return yield* project(combat, plan(measure), {
    suppressBreakHold,
    observe: {
      hitAt(hitActor, hitAction, cast, at) {
        if (cast >= firstCast && hitActor === actor && hitAction === target)
          firstResolvedHit ??= at;
      },
    },
  });
}

function* finishesAction(
  combat: CombatState,
  actor: Actor,
  action: Action,
  preceding: readonly Action[],
  battleEnd: number,
): Decision<boolean> {
  const member = combat.memberForActor(actor);
  if (!member) return false;
  return yield* withActionImpacts(combat, function* (measure) {
    return (
      (yield* measure(member, action, battleEnd, preceding))?.finishes ?? false
    );
  });
}

export function* canFinishAction(
  combat: CombatState,
  actor: Actor,
  action: Action,
  preceding: readonly Action[] = [],
  end = Infinity,
): Decision<boolean> {
  return yield* finishesAction(
    combat,
    actor,
    action,
    preceding,
    combat.battleTimeAt(end),
  );
}

export function* readyDuringBreak(
  combat: CombatState,
  actor: Actor,
  action: Action,
  preceding: readonly Action[] = [],
): Decision<boolean> {
  if (!combat.breakTimeRemaining || !combat.ready(actor, action)) return false;
  return yield* finishesAction(
    combat,
    actor,
    action,
    preceding,
    combat.breakBattleEnd,
  );
}

export function* specialFollowUp(
  member: Member,
  rotation: Decision<readonly PlannedAction[]>,
): Decision<PlannedAction | undefined> {
  if (
    member.kibo.resonanceInputAfterSpecial?.[member.character.actor.id] !==
    undefined
  )
    return (yield* rotation)[0];
}

function* useMainSpecial(combat: CombatState): Decision<void> {
  const { main } = combat;
  const next = yield* specialFollowUp(main, rotationFor(combat, main));
  yield* projectSpecial(main, next);
}

export function* canUseMainSpecial(combat: CombatState): Decision<boolean> {
  const { main, breakDamageBattleEnd } = combat;
  const { actor, ultimate } = main.character;
  if (!combat.canStartKiboSpecial(main)) return false;
  if (
    !ultimate ||
    !combat.hasBreakBonus ||
    breakDamageBattleEnd === undefined ||
    combat.battleTime >= breakDamageBattleEnd ||
    !combat.ready(actor, ultimate) ||
    !(yield* finishesAction(combat, actor, ultimate, [], breakDamageBattleEnd))
  )
    return true;

  return yield* withActionImpacts(combat, function* (measure) {
    yield* useMainSpecial(yield* projectedState());
    return (
      (yield* measure(main, ultimate, breakDamageBattleEnd))?.finishes ?? false
    );
  });
}

function readyJoint(
  combat: CombatState,
  joint = combat.availableJointAttack(),
) {
  return (
    joint !== undefined &&
    joint.member === combat.active &&
    joint.readyAt <= combat.time &&
    combat.specialResumeAt <= combat.time
  );
}

export function* shouldHoldForBreak(
  combat: CombatState,
  actor: Actor,
  action: Action,
  maxWait = 4 * second,
): Decision<boolean> {
  if (
    !combat.hasBreakBonus ||
    combat.breakTimeRemaining ||
    combat.stanceDepleted ||
    isBreakHoldSuppressed(combat) ||
    maxWait <= 0
  )
    return false;
  const until = Math.min(combat.time + maxWait, combat.actionDeadline);
  const joint = combat.availableJointAttack();
  if (
    !combat.hasPendingStanceEffects(until) &&
    (!joint ||
      joint.member !== combat.active ||
      Math.max(joint.readyAt, combat.specialResumeAt) > until)
  )
    return false;
  const member = combat.memberForActor(actor);
  if (!member) return false;

  const breakAt = yield* withActionImpacts(
    combat,
    function* (measure) {
      const branch = yield* projectedState();
      while (!branch.isEnemyBroken && !branch.stopped && branch.time <= until) {
        const joint = branch.availableJointAttack();
        if (joint && readyJoint(branch, joint)) {
          yield* projectJoint(joint);
          continue;
        }
        if (branch.time === until) break;
        const next = Math.min(
          until,
          joint && joint.readyAt > branch.time ? joint.readyAt : Infinity,
          branch.specialResumeAt > branch.time
            ? branch.specialResumeAt
            : Infinity,
        );
        yield* advanceTo(
          next,
          (state) => state.isEnemyBroken || readyJoint(state),
        );
      }
      if (!branch.isEnemyBroken) return;
      const { time, breakBattleEnd } = branch;
      if ((yield* measure(member, action, breakBattleEnd))?.finishes)
        return time;
    },
    true,
  );
  if (breakAt === undefined) return false;
  return yield* withActionImpacts(combat, function* (measure) {
    const immediate = yield* measure(member, action, Infinity);
    return immediate !== undefined && immediate.first < breakAt;
  });
}

function* nextMainAction(combat: CombatState) {
  const { main } = combat;
  const { actor } = main.character;
  const inputs =
    combat.mainFollowUpInputs?.inputs ?? (yield* rotationFor(combat, main));
  for (const [index, input] of inputs.entries()) {
    const actions = yield* resolveActions(combat, input);
    const next = actions.findIndex((action) => combat.ready(actor, action));
    if (next >= 0)
      return {
        action: actions[next],
        rotation: [...actions.slice(next), ...inputs.slice(index + 1)],
      };
  }
}

export function* startJointInput(
  combat: Combat,
  joint: JointAttackInput,
): Decision<void> {
  if (!combat.canStartJointAttack(joint)) return;
  const followUps = combat.mainFollowUpInputs;
  const { protectsFollowUp } = combat.main.character;
  if (
    combat.finalJointTiming &&
    joint.member === combat.main &&
    protectsFollowUp &&
    followUps
  ) {
    const next = yield* nextMainAction(combat);
    if (next && protectsFollowUp(followUps.previous, next.action)) {
      combat.startJointAttack(joint, {
        inputs: next.rotation,
        protectedAfter: followUps.previous,
      });
      return;
    }
  }
  combat.startJointAttack(joint);
}

function* finalJointPlan(
  combat: CombatState,
  reachedAt: number,
  immediateAt: number,
  held: FinalJointHandoff | undefined,
): Decision<FinalJointHandoff | undefined> {
  const { main } = combat;
  if (!combat.hasBreakBonus || main.disabledKibo || !main.kibo.jointAttack)
    return;
  const expires = reachedAt + second;
  if (combat.time > expires) return;

  const handoff = yield* withActionImpacts(
    combat,
    function* (measure) {
      const delayed = yield* projectedState();
      if (!(yield* enterProjection(main)) || delayed.time > expires) return;
      const selected = yield* nextMainAction(delayed);
      if (!selected || (held && selected.action !== held.action)) return;

      const { action } = selected;
      const nextPress = () =>
        Math.max(
          delayed.time,
          delayed.inputReadyAt(),
          delayed.specialResumeAt,
          delayed.jointCooldownEnd(main.kibo.actor),
        );
      if (
        nextPress() > delayed.time &&
        !delayed.mainFollowUpInputs &&
        !delayed.specialResumeAt &&
        (yield* canUseMainSpecial(delayed))
      )
        yield* useMainSpecial(delayed);
      const pressAt = nextPress();
      if (pressAt > expires || pressAt >= delayed.actionDeadline) return;
      yield* advanceTo(pressAt);
      const joint = delayed.availableJointAttack();
      if (!joint || joint.member !== main) return;
      yield* projectJoint(joint);
      if (!delayed.isEnemyBroken) return;
      const end = delayed.breakDamageBattleEnd ?? 0;
      if ((yield* measure(main, action, end))?.finishes)
        return { action, pressAt, immediateAt };
    },
    true,
  );
  if (!handoff) return;

  if (immediateAt >= combat.time && handoff.pressAt >= immediateAt) {
    const ordinaryFits = yield* withActionImpacts(
      combat,
      function* (measure) {
        const immediate = yield* projectedState();
        yield* advanceTo(immediateAt);
        const joint = immediate.availableJointAttack();
        if (
          joint &&
          joint.readyAt <= immediate.time &&
          joint.member === immediate.active
        )
          yield* projectJoint(joint);
        if (!(yield* enterProjection(main))) return true;
        if (yield* canUseMainSpecial(immediate))
          yield* useMainSpecial(immediate);
        if (!immediate.isEnemyBroken) return false;
        const end = immediate.breakDamageBattleEnd ?? 0;
        return (yield* measure(main, handoff.action, end))?.finishes ?? false;
      },
      true,
    );
    if (ordinaryFits) return;
  }
  return handoff;
}

export function* nextJointAttack(
  combat: CombatState,
): Decision<JointAttackInput | undefined> {
  const current = combat.availableJointAttack();
  if (!current) return;
  const timing = combat.finalJointTiming;
  if (!timing) return current;
  const immediateAt =
    timing.held?.immediateAt ?? Math.max(combat.time, current.readyAt);
  const handoff = yield* finalJointPlan(
    combat,
    timing.reachedAt,
    immediateAt,
    timing.held,
  );
  if (
    handoff &&
    (handoff.pressAt > combat.time || current.member !== combat.main)
  )
    return { member: combat.main, readyAt: handoff.pressAt, handoff };
  return current;
}
