import {
  type Combat,
  type FinalJointHandoff,
  type JointAttackInput,
  second,
} from "./combat.ts";
import {
  enterMember,
  inputAction,
  resolveActions,
  rotationFor,
} from "./execution.ts";
import {
  type Decision,
  explore,
  isBreakHoldSuppressed,
  type Operation,
} from "./search.ts";
import type { Action, Actor, Member } from "./types.ts";

type ActionImpacts = { first: number; last: number; lastBattleAt: number };
type MeasureImpacts = (
  member: Member,
  action: Action,
  preceding?: readonly Action[],
) => ActionImpacts | undefined;

function* withActionImpacts<T>(
  combat: Combat,
  execute: (branch: Combat, measure: MeasureImpacts) => Operation<T>,
  suppressBreakHold = false,
): Decision<T> {
  let actor: Actor | undefined;
  let action: Action | undefined;
  let firstCast = Infinity;
  let firstResolvedHit: number | undefined;
  return yield* explore(
    combat,
    (branch) =>
      execute(branch, (member, candidate, preceding = []) => {
        for (const before of preceding)
          if (inputAction(branch, member, before) === undefined) return;
        actor = member.character.actor;
        action = candidate;
        firstCast = branch.timeline.length;
        firstResolvedHit = undefined;
        const cast = inputAction(branch, member, candidate);
        if (cast === undefined) return;
        const first = firstResolvedHit ?? branch.firstPendingHitAt(cast);
        const last = branch.lastPendingHitAt(cast) ?? firstResolvedHit;
        if (first === undefined || last === undefined) return;
        return { first, last, lastBattleAt: branch.battleTimeAt(last) };
      }),
    {
      suppressBreakHold,
      observe: {
        hitAt(hitActor, hitAction, cast, at) {
          if (cast >= firstCast && hitActor === actor && hitAction === action)
            firstResolvedHit ??= at;
        },
      },
    },
  );
}

function fitsBefore(
  combat: Combat,
  impacts: ActionImpacts | undefined,
  battleEnd: number,
): boolean {
  return Boolean(
    impacts &&
      impacts.last <= combat.actionDeadline &&
      impacts.lastBattleAt < battleEnd,
  );
}

function* finishesAction(
  combat: Combat,
  actor: Actor,
  action: Action,
  preceding: readonly Action[],
  battleEnd: number,
): Decision<boolean> {
  const member = combat.memberForActor(actor);
  if (!member) return false;
  return yield* withActionImpacts(combat, (branch, measure) =>
    fitsBefore(branch, measure(member, action, preceding), battleEnd),
  );
}

export function* canFinishAction(
  combat: Combat,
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
  combat: Combat,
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

function* useMainSpecial(combat: Combat): Decision<void> {
  const { main } = combat;
  const next =
    main.kibo.resonanceInputAfterSpecial?.[main.character.actor.id] !==
    undefined
      ? (yield* rotationFor(combat, main))[0]
      : undefined;
  combat.startKiboSpecial(main, next);
}

export function* canUseMainSpecial(combat: Combat): Decision<boolean> {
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

  return yield* withActionImpacts(combat, function* (branch, measure) {
    yield* useMainSpecial(branch);
    return fitsBefore(branch, measure(main, ultimate), breakDamageBattleEnd);
  });
}

function readyJoint(
  combat: Readonly<Combat>,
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
  combat: Combat,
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
    function* (branch, measure) {
      while (!branch.isEnemyBroken && !branch.stopped && branch.time <= until) {
        const joint = branch.availableJointAttack();
        if (joint && readyJoint(branch, joint)) {
          yield* startJointInput(branch, joint);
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
        branch.advanceUntil(
          next,
          (state) => state.isEnemyBroken || readyJoint(state),
        );
      }
      if (!branch.isEnemyBroken) return;
      const { time, breakBattleEnd } = branch;
      if (fitsBefore(branch, measure(member, action), breakBattleEnd))
        return time;
    },
    true,
  );
  if (breakAt === undefined) return false;
  return yield* withActionImpacts(combat, (_branch, measure) => {
    const immediate = measure(member, action);
    return immediate !== undefined && immediate.first < breakAt;
  });
}

function* nextMainAction(combat: Combat) {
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
  combat: Combat,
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
    function* (delayed, measure) {
      if (!enterMember(delayed, main) || delayed.time > expires) return;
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
      delayed.advanceUntil(pressAt);
      const joint = delayed.availableJointAttack();
      if (!joint || joint.member !== main) return;
      yield* startJointInput(delayed, joint);
      if (!delayed.isEnemyBroken) return;
      const end = delayed.breakDamageBattleEnd ?? 0;
      if (fitsBefore(delayed, measure(main, action), end))
        return { action, pressAt, immediateAt };
    },
    true,
  );
  if (!handoff) return;

  if (immediateAt >= combat.time && handoff.pressAt >= immediateAt) {
    const ordinaryFits = yield* withActionImpacts(
      combat,
      function* (immediate, measure) {
        immediate.advanceUntil(immediateAt);
        const joint = immediate.availableJointAttack();
        if (
          joint &&
          joint.readyAt <= immediate.time &&
          joint.member === immediate.active
        )
          yield* startJointInput(immediate, joint);
        if (!enterMember(immediate, main)) return true;
        if (yield* canUseMainSpecial(immediate))
          yield* useMainSpecial(immediate);
        if (!immediate.isEnemyBroken) return false;
        const end = immediate.breakDamageBattleEnd ?? 0;
        return fitsBefore(immediate, measure(main, handoff.action), end);
      },
      true,
    );
    if (ordinaryFits) return;
  }
  return handoff;
}

export function* nextJointAttack(
  combat: Combat,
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
