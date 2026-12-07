import { Combat, second } from "./combat.ts";
import { actionHits } from "./hits.ts";
import {
  type MarkDemand,
  onlyGrantsMarks,
  plannedActions,
  projectMarks,
  resolveActions,
  suppliesMissingMarks,
} from "./marks.ts";
import {
  type Action,
  type Actor,
  elements,
  type Member,
  type PlannedAction,
  type Result,
  type Scenario,
} from "./types.ts";

type Visit = {
  member: Member;
  priority: number;
  special?: Action;
  rotation?: readonly PlannedAction[];
  visitsForMarks: boolean;
  wantsSkill: boolean;
};

const maxFollowUpWait = 0.8 * second;
const finalJointHoldMs = second;
const breakStrategies = [
  "prepareMainForBreak",
  "interruptSupportRotation",
] as const;
type BreakStrategy = "standard" | (typeof breakStrategies)[number];

function mainMarkDemand(
  combat: Combat,
  reenter = false,
): MarkDemand | undefined {
  const main = combat.main;
  const { actor, onEntry, rotation, rotationForMarkDemand } = main.character;
  const entering =
    !!onEntry &&
    (reenter || combat.active !== main) &&
    combat.ready(actor, onEntry);
  const planned =
    rotationForMarkDemand?.(combat, main, entering) ?? rotation(combat, main);
  const actions = plannedActions(combat, actor, planned);
  actions.unshift([main.kibo.actor, main.kibo.special, 0]);
  if (entering) actions.unshift([actor, onEntry, 0]);
  if (combat.active && combat.active !== main) {
    const { actor, onExit } = combat.active.character;
    if (onExit) actions.unshift([actor, onExit, 0]);
  }
  const { missing } = projectMarks(combat, actions);
  if (Object.keys(missing).length) return { actions, missing };
}

function supportVisit(
  combat: Combat,
  member: Member,
  demand: MarkDemand | undefined,
): Visit | undefined {
  const { character, kibo } = member;
  const { actor } = character;
  const wantsFieldTime = character.wantsFieldTime?.(combat, member);
  const rotation =
    wantsFieldTime || demand
      ? character.rotation(combat, member, demand?.missing)
      : [];
  const requestsFieldTime = wantsFieldTime && rotation.length > 0;
  const kiboPlan = kibo.planSupport?.(combat, member);
  const kiboRequestsFieldTime = kiboPlan?.special === "requestFieldTime";
  const availableSpecial =
    kiboPlan?.special && combat.ready(kibo.actor, kibo.special)
      ? kibo.special
      : undefined;
  let visitsForMarks = false;
  if (!requestsFieldTime && demand) {
    const actions = plannedActions(combat, actor, rotation);
    if (availableSpecial) actions.unshift([kibo.actor, availableSpecial, 0]);
    if (combat.active !== member) {
      if (character.onEntry) actions.unshift([actor, character.onEntry, 0]);
      if (character.onExit) actions.push([actor, character.onExit]);
    }
    visitsForMarks =
      actions.length > 0 && suppliesMissingMarks(combat, actions, demand);
  }
  const hasRotation = requestsFieldTime || visitsForMarks;
  const special =
    hasRotation || combat.active === member || kiboRequestsFieldTime
      ? availableSpecial
      : undefined;
  const wantsSkill =
    !!kiboPlan?.triggerSkill && combat.canTriggerKiboSkill(member);
  const plannedRotation =
    hasRotation && rotation.length
      ? rotation
      : visitsForMarks && !special
        ? [character.normalAttack]
        : undefined;

  if (!special && !wantsSkill && !hasRotation) return;
  return {
    member,
    priority:
      wantsSkill || requestsFieldTime || (special && kiboRequestsFieldTime)
        ? 0
        : 1,
    special,
    rotation: plannedRotation,
    visitsForMarks,
    wantsSkill,
  };
}

function prioritizeMainDuringBreak(combat: Combat): boolean {
  const { actor, ultimate } = combat.main.character;
  return (
    combat.returnToMainForBreak ||
    Boolean(ultimate && combat.readyDuringBreak(actor, ultimate))
  );
}

