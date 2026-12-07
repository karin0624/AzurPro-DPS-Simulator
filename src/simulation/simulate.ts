import {
  actionDuration,
  actionInputDelays,
  breakPursuitLimit,
  buildsBreakPursuit,
  Combat,
  kiboSpecialInput,
  second,
  usesSkillInput,
} from "./combat.ts";
import { actionHits } from "./hits.ts";
import {
  type MarkDemand,
  onlyGrantsMarks,
  plannedActions,
  projectMarks,
  resolveActions,
  suppliesMissingMarks,
} from "./marks.ts";
import { supportEffectsBeforeHit } from "./support-effects.ts";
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
  visit = recipient === combat.main
    ? undefined
    : supportVisit(combat, recipient),
): MarkDemand | undefined {
  const { actor, onEntry, rotation, rotationForMarkDemand } =
    recipient.character;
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
      suppliesMissingMarks(combat, actions, demand, member);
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
    markRecipient: visitsForMarks ? demand?.recipient : undefined,
    wantsSkill,
  };
}

function projectSupportOrder(
  combat: Combat,
  visits: readonly Visit[],
  main: MarkDemand,
) {
  const actions: MarkDemand["actions"][number][] = [];
  let active = combat.active;
  let time = combat.time;
  let skill = combat.inputReadyAt();
  let attack = combat.inputReadyAt({ category: "通常攻撃" });
  let resonance = combat.inputReadyAt({ category: "星響スキル" });
  const offset = (at: number) => (at - combat.time) / second;
  function cast(actor: Actor, action: Action, mainAction = false) {
    const inputAt =
      action.category === "星響スキル"
        ? resonance
        : usesSkillInput(action)
          ? skill
          : attack;
    time = Math.max(time, resonance, inputAt);
    actions.push([actor, action, offset(time), mainAction]);
    const hits = actionHits(combat, actor, action);
    const delays = actionInputDelays(
      action,
      hits,
      actionDuration(action, hits),
    );
    skill = resonance = time + delays.skill;
    attack = time + delays.attack;
    return hits.length
      ? time + Math.round(Math.min(...hits.map((hit) => hit.at)) * second)
      : Infinity;
  }
  function enter(member: Member) {
    time = Math.max(time, skill);
    if (active === member) return;
    const exit = active?.character;
    if (exit?.onExit)
      actions.push([exit.actor, exit.onExit, offset(time), false]);
    active = member;
    skill = attack = resonance = time;
    const { actor, onEntry } = member.character;
    if (onEntry && combat.ready(actor, onEntry))
      cast(actor, onEntry, member === main.recipient);
  }
  function useSpecial(
    member: Member,
    special: Action,
    next: PlannedAction | undefined,
    mainAction = false,
  ) {
    actions.push([member.kibo.actor, special, offset(time), mainAction]);
    const timing = kiboSpecialInput(member, next, time, skill, attack);
    time = timing.resumeAt;
    skill = timing.skill;
    attack = timing.attack;
    resonance = timing.resonance ?? resonance;
  }
  for (const { member, rotation, special, wantsSkill } of visits) {
    enter(member);
    if (special) useSpecial(member, special, rotation?.[0]);
    const { actor, kiboTrigger, normalAttack } = member.character;
    const planned =
      rotation ?? (wantsSkill ? [kiboTrigger ?? normalAttack] : []);
    for (const [, action] of plannedActions(combat, actor, planned)) {
      if (combat.ready(actor, action)) cast(actor, action);
    }
  }
  const member = main.recipient;
  enter(member);
  const { actor, onEntry, ultimate } = member.character;
  const mainActions = main.actions.filter(
    ([source, action]) => source === actor && action !== onEntry,
  );
  if (combat.ready(member.kibo.actor, member.kibo.special))
    useSpecial(member, member.kibo.special, mainActions[0]?.[1], true);
  let firstAttack = Infinity;
  let ultimateAt: number | undefined;
  for (const [, action] of mainActions) {
    if (!combat.ready(actor, action)) continue;
    const hitAt = cast(actor, action, true);
    firstAttack = Math.min(firstAttack, hitAt);
    if (action === ultimate) ultimateAt = time;
  }
  const { missing, pursuitGain } = projectMarks(
    combat,
    actions,
    undefined,
    undefined,
    {
      pursuitThrough: offset(Math.min(firstAttack, combat.actionDeadline)),
      trackHeldMarks: false,
    },
  );
  return {
    pursuit: Math.min(breakPursuitLimit, combat.pursuitStacks + pursuitGain),
    canAttack: firstAttack < combat.actionDeadline,
    ultimateAt,
    missing,
    actions,
    firstAttack,
  };
}

function keepsMainMarkConsumption(
  before: MarkDemand["missing"],
  after: MarkDemand["missing"],
): boolean {
  return elements.every(
    (element) => (after[element] ?? 0) <= (before[element] ?? 0),
  );
}

function orderSupportEffects(
  combat: Combat,
  visits: readonly Visit[],
  main: MarkDemand,
): readonly Visit[] {
  const [first, second] = visits;
  if (!second) return visits;
  const original = projectSupportOrder(combat, visits, main);
  const reversed = [second, first];
  const prepared = projectSupportOrder(combat, reversed, main);
  if (
    !prepared.canAttack ||
    prepared.pursuit < original.pursuit ||
    !keepsMainMarkConsumption(original.missing, prepared.missing)
  )
    return visits;

  const recipients = [main.recipient, first.member, second.member];
  const effects = (actions: MarkDemand["actions"]) =>
    recipients.reduce(
      (count, { character: { actor } }) =>
        count + supportEffectsBeforeHit(combat, actions, actor),
      0,
    );
  return effects(prepared.actions) > effects(original.actions)
    ? reversed
    : visits;
}

