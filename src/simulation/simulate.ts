import {
  actionDuration,
  actionInputDelays,
  breakPursuitLimit,
  buildsBreakPursuit,
  Combat,
  type JointAttackInput,
  kiboSpecialInput,
  second,
  usesSkillInput,
} from "./combat.ts";
import { actionHits, firstHitTime } from "./hits.ts";
import {
  type MarkConsumption,
  type MarkDemand,
  type MarkRequest,
  onlyGrantsMarks,
  pendingMarkConflict,
  plannedActions,
  projectMarks,
  resolveActions,
} from "./marks.ts";
import {
  pendingSupportMarkDemands,
  supportEffectsBeforeHit,
  supportEntry,
} from "./support-effects.ts";
import {
  type Action,
  type Actor,
  elements,
  type Marks,
  type Member,
  type PlannedAction,
  type Result,
  type Scenario,
  type TimedAction,
} from "./types.ts";

type Visit = {
  member: Member;
  priority: number;
  special?: Action;
  rotation?: readonly PlannedAction[];
  markRequirement?: MarkDemand;
  markRequirements?: readonly MarkRequest[];
  needsMarks?: boolean;
  buffSuppliers?: readonly MarkSupply[];
  breakPreparation?: readonly Visit[];
  pendingBuffOrder?: number;
  wantsSkill: boolean;
};
type MarkSupply = readonly [Visit, ...Visit[]];
type BuffRequest = { gain?: number; suppliers?: readonly MarkSupply[] };
type RotationSpecial = {
  priority: number;
  next?: PlannedAction;
  afterUse?: () => MarkDemand | undefined;
};

const maxFollowUpWait = 0.8 * second;
const buffPriority = -1;
const jointPriority = 0;

type ActiveInput =
  | { kind: "rotation"; priority: number }
  | { kind: "special"; priority: number };

type Input =
  | { kind: "joint"; priority: number; joint: JointAttackInput }
  | { kind: "support"; priority: number; visit: Visit }
  | ActiveInput;

function nextInput(
  combat: Combat,
  support?: Visit,
  active: ActiveInput = { kind: "rotation", priority: Infinity },
  canSwitch = combat.inputReady(),
): Input {
  const joint = combat.nextJointAttack();
  const afterSupport: Input =
    joint &&
    jointPriority <= active.priority &&
    (joint.member === combat.active
      ? joint.readyAt <= combat.time ||
        (active.kind === "rotation" && joint.handoff)
      : canSwitch)
      ? { kind: "joint", priority: jointPriority, joint }
      : active;
  if (support && support.priority < afterSupport.priority)
    return { kind: "support", priority: support.priority, visit: support };
  if (
    afterSupport === active &&
    active.kind === "rotation" &&
    joint?.handoff &&
    jointPriority <= active.priority &&
    !canSwitch &&
    !combat.inputReady()
  )
    combat.holdJointAttack(joint.handoff);
  return afterSupport;
}

function performJointInput(combat: Combat, joint: JointAttackInput): void {
  if (joint.handoff) combat.holdJointAttack(joint.handoff);
  if (joint.readyAt > combat.time) {
    combat.wait(joint.readyAt);
  } else {
    combat.startJointAttack(joint);
  }
}

function waitForInput(
  combat: Combat,
  priority: number,
  until = combat.actionDeadline,
): void {
  const input = nextInput(
    combat,
    undefined,
    { kind: "rotation", priority },
    false,
  );
  if (input.kind === "joint" && input.joint.readyAt <= until)
    performJointInput(combat, input.joint);
  else combat.wait(until);
}

function performSpecial(
  combat: Combat,
  member: Member,
  next: PlannedAction | undefined,
  priority: number,
): void {
  const resumeAt = combat.startKiboSpecial(member, next);
  while (combat.time < Math.min(resumeAt, combat.actionDeadline))
    waitForInput(combat, priority, resumeAt);
}

function planMemberActions(
  combat: Combat,
  recipient: Member,
  reenter = false,
  visit = recipient === combat.main
    ? undefined
    : supportVisit(combat, recipient),
): Pick<MarkDemand, "actions" | "recipient"> | undefined {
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
  const actions = planned.map((action) => [actor, action] as const);
  const special = visit ? visit.special : recipient.kibo.special;
  if (special) actions.unshift([recipient.kibo.actor, special]);
  if (entering) actions.unshift([actor, onEntry]);
  return { actions, recipient };
}

function markDemandPlan(
  combat: Combat,
  recipient: Member,
  reenter = false,
  visit?: Visit,
) {
  const plan = planMemberActions(combat, recipient, reenter, visit);
  if (!plan) return;
  const original = projectSupportOrder(combat, [], plan, true);
  return {
    original,
    plan: { ...plan, missing: {}, consumed: 0 } satisfies MarkDemand,
    requests: [...original.requests, ...original.requirements]
      .filter(({ missing }) => Object.keys(missing).length)
      .map(
        (request) =>
          ({
            ...plan,
            ...request,
            request,
            consumption: original.consumption,
          }) satisfies MarkDemand,
      ),
  };
}

function missingMarkDemands(
  combat: Combat,
  recipient: Member,
  visit?: Visit,
): MarkDemand[] {
  return markDemandPlan(combat, recipient, false, visit)?.requests ?? [];
}