function nextSupport(
  combat: Combat,
  allowMarkSupply = true,
): Visit | undefined {
  const main = combat.main;
  const { character } = main;
  if (
    prioritizeMainDuringBreak(combat) ||
    (combat.active === combat.main && character.blocksSwitch?.(combat))
  )
    return;
  const reenter = Boolean(
    allowMarkSupply &&
      combat.active === main &&
      character.onEntry &&
      combat.ready(character.actor, character.onEntry) &&
      character.wantsReentry?.(combat, main),
  );
  const demand = allowMarkSupply ? mainMarkDemand(combat, reenter) : undefined;
  const supports = combat.members.filter((member) => member !== main);
  const visit = supports
    .map((member) => supportVisit(combat, member, demand))
    .filter((visit) => visit !== undefined)
    .sort((a, b) => a.priority - b.priority)[0];
  const [member] = supports;
  if (visit || !reenter || demand || !member) return visit;
  return {
    member,
    priority: 2,
    rotation: [member.character.kiboTrigger ?? member.character.normalAttack],
    visitsForMarks: false,
    wantsSkill: false,
  };
}

function useSupportAction(
  combat: Combat,
  member: Member,
  action: Action,
  visitsForMarks: boolean,
): boolean {
  const { actor } = member.character;
  if (!onlyGrantsMarks(actor, action)) return true;
  const actions = [[actor, action]] as const;
  if (visitsForMarks) {
    const demand = mainMarkDemand(combat);
    return !!demand && suppliesMissingMarks(combat, actions, demand);
  }
  const { stock } = projectMarks(combat, actions);
  return elements.some(
    (element) => stock[element] > combat.countMarks(element),
  );
}

function preparesMainForBreak(
  combat: Combat,
  actor: Actor,
  action: Action,
): boolean {
  const hits = [
    ...actionHits(combat, actor, action),
    ...(action.hitsAfterEnd ?? []),
  ];
  const buffs = [action.partyBuffOnEnd, ...hits.map((hit) => hit.partyBuff)];
  const mainElements = combat.main.character.elements;
  if (
    buffs.some(
      (buff) =>
        buff &&
        (!buff.elements ||
          buff.elements.some((element) => mainElements.includes(element))),
    )
  )
    return true;
  const demand = mainMarkDemand(combat);
  return !!demand && suppliesMissingMarks(combat, [[actor, action]], demand);
}

function performRotation(
  combat: Combat,
  member: Member,
  rotation: () => readonly PlannedAction[],
  {
    visitsForMarks = false,
    prioritizeRotation = false,
    prepareMainForBreak = false,
    holdFinalJointForMain = false,
  } = {},
): void {
  const { actor } = member.character;
  let remaining: readonly PlannedAction[] | undefined;
  let followUpDeadline: number | undefined;
  while (combat.time < combat.actionDeadline && remaining?.length !== 0) {
    if (holdFinalJointForMain && combat.hasMissedFinalJoint) return;
    if (!combat.inputReady({ category: "星響スキル" })) {
      combat.wait();
      continue;
    }
    if (
      member !== combat.main &&
      holdFinalJointForMain &&
      combat.canHoldFinalJoint &&
      combat.inputReady()
    )
      return;
    if (
      member === combat.main &&
      holdFinalJointForMain &&
      combat.tryFinalJointAttack()
    ) {
      remaining = undefined;
      followUpDeadline = undefined;
    }
    const [planned, ...rest] = remaining ?? rotation();
    if (!planned) return;
    const [action, ...followUps] = resolveActions(combat, planned);
    if (
      member !== combat.main &&
      prioritizeMainDuringBreak(combat) &&
      !(
        prepareMainForBreak &&
        action &&
        preparesMainForBreak(combat, actor, action)
      )
    )
      return;
    if (
      member === combat.main &&
      !(prioritizeRotation && combat.breakTimeRemaining) &&
      followUpDeadline === undefined &&
      !(action?.holdForBreak && combat.readyDuringBreak(actor, action)) &&
      nextSupport(combat, remaining === undefined)
    )
      return;
    if (
      action &&
      combat.ready(actor, action) &&
      (member === combat.main ||
        useSupportAction(combat, member, action, visitsForMarks))
    ) {
      if (!combat.inputReady(action)) {
        combat.wait();
        continue;
      }
      if (member === combat.main && action.holdForBreak) {
        const deadline = followUpDeadline ?? combat.time + maxFollowUpWait;
        if (combat.shouldHoldForBreak(actor, action, deadline - combat.time)) {
          followUpDeadline = deadline;
          combat.wait(deadline);
          continue;
        }
      }
      combat.startAction(member, action);
    }
    followUpDeadline = undefined;
    remaining = [...followUps, ...rest];
  }
}

