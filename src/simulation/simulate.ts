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
import { actionHits, firstHitTime } from "./hits.ts";
import {
  type MarkConsumption,
  type MarkDemand,
  onlyGrantsMarks,
  plannedActions,
  projectMarks,
  resolveActions,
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
  if (recipient !== combat.main && !visit) return;
  const entering =
    !!onEntry &&
    (reenter || combat.active !== recipient) &&
    combat.ready(actor, onEntry);
  const planned = visit
    ? (visit.rotation ??
      (visit.wantsSkill
        ? [recipient.character.kiboTrigger ?? recipient.character.normalAttack]
        : []))
    : (rotationForMarkDemand?.(combat, recipient, entering) ??
      rotation(combat, recipient));
  const actions = plannedActions(combat, actor, planned);
  const special = visit ? visit.special : recipient.kibo.special;
  if (special) actions.unshift([recipient.kibo.actor, special, 0]);
  if (entering) actions.unshift([actor, onEntry, 0]);
  const plan = { actions, recipient };
  const { nextConsumption } = projectSupportOrder(combat, [], plan);
  return {
    ...plan,
    missing: nextConsumption?.missing ?? {},
    consumed: nextConsumption?.consumed ?? 0,
    attack: nextConsumption?.attack,
  };
}

function supportVisit(
  combat: Combat,
  member: Member,
  demand?: MarkDemand,
): Visit | undefined {
  const { character, kibo } = member;
  const missing =
    demand && Object.keys(demand.missing).length ? demand.missing : undefined;
  const wantsFieldTime =
    member === combat.main || character.wantsFieldTime?.(combat, member);
  const rotation =
    wantsFieldTime || missing
      ? character.rotation(combat, member, missing)
      : [];
  const requestsFieldTime = wantsFieldTime && rotation.length > 0;
  const kiboPlan = kibo.planSupport?.(combat, member);
  const kiboRequestsFieldTime = kiboPlan?.special === "requestFieldTime";
  const availableSpecial =
    (kiboPlan?.special || (missing && member === combat.main)) &&
    combat.ready(kibo.actor, kibo.special)
      ? kibo.special
      : undefined;
  const wantsSkill =
    !!kiboPlan?.triggerSkill && combat.canTriggerKiboSkill(member);
  const candidate: Visit = {
    member,
    rotation: rotation.length ? rotation : undefined,
    special: availableSpecial,
    priority: 0,
    wantsSkill,
  };
  const suppliesMarks = !!(
    !requestsFieldTime &&
    demand &&
    missing &&
    (candidate.rotation ||
      candidate.special ||
      (combat.active !== member && (character.onEntry || character.onExit))) &&
    improvesConsumption(combat, candidate, demand)
  );
  const visitsForMarks = suppliesMarks;
  const hasRotation = requestsFieldTime || visitsForMarks;
  const special =
    hasRotation || combat.active === member || kiboRequestsFieldTime
      ? availableSpecial
      : undefined;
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
  main: Pick<MarkDemand, "recipient" | "actions">,
) {
  const actions: MarkDemand["actions"][number][] = [];
  const recipient = main.recipient;
  const alreadyUsed = (actor: Actor, action: Action) =>
    actions.some(
      ([source, previous]) => source === actor && previous === action,
    );
  const readyForEntry = (actor: Actor, action: Action) =>
    combat.ready(actor, action) &&
    !(action.cooldown && alreadyUsed(actor, action));
  let active = combat.active;
  let time = combat.time;
  const clock = combat.projectBattleClock();
  let skill = combat.inputReadyAt();
  let attack = combat.inputReadyAt({ category: "通常攻撃" });
  let resonance = combat.inputReadyAt({ category: "星響スキル" });
  let firstAttack = Infinity;
  let firstManualAttack = Infinity;
  const offset = (at: number) => (at - combat.time) / second;
  function cast(
    actor: Actor,
    action: Action,
    mainAction = false,
    withExit = false,
  ) {
    const inputAt =
      action.category === "星響スキル"
        ? resonance
        : usesSkillInput(action)
          ? skill
          : attack;
    time = Math.max(time, resonance, inputAt);
    actions.push([actor, action, offset(time), mainAction, withExit]);
    if (action.battleClockPause)
      clock.pause(time, Math.round(action.battleClockPause * second));
    const hits = actionHits(combat, actor, action);
    const delays = actionInputDelays(
      action,
      hits,
      actionDuration(action, hits),
    );
    skill = resonance = time + delays.skill;
    attack = time + delays.attack;
    if (mainAction && hits.length) {
      const hitAt = time + Math.round(firstHitTime(hits) * second);
      firstAttack = Math.min(firstAttack, hitAt);
      if (action !== recipient.character.onEntry)
        firstManualAttack = Math.min(firstManualAttack, hitAt);
    }
  }
  function enter(member: Member) {
    time = Math.max(time, skill);
    if (active === member) return;
    const exit = active?.character;
    const withExit = !!(exit?.onExit && readyForEntry(exit.actor, exit.onExit));
    if (withExit && exit?.onExit)
      actions.push([exit.actor, exit.onExit, offset(time), false]);
    active = member;
    skill = attack = resonance = time;
    const { actor, onEntry } = member.character;
    if (onEntry && readyForEntry(actor, onEntry))
      cast(actor, onEntry, member === main.recipient, withExit);
  }
  function useSpecial(
    member: Member,
    special: Action,
    next: PlannedAction | undefined,
    mainAction = false,
  ) {
    actions.push([member.kibo.actor, special, offset(time), mainAction]);
    if (special.battleClockPause)
      clock.pause(time, Math.round(special.battleClockPause * second));
    const timing = kiboSpecialInput(member, next, time, skill, attack);
    time = timing.resumeAt;
    skill = timing.skill;
    attack = timing.attack;
    resonance = timing.resonance ?? resonance;
  }
  for (const { member, rotation, special, wantsSkill } of visits) {
    enter(member);
    if (special)
      useSpecial(member, special, rotation?.[0], member === recipient);
    const { actor, kiboTrigger, normalAttack } = member.character;
    const planned =
      rotation ?? (wantsSkill ? [kiboTrigger ?? normalAttack] : []);
    for (const [, action] of plannedActions(combat, actor, planned)) {
      if (combat.ready(actor, action))
        cast(actor, action, member === recipient);
    }
  }
  const member = recipient;
  const wasActive = active === member;
  enter(member);
  const { actor, onEntry, ultimate } = member.character;
  const mainActions = main.actions.filter(
    ([source, action]) => source === actor && action !== onEntry,
  );
  if (
    wasActive &&
    onEntry &&
    readyForEntry(actor, onEntry) &&
    main.actions.some(
      ([source, action]) => source === actor && action === onEntry,
    )
  )
    cast(actor, onEntry, true);
  if (
    main.actions.some(([source]) => source === member.kibo.actor) &&
    combat.ready(member.kibo.actor, member.kibo.special) &&
    !alreadyUsed(member.kibo.actor, member.kibo.special)
  )
    useSpecial(member, member.kibo.special, mainActions[0]?.[1], true);
  let ultimateAt: number | undefined;
  for (const [, action] of mainActions) {
    if (
      !combat.ready(actor, action) ||
      (visits.some((visit) => visit.member === member) &&
        alreadyUsed(actor, action) &&
        (action.cooldown || action.sharedCooldown || action.chargeCost))
    )
      continue;
    cast(actor, action, true);
    if (action === ultimate) ultimateAt = time;
  }
  const pursuitThrough = Number.isFinite(firstManualAttack)
    ? firstManualAttack
    : firstAttack;
  const markContext = {
    pursuitThrough: offset(Math.min(pursuitThrough, clock.deadline)),
    deadline: clock.deadline,
    recipient,
  };
  const { consumption, nextConsumption, pursuitGain } = projectMarks(
    combat,
    actions,
    markContext,
  );
  return {
    pursuit: Math.min(breakPursuitLimit, combat.pursuitStacks + pursuitGain),
    canAttack: firstAttack < clock.deadline,
    markContext,
    ultimateAt,
    consumption,
    nextConsumption,
    actions,
    firstAttack,
    firstManualAttack,
  };
}