function supportVisit(
  combat: Combat,
  member: Member,
  demand?: MarkDemand,
  requestsBuff?: (visit: Visit) => BuffRequest | undefined,
): Visit | undefined {
  const { character, kibo } = member;
  const missing =
    demand && Object.keys(demand.missing).length ? demand.missing : undefined;
  const wantsFieldTime =
    member === combat.main || character.wantsFieldTime?.(combat, member);
  const rotation =
    wantsFieldTime || missing || requestsBuff
      ? character.rotation(combat, member, missing)
      : [];
  const requestsFieldTime = wantsFieldTime && rotation.length > 0;
  const { actor, ultimate } = character;
  const standaloneUltimateRotation =
    member !== combat.main &&
    !rotation.length &&
    (missing || requestsBuff) &&
    ultimate &&
    combat.ready(actor, ultimate)
      ? [ultimate]
      : undefined;
  const kiboPlan = kibo.planSupport?.(combat, member);
  const canTriggerSupport =
    kiboPlan?.triggerSkill ?? Boolean(kibo.actor.damageSupportEffects);
  const kiboRequestsFieldTime = kiboPlan?.special === "requestFieldTime";
  const readySpecial = combat.ready(kibo.actor, kibo.special)
    ? kibo.special
    : undefined;
  const availableSpecial =
    kiboPlan?.special === "whenActive" || (missing && member === combat.main)
      ? readySpecial
      : undefined;
  const candidate: Visit = {
    member,
    rotation: rotation.length ? rotation : undefined,
    special: availableSpecial,
    priority: 0,
    wantsSkill: false,
  };
  const markSupplier =
    standaloneUltimateRotation && !candidate.special
      ? { ...candidate, rotation: [character.normalAttack] }
      : candidate;
  const markPlan =
    !requestsFieldTime &&
    demand &&
    missing &&
    (candidate.rotation ||
      candidate.special ||
      (combat.active !== member && (character.onEntry || character.onExit)))
      ? projectSupportOrder(combat, [markSupplier], demand)
      : undefined;
  const suppliesMarks = !!(
    demand &&
    markPlan &&
    improvesConsumption(combat, markSupplier, demand, markPlan)
  );
  const extraSpecial =
    availableSpecial === undefined ? readySpecial : undefined;
  const supplied =
    (standaloneUltimateRotation || extraSpecial) &&
    demand &&
    markPlan &&
    suppliesMarks
      ? projectedMarkRequest(markPlan, demand)
      : undefined;
  const remainingDemand =
    demand && supplied
      ? {
          ...demand,
          missing: supplied.missing,
          consumed: supplied.consumed,
          consumption: markPlan?.consumption,
        }
      : demand;
  const ultimateRotationForMarks =
    standaloneUltimateRotation &&
    remainingDemand &&
    Object.keys(remainingDemand.missing).length &&
    improvesConsumption(
      combat,
      { ...candidate, rotation: standaloneUltimateRotation },
      remainingDemand,
    )
      ? standaloneUltimateRotation
      : undefined;
  const specialForMarks =
    !ultimateRotationForMarks &&
    extraSpecial &&
    remainingDemand &&
    Object.keys(remainingDemand.missing).length &&
    improvesConsumption(
      combat,
      { ...candidate, special: extraSpecial },
      remainingDemand,
    )
      ? extraSpecial
      : undefined;
  const needsMarks = !!(
    missing &&
    !requestsFieldTime &&
    !suppliesMarks &&
    plannedActions(combat, actor, rotation).some(([actor, action]) =>
      [
        ...actionHits(combat, actor, action),
        ...(action.hitsAfterEnd ?? []),
      ].some(({ grantsMarksOnConsume }) =>
        elements.some(
          (element) => missing[element] && grantsMarksOnConsume?.[element],
        ),
      ),
    )
  );
  const visitsForMarks =
    suppliesMarks ||
    needsMarks ||
    !!(ultimateRotationForMarks || specialForMarks);
  const hasRotation = requestsFieldTime || visitsForMarks;
  const special =
    specialForMarks ??
    (hasRotation || combat.active === member ? availableSpecial : undefined);
  const plannedRotation =
    ultimateRotationForMarks ??
    (hasRotation ? candidate.rotation : undefined) ??
    (visitsForMarks && !special ? [character.normalAttack] : undefined);

  const ordinary: Visit | undefined =
    special || hasRotation
      ? {
          member,
          priority: requestsFieldTime ? 0 : 1,
          special,
          rotation: plannedRotation,
          markRequirement: visitsForMarks ? demand : undefined,
          needsMarks,
          wantsSkill: false,
        }
      : undefined;
  if (!requestsBuff) return ordinary;
  const base: Visit = ordinary ?? {
    member,
    priority: buffPriority,
    wantsSkill: false,
  };
  const candidates: Visit[] = [];
  if (ordinary || combat.active !== member) candidates.push(base);
  if (readySpecial && !base.special && (!ordinary || kiboRequestsFieldTime))
    candidates.push({ ...base, special: readySpecial });
  if (canTriggerSupport && !base.rotation)
    candidates.push({ ...base, wantsSkill: true });
  const supportRotation = standaloneUltimateRotation ?? candidate.rotation;
  if (supportRotation && supportRotation !== base.rotation)
    candidates.push({ ...base, rotation: supportRotation });
  const alternatives = character.supportRotations?.(combat, member) ?? [];
  for (const rotation of alternatives) candidates.push({ ...base, rotation });
  let best: Visit | undefined;
  let gain = -Infinity;
  for (const visit of candidates) {
    const request = requestsBuff(visit);
    if (!request || (request.gain ?? 0) <= gain) continue;
    best = {
      ...visit,
      priority: buffPriority,
      buffSuppliers: request.suppliers,
    };
    if (
      !alternatives.length &&
      !(kiboRequestsFieldTime && !base.special) &&
      !canTriggerSupport
    )
      return best;
    gain = request.gain ?? 0;
  }
  return best ?? ordinary;
}