function simulateRotation(
  scenario: Scenario,
  strategy: BreakStrategy,
  holdFinalJointForMain = false,
): Combat {
  const combat = new Combat(scenario, {
    alignWithBreak: strategy !== "standard",
    finalJointHoldMs: holdFinalJointForMain ? finalJointHoldMs : undefined,
  });
  while (combat.time < combat.actionDeadline) {
    if (holdFinalJointForMain && combat.hasMissedFinalJoint) break;
    if (!combat.inputReady()) {
      combat.wait();
      continue;
    }
    const before = combat.time;
    const beforeActions = combat.timeline.length;
    const support =
      holdFinalJointForMain && combat.canHoldFinalJoint
        ? undefined
        : nextSupport(combat);

    if (support) {
      const { member, special } = support;
      combat.switchTo(member, { waitForEffects: false });
      if (special)
        combat.perform(
          member,
          member.kibo.actor,
          special,
          support.rotation?.[0],
        );
      const visit =
        special && !support.rotation
          ? supportVisit(combat, member, mainMarkDemand(combat))
          : support;
      const rotation =
        visit?.rotation ??
        (visit?.wantsSkill
          ? [member.character.kiboTrigger ?? member.character.normalAttack]
          : []);
      performRotation(combat, member, () => rotation, {
        visitsForMarks: visit?.visitsForMarks,
        prepareMainForBreak: strategy === "prepareMainForBreak",
        holdFinalJointForMain,
      });
    } else {
      const main = combat.main;
      const prioritizeRotation =
        combat.active !== main && prioritizeMainDuringBreak(combat);
      combat.switchTo(main, { waitForEffects: false });
      if (holdFinalJointForMain) combat.tryFinalJointAttack();
      const { actor, ultimate } = main.character;
      const needsImmediateUltimate =
        ultimate &&
        combat.readyDuringBreak(actor, ultimate) &&
        !combat.readyDuringBreak(actor, ultimate, second);
      if (
        !needsImmediateUltimate &&
        combat.ready(main.kibo.actor, main.kibo.special)
      ) {
        const nextInput =
          main.kibo.resonanceInputAfterSpecial?.[actor.id] !== undefined
            ? main.character.rotation(combat, main)[0]
            : undefined;
        combat.perform(main, main.kibo.actor, main.kibo.special, nextInput);
      }
      performRotation(
        combat,
        main,
        () => main.character.rotation(combat, main),
        { prioritizeRotation, holdFinalJointForMain },
      );
    }
    if (combat.time === before && combat.timeline.length === beforeActions)
      combat.wait();
  }
  return combat;
}

export function simulate(scenario: Scenario, strategy?: BreakStrategy): Result {
  if (strategy) return simulateRotation(scenario, strategy).result();

  let best = simulateRotation(scenario, "standard").result();
  if ((scenario.enemy.stance?.damageMultiplier ?? 1) <= 1) return best;

  for (const candidate of breakStrategies) {
    const result = simulateRotation(scenario, candidate).result();
    if (result.totalDamage > best.totalDamage) best = result;
  }
  if (
    scenario.enemy.stance?.jointAttackPoints?.length &&
    scenario.members.find((member) => member.isMain)?.kibo.jointAttack
  ) {
    const combat = simulateRotation(scenario, "interruptSupportRotation", true);
    if (!combat.hasMissedFinalJoint && !combat.canHoldFinalJoint) {
      const result = combat.result();
      if (result.totalDamage > best.totalDamage) best = result;
    }
  }
  return best;
}
