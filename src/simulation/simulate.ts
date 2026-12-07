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
import { characterRoles } from "./roles.ts";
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
  suppliesMarks: boolean;
  markRecipient?: Member;
  wantsSkill: boolean;
};

const maxFollowUpWait = 0.8 * second;
const finalJointHoldMs = second;
const breakStrategies = [
  "prepareMainForBreak",
  "interruptSupportRotation",
] as const;
type BreakStrategy = "standard" | (typeof breakStrategies)[number];

function markDemand(
  combat: Combat,
  recipient: Member,
  reenter = false,
): MarkDemand | undefined {
  const { actor, onEntry, rotation, rotationForMarkDemand } =
    recipient.character;
  const visit =
    recipient === combat.main ? undefined : supportVisit(combat, recipient);
  if (recipient !== combat.main && !visit?.rotation) return;
  const entering =
    !!onEntry &&
    (reenter || combat.active !== recipient) &&
    combat.ready(actor, onEntry);
  const planned =
    visit?.rotation ??
    rotationForMarkDemand?.(combat, recipient, entering) ??
    rotation(combat, recipient);
  const actions = plannedActions(combat, actor, planned);
  const special = visit ? visit.special : recipient.kibo.special;
  if (special) actions.unshift([recipient.kibo.actor, special, 0]);
  if (entering) actions.unshift([actor, onEntry, 0]);
  const active = combat.active?.character;
  const departure =
    combat.active !== recipient && active?.onExit
      ? ([active.actor, active.onExit, 0] as const)
      : undefined;
  const { missing } = projectMarks(
    combat,
    departure ? [departure, ...actions] : actions,
  );
  return { actions, missing, recipient, departure };
}

function supportVisit(
  combat: Combat,
  member: Member,
  demand?: MarkDemand,
  mainDemand?: MarkDemand,
): Visit | undefined {
  const { character, kibo } = member;
  const { actor } = character;
  const missing =
    demand && Object.keys(demand.missing).length ? demand.missing : undefined;
  const wantsFieldTime = character.wantsFieldTime?.(combat, member);
  const rotation =
    wantsFieldTime || missing
      ? character.rotation(combat, member, missing)
      : [];
  const requestsFieldTime = wantsFieldTime && rotation.length > 0;
  const kiboPlan = kibo.planSupport?.(combat, member);
  const kiboRequestsFieldTime = kiboPlan?.special === "requestFieldTime";
  const availableSpecial =
    kiboPlan?.special && combat.ready(kibo.actor, kibo.special)
      ? kibo.special
      : undefined;
  let suppliesMarks = false;
  if (demand && missing) {
    const actions = plannedActions(combat, actor, rotation);
    if (availableSpecial) actions.unshift([kibo.actor, availableSpecial, 0]);
    if (combat.active !== member) {
      if (character.onEntry) actions.unshift([actor, character.onEntry, 0]);
      if (character.onExit) actions.push([actor, character.onExit]);
    }
    suppliesMarks =
      actions.length > 0 &&
      suppliesMissingMarks(combat, actions, demand, member, mainDemand);
  }
  const visitsForMarks = !requestsFieldTime && suppliesMarks;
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
    suppliesMarks,
    markRecipient: visitsForMarks ? demand?.recipient : undefined,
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
  const demand = allowMarkSupply
    ? markDemand(combat, main, reenter)
    : undefined;
  const supports = combat.members.filter((member) => member !== main);
  const visits = supports
    .map((member) => supportVisit(combat, member, demand))
    .filter((visit) => visit !== undefined)
    .sort((a, b) => a.priority - b.priority);
  const [visit] = visits;
  if (
    allowMarkSupply &&
    visit &&
    characterRoles[visit.member.character.actor.id] === "destruction" &&
    !visits.some(({ suppliesMarks }) => suppliesMarks)
  ) {
    const request = markDemand(combat, visit.member);
    if (request) {
      const supplier = supports.find((member) => member !== visit.member);
      const supply =
        supplier && supportVisit(combat, supplier, request, demand);
      if (supply?.suppliesMarks) return supply;
    }
  }
  const [member] = supports;
  if (
    visit ||
    !reenter ||
    (demand && Object.keys(demand.missing).length) ||
    !member
  )
    return visit;
  return {
    member,
    priority: 2,
    rotation: [member.character.kiboTrigger ?? member.character.normalAttack],
    suppliesMarks: false,
    wantsSkill: false,
  };
}

function useSupportAction(
  combat: Combat,
  member: Member,
  action: Action,
  markRecipient: Member | undefined,
): boolean {
  const { actor } = member.character;
  if (!onlyGrantsMarks(actor, action)) return true;
  const actions = [[actor, action]] as const;
  if (markRecipient) {
    const demand = markDemand(combat, markRecipient);
    return !!demand && suppliesMissingMarks(combat, actions, demand, member);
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
  const demand = markDemand(combat, combat.main);
  return !!demand && suppliesMissingMarks(combat, [[actor, action]], demand);
}

function performRotation(
  combat: Combat,
  member: Member,
  rotation: () => readonly PlannedAction[],
  {
    markRecipient,
    prioritizeRotation = false,
    prepareMainForBreak = false,
    holdFinalJointForMain = false,
  }: {
    markRecipient?: Member;
    prioritizeRotation?: boolean;
    prepareMainForBreak?: boolean;
    holdFinalJointForMain?: boolean;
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
        useSupportAction(combat, member, action, markRecipient))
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
          ? supportVisit(
              combat,
              member,
              markDemand(combat, support.markRecipient ?? combat.main),
            )
          : support;
      const rotation =
        visit?.rotation ??
        (visit?.wantsSkill
          ? [member.character.kiboTrigger ?? member.character.normalAttack]
          : []);
      performRotation(combat, member, () => rotation, {
        markRecipient: visit?.markRecipient,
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