function projectSupportOrder(
  combat: Combat,
  visits: readonly Visit[],
  main: Pick<MarkDemand, "recipient" | "actions" | "request">,
  allRequests = main.request !== undefined,
  pursuitFollowUp?: { actor: Actor; action: Action },
) {
  const actions: TimedAction[] = [];
  const requirements: MarkRequest[] = [];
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
  const inputReadyAt = (action: Action) => {
    const input =
      action.category === "星響スキル"
        ? resonance
        : usesSkillInput(action)
          ? skill
          : attack;
    return Math.max(time, resonance, input);
  };
  const projection = {
    actions,
    inputReadyAt,
    requestMarks: (requests: readonly MarkRequest[]) => {
      requirements.push(...requests);
    },
    get deadline() {
      return clock.deadline;
    },
  };
  const resolvePlanned = (planned: PlannedAction) =>
    resolveActions(combat, planned, projection);
  function scheduleAction(
    actor: Actor,
    action: Action,
    mainAction: boolean,
    withExit: boolean,
    member = active,
  ): boolean {
    if (time >= clock.deadline) return false;
    actions.push([actor, action, offset(time), mainAction, withExit, member]);
    clock.applyAction(time, action);
    return true;
  }
  function cast(
    actor: Actor,
    action: Action,
    mainAction = false,
    withExit = false,
  ) {
    time = inputReadyAt(action);
    if (!scheduleAction(actor, action, mainAction, withExit)) return false;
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
    return true;
  }
  function enter(member: Member, mainAction = false) {
    time = Math.max(time, skill);
    if (active === member) return;
    const exit = active?.character;
    const withExit = !!(exit?.onExit && readyForEntry(exit.actor, exit.onExit));
    scheduleAction(member.character.actor, supportEntry, false, false, member);
    if (withExit && exit?.onExit)
      scheduleAction(exit.actor, exit.onExit, false, false, member);
    active = member;
    skill = attack = resonance = time;
    const { actor, onEntry } = member.character;
    if (onEntry && readyForEntry(actor, onEntry))
      cast(actor, onEntry, mainAction, withExit);
  }
  function useSpecial(
    member: Member,
    special: Action,
    next: PlannedAction | undefined,
    mainAction = false,
    markRequirements?: readonly MarkRequest[],
  ) {
    if (markRequirements?.length) {
      time =
        pendingMarkConflict(
          combat,
          member.kibo.actor,
          special,
          markRequirements,
          { actions, at: time, recipient: member },
        ) ?? time;
    }
    if (!scheduleAction(member.kibo.actor, special, mainAction, false, member))
      return;
    const timing = kiboSpecialInput(member, next, time, skill, attack);
    time = timing.resumeAt;
    skill = timing.skill;
    attack = timing.attack;
    resonance = timing.resonance ?? resonance;
  }
  for (const {
    member,
    rotation,
    special,
    wantsSkill,
    markRequirements,
  } of visits) {
    enter(member);
    if (special)
      useSpecial(member, special, rotation?.[0], false, markRequirements);
    const { actor, kiboTrigger, normalAttack } = member.character;
    const planned =
      rotation ?? (wantsSkill ? [kiboTrigger ?? normalAttack] : []);
    for (const step of planned)
      for (const action of resolvePlanned(step)) {
        if (combat.ready(actor, action)) cast(actor, action);
      }
  }
  const member = recipient;
  const wasActive = active === member;
  enter(member, true);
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
    (member !== combat.main || combat.canUseMainSpecial(time, skill)) &&
    !alreadyUsed(member.kibo.actor, member.kibo.special)
  )
    useSpecial(member, member.kibo.special, mainActions[0]?.[1], true);
  let ultimateAt: number | undefined;
  for (const [, step] of mainActions)
    for (const action of resolvePlanned(step)) {
      if (
        !combat.ready(actor, action) ||
        (visits.some((visit) => visit.member === member) &&
          alreadyUsed(actor, action) &&
          (action.cooldown || action.sharedCooldown || action.chargeCost))
      )
        continue;
      if (cast(actor, action, true) && action === ultimate) ultimateAt = time;
    }
  const pursuitThrough = Number.isFinite(firstManualAttack)
    ? firstManualAttack
    : firstAttack;
  const markContext = {
    pursuitThrough: offset(Math.min(pursuitThrough, clock.deadline)),
    deadline: clock.deadline,
    recipient,
    allRequests,
  };
  const followUpCast = pursuitFollowUp
    ? actions.findLastIndex(
        ([actor, action]) =>
          actor === pursuitFollowUp.actor && action === pursuitFollowUp.action,
      )
    : -1;
  let followUpPursuit = false;
  const { consumption, requests, pursuitGain } = projectMarks(
    combat,
    actions,
    followUpCast < 0
      ? markContext
      : {
          ...markContext,
          observe(event, marks) {
            if (
              event.cast === followUpCast &&
              event.at <= markContext.pursuitThrough &&
              buildsBreakPursuit(event) &&
              Object.values(marks.consumed).some((count) => count > 0)
            )
              followUpPursuit = true;
          },
        },
  );
  return {
    pursuit: Math.min(breakPursuitLimit, combat.pursuitStacks + pursuitGain),
    followUpPursuit,
    canAttack: firstAttack <= clock.deadline,
    markContext,
    ultimateAt,
    consumption,
    requests,
    requirements,
    actions,
    firstAttack: pursuitThrough,
  };
}