function improvesConsumption(
  combat: Combat,
  supplier: Visit,
  demand: MarkDemand,
  projection = projectSupportOrder(combat, [supplier], demand),
) {
  const { nextConsumption: next } = projection;
  if (
    !next ||
    next.attack !== demand.attack ||
    next.consumed <= demand.consumed
  )
    return false;
  const withoutSupply = projectMarks(combat, projection.actions, {
    ...projection.markContext,
    omitGrantsFrom: supplier.member,
  });
  return next.consumed > (withoutSupply.nextConsumption?.consumed ?? 0);
}

function keepsMainMarkConsumption(
  before: readonly MarkConsumption[],
  after: readonly MarkConsumption[],
): boolean {
  const remaining = [...after];
  return before.every(({ attack, count, byElement }) => {
    const index = remaining.findIndex((hit) => hit.attack === attack);
    if (index === -1) return count === 0;
    const [hit] = remaining.splice(index, 1);
    return (
      hit.count >= count &&
      elements.every(
        (element) => (hit.byElement[element] ?? 0) >= (byElement[element] ?? 0),
      )
    );
  });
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
    !keepsMainMarkConsumption(original.consumption, prepared.consumption)
  )
    return visits;

  const recipients = [main.recipient, first.member, second.member].map(
    ({ character: { actor } }) => actor,
  );
  const effects = ({ actions, markContext }: typeof original) =>
    supportEffectsBeforeHit(combat, actions, recipients, markContext.deadline);
  return effects(prepared) > effects(original) ? reversed : visits;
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
    const request = markDemand(combat, member, false, visit);
    if (!request || !hasPursuitActions(combat, request)) continue;
    const other = supports.find((support) => support !== member);
    const normalOther = visits.find((support) => support.member === other);
    const supplier = other && supportVisit(combat, other, request);
    const orders = normalOther ? [[visit, normalOther]] : [[visit]];
    if (supplier) orders.push([supplier, visit]);
    for (const order of orders) {
      const { pursuit, consumption, canAttack } = projectSupportOrder(
        combat,
        order,
        main,
      );
      if (
        canAttack &&
        pursuit > bestPursuit &&
        keepsMainMarkConsumption(original.consumption, consumption)
      ) {
        bestPursuit = pursuit;
        [first] = order;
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
  const duringBreak = prioritizeMainDuringBreak(combat);
  if (
    combat.active === main &&
    (duringBreak || character.blocksSwitch?.(combat))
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
  if (duringBreak)
    return (
      demand &&
      available.find((visit) => preparesMainForBreak(combat, visit, demand))
    );
  const visits = demand
    ? orderSupportEffects(combat, available, demand)
    : available;
  const preparation =
    demand && preparePursuit(combat, supports, visits, demand);
  const visit = preparation ?? visits[0];
  if (visit && demand) {
    const request = markDemand(combat, visit.member, false, visit);
    if (request && Object.keys(request.missing).length) {
      const following = visits.filter((other) => other.member !== visit.member);
      const original = projectSupportOrder(
        combat,
        [visit, ...following],
        demand,
      );
      for (const member of [...supports, main]) {
        if (member === visit.member) continue;
        const candidate = supportVisit(combat, member, request);
        if (!candidate) continue;
        const planned = candidate.rotation ?? [];
        const plans =
          member === main
            ? Array.from({ length: planned.length + 1 }, (_, count) => ({
                ...candidate,
                rotation: planned.slice(0, count),
              }))
            : [candidate];
        for (const supplier of plans) {
          if (!improvesConsumption(combat, supplier, request)) continue;
          const order = [
            supplier,
            visit,
            ...following.filter((other) => other.member !== member),
          ];
          const prepared = projectSupportOrder(combat, order, demand);
          if (
            keepsMainMarkConsumption(
              original.consumption,
              prepared.consumption,
            ) &&
            prepared.pursuit >= original.pursuit
          )
            return { ...supplier, markRecipient: visit.member };
        }
      }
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
    wantsSkill: false,
  };
}

function useSupportAction(
  combat: Combat,
  member: Member,
  action: Action,
  markRecipient: Member | undefined,
  remaining: readonly PlannedAction[],
): boolean {
  const { actor } = member.character;
  if (!onlyGrantsMarks(actor, action)) return true;
  const actions = [[actor, action]] as const;
  if (markRecipient) {
    const demand = markDemand(combat, markRecipient);
    if (!demand?.attack) return false;
    const supplier = {
      member,
      rotation: [action],
      priority: 0,
      wantsSkill: false,
    };
    if (improvesConsumption(combat, supplier, demand)) return true;
    if (!remaining.length) return false;
    const consumedWith = (rotation: readonly PlannedAction[]) => {
      const next = projectSupportOrder(
        combat,
        [{ ...supplier, rotation }],
        demand,
      ).nextConsumption;
      return next && next.attack === demand.attack ? next.consumed : 0;
    };
    return (
      consumedWith([action, ...remaining]) >
      Math.max(demand.consumed, consumedWith(remaining))
    );
  }
  const { stock } = projectMarks(combat, actions);
  return elements.some(
    (element) => stock[element] > combat.countMarks(element),
  );
}

function preparesMainForBreak(
  combat: Combat,
  visit: Visit,
  demand = markDemand(combat, combat.main),
): boolean {
  if (!demand) return false;
  const prepared = projectSupportOrder(combat, [visit], demand);
  const { actor, ultimate } = combat.main.character;
  const nextHit = Number.isFinite(prepared.firstManualAttack)
    ? prepared.firstManualAttack
    : prepared.firstAttack;
  const inTime =
    prepared.canAttack &&
    (prepared.ultimateAt !== undefined && ultimate
      ? combat.readyDuringBreak(
          actor,
          ultimate,
          prepared.ultimateAt - combat.time,
        )
      : nextHit < combat.time + combat.breakTimeRemaining);
  if (!inTime) return false;
  const original = projectSupportOrder(combat, [], demand);
  if (!keepsMainMarkConsumption(original.consumption, prepared.consumption))
    return false;
  const effects = ({ actions, markContext }: typeof prepared) =>
    supportEffectsBeforeHit(
      combat,
      actions,
      [actor],
      Math.min(markContext.deadline, combat.time + combat.breakTimeRemaining),
    );
  return (
    effects(prepared) > effects(original) ||
    (demand.attack !== undefined &&
      improvesConsumption(combat, visit, demand, prepared)) ||
    prepared.pursuit > original.pursuit
  );
}

function performRotation(
  combat: Combat,
  member: Member,
  rotation: () => readonly PlannedAction[],
  {
    markRecipient,
    prioritizeRotation = false,
  }: {
    markRecipient?: Member;
    prioritizeRotation?: boolean;
  } = {},
): void {
  const { actor } = member.character;
  let remaining: readonly PlannedAction[] | undefined;
  let followUpDeadline: number | undefined;
  let previous: Action | undefined;
  let finalJointAction = false;
  while (combat.time < combat.actionDeadline && remaining?.length !== 0) {
    if (combat.waitingForFinalJoint()) {
      if (member !== combat.main) return;
      combat.wait();
      continue;
    }
    if (member === combat.main) {
      const selected = combat.takeFinalJointRotation();
      if (selected) {
        remaining = selected;
        finalJointAction = true;
        followUpDeadline = undefined;
      }
    }
    if (!combat.inputReady({ category: "星響スキル" })) {
      combat.wait();
      continue;
    }
    const [planned, ...rest] = remaining ?? rotation();
    if (!planned) return;
    const [action, ...followUps] = resolveActions(combat, planned);
    const nextInputs = [...followUps, ...rest];
    if (
      member !== combat.main &&
      prioritizeMainDuringBreak(combat) &&
      !(
        action &&
        preparesMainForBreak(combat, {
          member,
          rotation: [action],
          priority: 0,
          wantsSkill: false,
        })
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
      !markRecipient &&
      !finalJointAction &&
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
      (main ||
        useSupportAction(combat, member, action, markRecipient, nextInputs))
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
      combat.startAction(member, action, nextInputs);
      previous = action;
    } else {
      previous = undefined;
    }
    remaining = nextInputs;
    finalJointAction = false;
    followUpDeadline = undefined;
  }
}

export function simulate(scenario: Scenario): Result {
  const combat = new Combat(scenario);
  while (combat.time < combat.actionDeadline) {
    const waitingForJoint = combat.waitingForFinalJoint();
    if (!combat.inputReady()) {
      combat.wait();
      continue;
    }
    const before = combat.time;
    const beforeActions = combat.timeline.length;
    const support =
      waitingForJoint || combat.mainHasFinalJointRotation
        ? undefined
        : nextSupport(combat);
    if (support) {
      const { member, special } = support;
      combat.switchTo(member, { waitForEffects: false });
      if (combat.waitingForFinalJoint()) continue;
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
      });
    } else {
      const main = combat.main;
      const prioritizeRotation =
        combat.active !== main && prioritizeMainDuringBreak(combat);
      combat.switchTo(main, { waitForEffects: false });
      const { actor } = main.character;
      if (combat.canUseMainSpecial()) {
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
        { prioritizeRotation },
      );
    }
    if (combat.time === before && combat.timeline.length === beforeActions)
      combat.wait();
  }
  return combat.result();
}