function preparePursuit(
  combat: Combat,
  supports: readonly Member[],
  visits: readonly Visit[],
  main: MarkDemand,
): Visit | undefined {
  const [next] = visits;
  if (
    !next ||
    combat.isEnemyBroken ||
    !combat.hasBreakBonus ||
    combat.pursuitStacks >= breakPursuitLimit
  )
    return;

  const original = projectSupportOrder(combat, visits, main);
  let bestPursuit = original.pursuit;
  let first: Visit | undefined;
  for (const visit of visits) {
    const { member } = visit;
    const preparation = member.character.rotationForBreakPreparation?.(
      combat,
      member,
    );
    const plans = preparation?.length
      ? [visit, { ...visit, rotation: preparation }]
      : [visit];
    const other = supports.find((support) => support !== member);
    for (const plan of plans) {
      const request = markDemand(combat, member, false, plan);
      if (!request || !hasPursuitActions(combat, request)) continue;
      const normalOther = visits.find((support) => support.member === other);
      const supplier = other && supportVisit(combat, other, request);
      const orders = normalOther ? [[plan, normalOther]] : [[plan]];
      if (supplier) orders.push([supplier, plan]);
      for (const order of orders) {
        const { pursuit, missing, canAttack } = projectSupportOrder(
          combat,
          order,
          main,
        );
        if (
          canAttack &&
          pursuit > bestPursuit &&
          keepsMainMarkConsumption(original.missing, missing)
        ) {
          bestPursuit = pursuit;
          [first] = order;
        }
      }
    }
  }
  return first;
}

function hasPursuitActions(combat: Combat, { actions }: MarkDemand): boolean {
  return actions.some(([actor, action]) =>
    [...actionHits(combat, actor, action), ...(action.hitsAfterEnd ?? [])].some(
      (hit) => hit.consumes && buildsBreakPursuit(hit),
    ),
  );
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
  const available = supports
    .map((member) => supportVisit(combat, member, demand))
    .filter((visit) => visit !== undefined)
    .sort((a, b) => a.priority - b.priority);
  const visits = demand
    ? orderSupportEffects(combat, available, demand)
    : available;
  const [visit] = visits;
  const preparation =
    demand && preparePursuit(combat, supports, visits, demand);
  if (preparation) return preparation;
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
  if (markRecipient === combat.main) {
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
  member: Member,
  action: Action,
): boolean {
  const { actor } = member.character;
  const hits = [
    ...actionHits(combat, actor, action),
    ...(action.hitsAfterEnd ?? []),
  ];
  const demand = markDemand(combat, combat.main);
  if (!demand) return false;
  const visit = { member, rotation: [action], priority: 0, wantsSkill: false };
  const prepared = projectSupportOrder(combat, [visit], demand);
  const { actor: mainActor, ultimate } = combat.main.character;
  const inTime =
    prepared.canAttack &&
    (prepared.ultimateAt !== undefined && ultimate
      ? combat.readyDuringBreak(
          mainActor,
          ultimate,
          prepared.ultimateAt - combat.time,
        )
      : prepared.firstAttack < combat.time + combat.breakTimeRemaining);
  if (!inTime) return false;
  if (supportEffectsBeforeHit(combat, prepared.actions, mainActor)) return true;
  if (suppliesMissingMarks(combat, [[actor, action]], demand)) return true;
  if (
    combat.pursuitStacks >= breakPursuitLimit ||
    !hits.some((hit) => hit.consumes && buildsBreakPursuit(hit))
  )
    return false;
  const original = projectSupportOrder(combat, [], demand);
  return (
    prepared.pursuit > original.pursuit &&
    keepsMainMarkConsumption(original.missing, prepared.missing)
  );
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
  let previous: Action | undefined;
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
      previous = undefined;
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
        preparesMainForBreak(combat, member, action)
      )
    )
      return;
    const ready = action && combat.ready(actor, action);
    const main = member === combat.main;
    const isFollowUp =
      main &&
      action &&
      previous &&
      member.character.protectsFollowUp?.(previous, action);
    const deadline =
      main && action?.holdForBreak
        ? (followUpDeadline ?? combat.time + maxFollowUpWait)
        : undefined;
    const holdForBreak =
      action &&
      ready &&
      deadline !== undefined &&
      combat.shouldHoldForBreak(actor, action, deadline - combat.time);
    if (
      main &&
      !(prioritizeRotation && combat.breakTimeRemaining) &&
      (followUpDeadline === undefined || isFollowUp) &&
      !(isFollowUp && ready && !holdForBreak) &&
      !(action?.holdForBreak && combat.readyDuringBreak(actor, action)) &&
      nextSupport(combat, remaining === undefined)
    )
      return;
    if (
      action &&
      ready &&
      (main || useSupportAction(combat, member, action, markRecipient))
    ) {
      if (!combat.inputReady(action)) {
        combat.wait();
        continue;
      }
      if (holdForBreak) {
        followUpDeadline = deadline;
        combat.wait(deadline);
        continue;
      }
      combat.startAction(member, action);
      previous = action;
    } else {
      previous = undefined;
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