function projectedMarkRequest(
  projection: Pick<ReturnType<typeof projectMarks>, "requests"> & {
    requirements?: readonly MarkRequest[];
  },
  demand: MarkDemand,
): MarkRequest | undefined {
  const { request } = demand;
  if (!request) {
    const [first] = projection.requests;
    return first?.attack === demand.attack ? first : undefined;
  }
  const matches = ({ attack, phase, occurrence, pendingOrder }: MarkRequest) =>
    pendingOrder === request.pendingOrder &&
    (pendingOrder !== undefined ||
      (attack === request.attack &&
        phase === request.phase &&
        occurrence === request.occurrence));
  return (
    projection.requests.find(matches) ?? projection.requirements?.find(matches)
  );
}

function improvesConsumption(
  combat: Combat,
  supplier: Visit,
  demand: MarkDemand,
  projection = projectSupportOrder(combat, [supplier], demand),
) {
  const shortage = (missing: Marks) =>
    elements.reduce((total, element) => total + (missing[element] ?? 0), 0);
  const next = projectedMarkRequest(projection, demand);
  if (
    !next ||
    (next.consumed <= demand.consumed &&
      shortage(next.missing) >= shortage(demand.missing)) ||
    (demand.consumption &&
      !keepsMainMarkConsumption(demand.consumption, projection.consumption))
  )
    return false;
  const withoutSupply = projectMarks(combat, projection.actions, {
    ...projection.markContext,
    omitGrantsFrom: supplier.member,
  });
  const without = projectedMarkRequest(withoutSupply, demand);
  return (
    next.consumed > (without?.consumed ?? 0) ||
    (!!without && shortage(next.missing) < shortage(without.missing))
  );
}

function* markSuppliers(
  combat: Combat,
  demand: MarkDemand,
  recipients: readonly Member[] = [demand.recipient],
): Generator<MarkSupply> {
  if (!Object.keys(demand.missing).length) return;
  const main = combat.main;
  const members = [...combat.members.filter((member) => member !== main), main];
  for (const member of members) {
    if (recipients.includes(member)) continue;
    const candidate = supportVisit(combat, member, demand);
    if (!candidate) continue;
    const planned = candidate.rotation ?? [];
    const plans: Visit[] = [];
    if (member === main) {
      const protectsFollowUp = main.character.protectsFollowUp;
      const resolved = planned.map((action) => resolveActions(combat, action));
      for (let count = 0; count < planned.length; count++) {
        const previous = resolved
          .slice(0, count)
          .findLast((actions) => actions.length)
          ?.at(-1);
        const next = resolved
          .slice(count)
          .find((actions) => actions.length)?.[0];
        if (previous && next && protectsFollowUp?.(previous, next)) continue;
        plans.push({ ...candidate, rotation: planned.slice(0, count) });
      }
    }
    plans.push(candidate);
    for (const plan of plans) {
      const supplier = {
        ...plan,
        markRequirement: demand,
      };
      const prepared = projectSupportOrder(combat, [supplier], demand);
      const direct = improvesConsumption(combat, supplier, demand, prepared);
      if (direct) yield [supplier];
      if (recipients.length + 1 >= members.length) continue;
      const used = [...recipients, member];
      for (const request of missingMarkDemands(combat, member, supplier)) {
        for (const supply of markSuppliers(combat, request, used)) {
          const order = [...supply, supplier] as const;
          const prepared = projectSupportOrder(combat, order, demand);
          if (improvesConsumption(combat, supplier, demand, prepared))
            yield order;
        }
      }
      const remaining = projectedMarkRequest(prepared, demand)?.missing;
      if (
        demand.request &&
        direct &&
        remaining &&
        Object.keys(remaining).length
      ) {
        for (const supply of markSuppliers(combat, demand, used)) {
          const order = [supplier, ...supply] as const;
          const prepared = projectSupportOrder(combat, order, demand);
          if (improvesConsumption(combat, supplier, demand, prepared))
            yield order;
        }
      }
    }
  }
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

type SupportOrder = ReturnType<typeof projectSupportOrder>;

function prefersSupportOrder(
  original: SupportOrder,
  prepared: SupportOrder,
  buffGain = () => 0,
  suppliesMarks = () => false,
): boolean {
  if (!prepared.canAttack || prepared.pursuit < original.pursuit) return false;
  if (prepared.pursuit > original.pursuit) return true;
  const gain = buffGain();
  return (
    gain > 0 ||
    (gain === 0 &&
      suppliesMarks() &&
      keepsMainMarkConsumption(original.consumption, prepared.consumption))
  );
}

function orderSupportEffects(
  combat: Combat,
  visits: readonly Visit[],
  main: MarkDemand,
): readonly Visit[] {
  const [first, second, ...rest] = visits;
  if (
    !second ||
    (first.priority < jointPriority && second.priority >= jointPriority)
  )
    return visits;
  const original = projectSupportOrder(combat, visits, main);
  const reversed = [second, first, ...rest];
  const prepared = projectSupportOrder(combat, reversed, main);

  const providers = visits.flatMap(({ member: { character, kibo } }) => [
    character.actor,
    kibo.actor,
  ]);
  const pendingOrders = visits.flatMap(({ pendingBuffOrder }) =>
    pendingBuffOrder === undefined ? [] : [pendingBuffOrder],
  );
  const recipients = pendingOrders.length
    ? [main.recipient.character.actor, main.recipient.kibo.actor]
    : [main.recipient, ...visits.map(({ member }) => member)].map(
        ({ character: { actor } }) => actor,
      );
  const effects = ({ actions, markContext }: typeof original) =>
    supportEffectsBeforeHit(
      combat,
      actions,
      recipients,
      markContext.deadline,
      providers,
      pendingOrders.length ? pendingOrders : undefined,
    );
  return prefersSupportOrder(
    original,
    prepared,
    () => effects(prepared) - effects(original),
  )
    ? reversed
    : visits;
}

function preparePursuit(
  combat: Combat,
  supports: readonly Member[],
  visits: readonly Visit[],
  main: MarkDemand,
): Visit | undefined {
  if (
    combat.isEnemyBroken ||
    !combat.hasBreakBonus ||
    combat.pursuitStacks >= breakPursuitLimit
  )
    return;

  const withoutPreparation = projectSupportOrder(combat, [], main);
  const original = projectSupportOrder(combat, visits, main);
  let best = original;
  let first = prefersSupportOrder(withoutPreparation, original)
    ? visits[0]
    : undefined;
  const recipients = [main.recipient, ...supports].map(
    ({ character }) => character.actor,
  );
  const providers = supports.flatMap(({ character, kibo }) => [
    character.actor,
    kibo.actor,
  ]);
  const effects = ({ actions, markContext }: SupportOrder) =>
    supportEffectsBeforeHit(
      combat,
      actions,
      recipients,
      markContext.deadline,
      providers,
    );
  const candidates = supports.flatMap<{
    visit: Visit;
    followUp?: { before?: Visit; action: Action };
  }>((member) => {
    const visit =
      supportVisit(combat, member, main) ??
      supportVisit(combat, member, main, (candidate) => {
        const request = planMemberActions(combat, member, false, candidate);
        if (request && hasPursuitActions(combat, request)) return {};
      });
    const followUp = member.character.pursuitFollowUp;
    if (!followUp) return visit ? [{ visit }] : [];
    const base = visit ?? { member, priority: buffPriority, wantsSkill: false };
    const extended = {
      ...base,
      rotation: [...(base.rotation ?? []), followUp],
    };
    const addition = {
      visit: extended,
      followUp: { before: visit, action: followUp },
    };
    return visit ? [{ visit }, addition] : [addition];
  });
  for (const { visit, followUp } of candidates) {
    const { member } = visit;
    const request = planMemberActions(combat, member, false, visit);
    if (!request || !hasPursuitActions(combat, request)) continue;
    const normalOther = visits.find((support) => support.member !== member);
    const orders = normalOther
      ? [
          [visit, normalOther],
          [normalOther, visit],
        ]
      : [[visit]];
    for (const requirement of missingMarkDemands(combat, member, visit))
      for (const supply of markSuppliers(combat, requirement))
        orders.push([...supply, visit]);
    for (const order of orders) {
      const prepared = projectSupportOrder(
        combat,
        order,
        main,
        undefined,
        followUp && { actor: member.character.actor, action: followUp.action },
      );
      if (followUp && !prepared.followUpPursuit) continue;
      if (followUp && prepared.pursuit > withoutPreparation.pursuit) {
        const withoutFollowUp = order.flatMap((step) =>
          step !== visit ? [step] : followUp.before ? [followUp.before] : [],
        );
        if (
          prepared.pursuit <=
          projectSupportOrder(combat, withoutFollowUp, main).pursuit
        )
          continue;
      }
      if (
        prepared.pursuit > withoutPreparation.pursuit &&
        prefersSupportOrder(
          best,
          prepared,
          () => effects(prepared) - effects(best),
        )
      ) {
        best = prepared;
        [first] = order;
      }
    }
  }
  return first && { ...first, priority: buffPriority };
}

function hasPursuitActions(
  combat: Combat,
  { actions }: Pick<MarkDemand, "actions">,
): boolean {
  return actions.some(([actor, planned]) =>
    resolveActions(combat, planned).some((action) =>
      [
        ...actionHits(combat, actor, action),
        ...(action.hitsAfterEnd ?? []),
      ].some((hit) => hit.consumes && buildsBreakPursuit(hit)),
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
  const markPlan = allowMarkSupply
    ? markDemandPlan(combat, main, reenter)
    : undefined;
  const demand = markPlan?.plan;
  const requests = markPlan?.requests ?? [];
  const supports = combat.members.filter((member) => member !== main);
  const upcoming =
    demand &&
    planMemberActions(combat, main, reenter, {
      member: main,
      priority: 0,
      rotation: character.rotation(combat, main),
      special: combat.canUseMainSpecial() ? main.kibo.special : undefined,
      wantsSkill: false,
    });
  const recipients = [main.character.actor, main.kibo.actor];
  let activeBuffScore: number | undefined;
  const score = (
    projection: ReturnType<typeof projectSupportOrder>,
    providers: readonly Actor[],
  ) =>
    supportEffectsBeforeHit(
      combat,
      projection.actions,
      recipients,
      projection.markContext.deadline,
      providers,
    );
  const requestsBuff = upcoming
    ? (visit: Visit) => {
        const { character, kibo } = visit.member;
        const providers = [character.actor, kibo.actor];
        let base = 0;
        if (combat.active === visit.member) {
          activeBuffScore ??= score(
            projectSupportOrder(combat, [], upcoming),
            providers,
          );
          base = activeBuffScore;
        }
        const buffGain = (visits: readonly Visit[]) => {
          const prepared = projectSupportOrder(combat, visits, upcoming);
          return prepared.canAttack ? score(prepared, providers) - base : 0;
        };
        const direct = buffGain([visit]);
        if (direct > 0) return { gain: direct };
        const suppliers = missingMarkDemands(combat, visit.member, visit)
          .flatMap((request) => [...markSuppliers(combat, request)])
          .map((supply) => ({ supply, gain: buffGain([...supply, visit]) }))
          .filter(({ gain }) => gain > 0);
        if (suppliers.length)
          return {
            gain: Math.max(...suppliers.map(({ gain }) => gain)),
            suppliers: suppliers.map(({ supply }) => supply),
          };
      }
    : undefined;
  const available = supports
    .map((member) => {
      const dependencies: MarkDemand[] = [];
      const direct = requests.find((request) => {
        const visit = supportVisit(combat, member, request);
        if (!visit?.markRequirement) return false;
        if (!visit.needsMarks) return true;
        dependencies.push(request);
        return false;
      });
      const indirect =
        direct ??
        dependencies.find((request) => {
          for (const supply of markSuppliers(combat, request))
            if (supply.at(-1)?.member === member) return true;
          return false;
        });
      return supportVisit(
        combat,
        member,
        indirect ?? requests[0],
        requestsBuff,
      );
    })
    .filter((visit) => visit !== undefined)
    .sort((a, b) => a.priority - b.priority);
  const pendingVisits: Visit[] = [];
  if (upcoming) {
    const pendingRequests = pendingSupportMarkDemands(
      combat,
      combat.actionDeadline,
    ).sort((a, b) => (a.request?.at ?? Infinity) - (b.request?.at ?? Infinity));
    for (const request of pendingRequests) {
      const pendingOrder = request.request?.pendingOrder;
      if (pendingOrder === undefined) continue;
      const pendingScore = ({ actions, markContext }: SupportOrder) =>
        supportEffectsBeforeHit(
          combat,
          actions,
          recipients,
          markContext.deadline,
          undefined,
          pendingOrder,
        );
      const original = pendingScore(projectSupportOrder(combat, [], upcoming));
      for (const supply of markSuppliers(combat, request)) {
        if (pendingVisits.some(({ member }) => member === supply[0].member))
          continue;
        const prepared = projectSupportOrder(combat, supply, upcoming);
        if (
          pendingScore(prepared) > original &&
          (!duringBreak ||
            preparesMainForBreak(combat, supply, markPlan, pendingOrder))
        ) {
          pendingVisits.push({
            ...supply[0],
            priority: buffPriority,
            breakPreparation: duringBreak ? supply.slice(1) : undefined,
            pendingBuffOrder: pendingOrder,
          });
          break;
        }
      }
    }
  }
  const candidates = [
    ...new Map(
      [...available, ...pendingVisits].map((visit) => [visit.member, visit]),
    ).values(),
  ].sort((a, b) => a.priority - b.priority);
  if (duringBreak) {
    if (!markPlan) return;
    for (const visit of candidates) {
      if (visit.pendingBuffOrder !== undefined) return visit;
      if (
        !visit.buffSuppliers &&
        preparesMainForBreak(combat, [visit], markPlan)
      )
        return visit;
      for (const supply of visit.buffSuppliers ?? []) {
        const preparation = [...supply, visit];
        if (preparesMainForBreak(combat, preparation, markPlan))
          return {
            ...supply[0],
            priority: visit.priority,
            breakPreparation: preparation.slice(1),
          };
      }
    }
    return;
  }
  const visits = demand
    ? orderSupportEffects(combat, candidates, demand)
    : candidates;
  const preparation =
    demand && preparePursuit(combat, supports, visits, requests[0] ?? demand);
  const candidate = preparation ?? visits[0];
  const candidatePlan =
    candidate &&
    !candidate.buffSuppliers &&
    markDemandPlan(combat, candidate.member, false, candidate);
  const pendingRequirements = candidatePlan
    ? candidatePlan.original.requirements
    : undefined;
  const visit =
    candidate && pendingRequirements?.length
      ? { ...candidate, markRequirements: pendingRequirements }
      : candidate;
  if (visit && demand) {
    const requirements = candidatePlan ? candidatePlan.requests : [];
    if (visit.buffSuppliers || requirements.length) {
      const following = visits.filter((other) => other.member !== visit.member);
      const original = projectSupportOrder(
        combat,
        [visit, ...following],
        demand,
      );
      const suppliers =
        visit.buffSuppliers ??
        requirements.flatMap((requirement) => [
          ...markSuppliers(combat, requirement),
        ]);
      const providers = [visit.member.character.actor, visit.member.kibo.actor];
      let originalBuffScore: number | undefined;
      for (const supply of suppliers) {
        const order = [
          ...supply,
          visit,
          ...following.filter(
            (other) =>
              !supply.some((supplier) => supplier.member === other.member),
          ),
        ];
        const prepared = projectSupportOrder(
          combat,
          order,
          demand,
          visit.needsMarks,
        );
        if (
          prefersSupportOrder(
            original,
            prepared,
            () => {
              if (!visit.buffSuppliers || !upcoming) return 0;
              originalBuffScore ??= score(
                projectSupportOrder(combat, [visit, ...following], upcoming),
                providers,
              );
              return (
                score(projectSupportOrder(combat, order, upcoming), providers) -
                originalBuffScore
              );
            },
            () =>
              !visit.needsMarks ||
              (visit.markRequirement !== undefined &&
                improvesConsumption(
                  combat,
                  visit,
                  visit.markRequirement,
                  prepared,
                )),
          )
        )
          return {
            ...supply[0],
            priority: visit.priority,
          };
      }
    }
  }
  const [member] = supports;
  const selected =
    visit?.needsMarks || visit?.buffSuppliers
      ? visits.find((other) => !other.needsMarks && !other.buffSuppliers)
      : visit;
  if (selected || !reenter || requests.length || !member) return selected;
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
  markRequirement: MarkDemand | undefined,
  remaining: readonly PlannedAction[],
): boolean {
  const { actor } = member.character;
  if (!onlyGrantsMarks(actor, action)) return true;
  const actions = [[actor, action]] as const;
  if (markRequirement) {
    const projection = projectSupportOrder(combat, [], markRequirement);
    const current = projectedMarkRequest(projection, markRequirement);
    if (!current?.attack) return false;
    const demand = {
      ...markRequirement,
      consumed: current.consumed,
      missing: current.missing,
      consumption: projection.consumption,
    };
    const supplier = {
      member,
      rotation: [action],
      priority: 0,
      wantsSkill: false,
    };
    if (improvesConsumption(combat, supplier, demand)) return true;
    if (!remaining.length) return false;
    const consumedWith = (rotation: readonly PlannedAction[]) => {
      const next = projectedMarkRequest(
        projectSupportOrder(combat, [{ ...supplier, rotation }], demand),
        demand,
      );
      return next?.consumed ?? 0;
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
  visits: readonly Visit[],
  markPlan = markDemandPlan(combat, combat.main),
  pendingOrder?: number,
): boolean {
  if (!markPlan) return false;
  const { plan: demand, original, requests } = markPlan;
  const prepared = projectSupportOrder(
    combat,
    visits,
    demand,
    !!requests.length,
  );
  const { actor, ultimate } = combat.main.character;
  const breakEnd = combat.breakDamageEnd;
  const inTime =
    prepared.canAttack &&
    (prepared.ultimateAt !== undefined && ultimate
      ? combat.actionFitsDuringBreak(
          actor,
          ultimate,
          prepared.ultimateAt,
          breakEnd,
          prepared.markContext.deadline,
        )
      : prepared.firstAttack < breakEnd);
  if (!inTime) return false;
  const effects = ({ actions, markContext }: typeof prepared) =>
    supportEffectsBeforeHit(
      combat,
      actions,
      [actor],
      Math.min(markContext.deadline, breakEnd - 1),
      undefined,
      pendingOrder,
    );
  return prefersSupportOrder(
    original,
    prepared,
    () => effects(prepared) - effects(original),
    () =>
      requests.some((request) =>
        visits.some((visit) =>
          improvesConsumption(combat, visit, request, prepared),
        ),
      ),
  );
}

function pendingMarkRequirements(
  combat: Combat,
  member: Member,
  visit?: Visit,
) {
  if (
    combat.isEnemyBroken ||
    !combat
      .pendingMarkEffects(combat.actionDeadline)
      .some(({ grantsMarks }) => grantsMarks === "repeatLast")
  )
    return;
  return markDemandPlan(combat, member, false, visit)?.original.requirements;
}

function performRotation(
  combat: Combat,
  member: Member,
  rotation: () => readonly PlannedAction[],
  {
    markRequirement,
    prioritizeRotation = false,
    priority = Infinity,
    special,
    markRequirements,
    breakPreparation,
    breakPendingBuff,
  }: {
    markRequirement?: MarkDemand;
    prioritizeRotation?: boolean;
    priority?: number;
    special?: RotationSpecial;
    markRequirements?: readonly MarkRequest[];
    breakPreparation?: readonly Visit[];
    breakPendingBuff?: number;
  } = {},
): void {
  const { actor } = member.character;
  let remaining: readonly PlannedAction[] | undefined;
  let followUpDeadline: number | undefined;
  let previous: Action | undefined;
  let finalJointAction = false;
  let finalJointFollowUps = false;
  let specialHoldUntil: number | undefined;
  let heldAction: { action: Action; until: number } | undefined;
  while (combat.time < combat.actionDeadline) {
    if (special && markRequirements)
      specialHoldUntil ??= pendingMarkConflict(
        combat,
        member.kibo.actor,
        member.kibo.special,
        markRequirements,
      );
    const specialBlockedUntil =
      special &&
      specialHoldUntil !== undefined &&
      combat.time < specialHoldUntil
        ? specialHoldUntil
        : undefined;
    if (
      special &&
      specialHoldUntil !== undefined &&
      member !== combat.main &&
      prioritizeMainDuringBreak(combat) &&
      (specialBlockedUntil !== undefined ||
        !preparesMainForBreak(
          combat,
          [
            {
              member,
              special: member.kibo.special,
              priority: special.priority,
              wantsSkill: false,
            },
            ...(breakPreparation ?? []),
          ],
          undefined,
          breakPendingBuff,
        ))
    ) {
      special = undefined;
      continue;
    }
    if (special && specialBlockedUntil === undefined) {
      const input = nextInput(
        combat,
        undefined,
        { kind: "special", priority: special.priority },
        false,
      );
      if (input.kind === "joint") {
        performJointInput(combat, input.joint);
        continue;
      }
      if (member !== combat.main || combat.canUseMainSpecial())
        performSpecial(
          combat,
          member,
          remaining ? remaining[0] : special.next,
          special.priority,
        );
      if (special.afterUse) {
        markRequirement = special.afterUse();
        remaining = undefined;
      }
      special = undefined;
      continue;
    }
    if (remaining?.length === 0) {
      if (specialBlockedUntil) {
        waitForInput(combat, priority, specialBlockedUntil);
        continue;
      }
      if (priority < jointPriority && !combat.inputReady()) {
        combat.wait();
        continue;
      }
      return;
    }
    if (member === combat.main) {
      const selected = combat.takeFinalJointRotation();
      if (selected) {
        remaining = selected.inputs;
        previous = selected.protectedAfter;
        finalJointFollowUps = previous !== undefined;
        finalJointAction = true;
        followUpDeadline = undefined;
      }
    }
    if (!combat.inputReady({ category: "星響スキル" })) {
      waitForInput(combat, priority, specialBlockedUntil);
      continue;
    }
    const [planned, ...rest] = remaining ?? rotation();
    if (!planned) {
      if (specialBlockedUntil) {
        waitForInput(combat, priority, specialBlockedUntil);
        continue;
      }
      return;
    }
    const [action, ...followUps] = resolveActions(combat, planned);
    const nextInputs = [...followUps, ...rest];
    if (
      member !== combat.main &&
      prioritizeMainDuringBreak(combat) &&
      !(
        action &&
        preparesMainForBreak(
          combat,
          [
            {
              member,
              rotation: breakPreparation ? [action, ...nextInputs] : [action],
              priority: 0,
              wantsSkill: false,
            },
            ...(breakPreparation ?? []),
          ],
          undefined,
          breakPendingBuff,
        )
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
    if (finalJointFollowUps && (!isFollowUp || !ready)) {
      remaining = undefined;
      previous = undefined;
      followUpDeadline = undefined;
      finalJointFollowUps = false;
      finalJointAction = false;
      continue;
    }
    const deadline =
      main && action?.holdForBreak
        ? (followUpDeadline ?? combat.time + maxFollowUpWait)
        : undefined;
    const holdForBreak =
      action &&
      ready &&
      deadline !== undefined &&
      combat.shouldHoldForBreak(actor, action, deadline - combat.time);
    const maySwitch =
      main &&
      !markRequirement &&
      !finalJointAction &&
      !(prioritizeRotation && combat.breakTimeRemaining) &&
      (followUpDeadline === undefined || isFollowUp) &&
      !(isFollowUp && ready && !holdForBreak) &&
      !(action?.holdForBreak && combat.readyDuringBreak(actor, action));
    const support =
      maySwitch && combat.inputReady()
        ? nextSupport(combat, remaining === undefined)
        : undefined;
    const input = nextInput(
      combat,
      support,
      { kind: "rotation", priority },
      combat.inputReady() && (!main || maySwitch),
    );
    if (input.kind === "support") return;
    if (input.kind === "joint") {
      if (input.joint.member !== member) return;
      performJointInput(combat, input.joint);
      continue;
    }
    if (
      action &&
      ready &&
      (main ||
        useSupportAction(combat, member, action, markRequirement, nextInputs))
    ) {
      if (!combat.inputReady(action)) {
        combat.wait(specialBlockedUntil);
        continue;
      }
      if (heldAction?.action !== action) {
        const until =
          markRequirements &&
          pendingMarkConflict(combat, actor, action, markRequirements);
        heldAction = until === undefined ? undefined : { action, until };
      }
      if (heldAction && combat.time < heldAction.until) {
        waitForInput(combat, priority, heldAction.until);
        continue;
      }
      if (holdForBreak) {
        followUpDeadline = deadline;
        combat.wait(deadline);
        continue;
      }
      combat.startAction(member, action, nextInputs);
      heldAction = undefined;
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
    const before = combat.time;
    const beforeActions = combat.timeline.length;
    const ready = combat.inputReady();
    const input = nextInput(
      combat,
      ready && !combat.mainHasFinalJointRotation
        ? nextSupport(combat)
        : undefined,
    );
    if (input.kind === "joint" && input.joint.member === combat.active) {
      performJointInput(combat, input.joint);
    } else if (!ready) {
      combat.wait();
    } else if (input.kind === "support") {
      const { visit: support } = input;
      const { member } = support;
      combat.clearJointHandoff();
      combat.switchTo(member, { waitForEffects: false });
      let visit: Visit | undefined = support;
      const rotation = () =>
        visit?.rotation ??
        (visit?.wantsSkill
          ? [member.character.kiboTrigger ?? member.character.normalAttack]
          : []);
      performRotation(combat, member, rotation, {
        breakPreparation: support.breakPreparation,
        breakPendingBuff: support.pendingBuffOrder,
        markRequirement: support.markRequirement,
        markRequirements:
          support.markRequirements ??
          pendingMarkRequirements(combat, member, support),
        priority:
          support.priority < jointPriority ? support.priority : Infinity,
        special: support.special
          ? {
              priority: support.priority,
              next: support.rotation?.[0],
              afterUse: support.rotation
                ? undefined
                : () => {
                    visit = supportVisit(
                      combat,
                      member,
                      support.markRequirement ??
                        missingMarkDemands(combat, combat.main)[0],
                    );
                    return support.markRequirement ?? visit?.markRequirement;
                  },
            }
          : undefined,
      });
    } else {
      const main = combat.main;
      const prioritizeRotation =
        combat.active !== main && prioritizeMainDuringBreak(combat);
      if (input.kind === "joint" && input.joint.handoff)
        combat.holdJointAttack(input.joint.handoff);
      combat.switchTo(main, { waitForEffects: false });
      const { actor } = main.character;
      performRotation(
        combat,
        main,
        () => main.character.rotation(combat, main),
        {
          prioritizeRotation,
          markRequirements: pendingMarkRequirements(combat, main),
          special: combat.canUseMainSpecial()
            ? {
                priority: Infinity,
                next:
                  main.kibo.resonanceInputAfterSpecial?.[actor.id] !== undefined
                    ? main.character.rotation(combat, main)[0]
                    : undefined,
              }
            : undefined,
        },
      );
    }
    if (combat.time === before && combat.timeline.length === beforeActions)
      combat.wait();
  }
  return combat.result();
}
