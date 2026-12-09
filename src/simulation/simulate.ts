import {
  breakPursuitLimit,
  buildsBreakPursuit,
  Combat,
  type JointAttackInput,
  kiboSpecialInput,
  second,
  usesSkillInput,
} from "./combat.ts";
import { actionHits, actionHitsAfterEnd, firstHitTime } from "./hits.ts";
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
  preservesSupportCoverage,
  projectSupportEffects,
  type SupportEffectCoverage,
  supportEffectsBeforeHit,
  supportEntry,
} from "./support-effects.ts";
import type { BattleClock } from "./timing.ts";
import {
  type Action,
  type Actor,
  elements,
  type Hit,
  jointAttackCategory,
  type Marks,
  type Member,
  type PlannedAction,
  type Result,
  type Scenario,
  type TimedAction,
} from "./types.ts";

import {
  type InputChoice,
  type SimulationOptions,
  sameInput,
} from "./validation.ts";

type InputCandidate = {
  choice: InputChoice;
  run: (combat: Combat) => void;
  rejection?: string;
};

export type BranchSearchOptions = {
  alternatives: (
    combat: Readonly<Combat>,
    automatic: InputChoice,
  ) => readonly InputChoice[] | undefined;
  score?: (combat: Readonly<Combat>) => number;
  maxDepth?: number;
  maxCandidates?: number;
};

type InputDecision = {
  automatic: InputChoice;
  reason: string;
  nextAction?: Action;
  inputs?: readonly InputCandidate[];
};

const branchDecisions = new WeakMap<
  Combat,
  (decision: InputDecision) => void
>();

function actionChoice(member: Member, action: Action): InputChoice {
  return {
    kind: "action",
    actorId: member.character.actor.id,
    actionId: action.id,
  };
}

const jointChoice = { kind: "joint" } as const;
const specialChoice = { kind: "special" } as const;

function candidates(
  combat: Combat,
  nextAction: Action | undefined,
): InputCandidate[] {
  const active = combat.active;
  const inputs: InputCandidate[] = combat.members
    .filter((member) => member !== active)
    .map((member) => ({
      choice: { kind: "switch", memberId: member.character.actor.id },
      rejection: combat.inputReady()
        ? undefined
        : `Switch input locked until ${combat.inputReadyAt()} ms`,
      run: (combat) => {
        combat.clearJointHandoff();
        combat.switchTo(member, { waitForEffects: false });
      },
    }));
  inputs.push({ choice: { kind: "wait" }, run: (combat) => combat.wait() });
  if (!active) return inputs;

  const { character, kibo } = active;
  const { actor, normalAttack, ultimate, resonance, chargedAttack } = character;
  const selected = new Map<
    string,
    { action: Action; following: readonly Action[] }
  >();
  if (nextAction)
    selected.set(nextAction.id, { action: nextAction, following: [] });
  const newNormal =
    nextAction?.category === "通常攻撃" ? undefined : normalAttack;
  for (const planned of [newNormal, resonance, ultimate, chargedAttack]) {
    if (!planned) continue;
    const [action, ...following] = resolveActions(combat, planned);
    if (action && !selected.has(action.id))
      selected.set(action.id, { action, following });
  }
  for (const { action, following } of selected.values())
    inputs.push({
      choice: actionChoice(active, action),
      rejection: combat.inputRejection(actor, action),
      run: (combat) => combat.startAction(active, action, following),
    });

  inputs.push({
    choice: specialChoice,
    rejection: active.disabledKibo
      ? "The active member has no Kibo"
      : combat.actionRejection(kibo.actor, kibo.special),
    run: (combat) => {
      const next =
        kibo.resonanceInputAfterSpecial?.[actor.id] !== undefined
          ? character.rotation(combat, active)[0]
          : undefined;
      combat.startKiboSpecial(active, next);
    },
  });
  const joint = combat.availableJointAttack();
  const rejection =
    joint?.member !== active
      ? "The active member has no available Star Link attack"
      : joint.readyAt > combat.time
        ? `Star Link cooldown until ${joint.readyAt} ms`
        : undefined;
  inputs.push({
    choice: jointChoice,
    rejection,
    run: (combat) => {
      if (joint) combat.startJointAttack(joint);
    },
  });
  return inputs;
}

type InputOutcome = "automatic" | "replaced" | "waited";

function runInput(
  combat: Combat,
  decision: InputDecision,
  run: () => void,
  alternate?: InputCandidate,
): void {
  const { trace } = combat;
  if (trace) {
    const { automatic, reason, inputs = [] } = decision;
    const id = trace.decisions.length + 1;
    const available = inputs
      .filter(({ rejection }) => !rejection)
      .map(({ choice }) => choice);
    if (!available.some((choice) => sameInput(choice, automatic)))
      available.push(automatic);
    trace.decisions.push({
      id,
      ...combat.traceDecisionState(),
      selected: alternate?.choice ?? automatic,
      automatic,
      reason,
      available,
      blocked: inputs.flatMap(({ choice, rejection }) =>
        rejection && !sameInput(automatic, choice)
          ? [{ input: choice, reason: rejection }]
          : [],
      ),
    });
    combat.withInput(id, run);
  } else {
    run();
  }
  if (alternate?.choice.kind === "special")
    waitAfterSpecial(combat, combat.specialResumeAt, Infinity);
}

function decide(
  combat: Combat,
  automatic: InputChoice,
  reason: string,
  run: () => void,
  nextAction?: Action,
): InputOutcome {
  const { trace } = combat;
  const search = branchDecisions.get(combat);
  if (!trace) {
    search?.({ automatic, reason, nextAction });
    run();
    return "automatic";
  }
  const id = trace.decisions.length + 1;
  const inputs = candidates(combat, nextAction);
  const decision = { automatic, reason, inputs };
  const request = trace.intervention?.request;
  let alternate: InputCandidate | undefined;
  if (request?.decision === id) {
    const candidate = inputs.find(({ choice }) =>
      sameInput(choice, request.input),
    );
    const rejection =
      request.expectedActiveMemberId !== undefined &&
      request.expectedActiveMemberId !== combat.active?.character.actor.id
        ? "The active member did not match the expected decision"
        : request.expected && !sameInput(request.expected, automatic)
          ? "The automatic input did not match the expected decision"
          : sameInput(request.input, automatic)
            ? undefined
            : (candidate?.rejection ??
              (!candidate
                ? "Input is unavailable to the active member in this state"
                : undefined));
    trace.intervention = {
      request,
      status: rejection ? "rejected" : "applied",
      reason: rejection,
    };
    if (!rejection && !sameInput(request.input, automatic))
      alternate = candidate;
  } else {
    search?.(decision);
  }
  runInput(
    combat,
    decision,
    alternate ? () => alternate.run(combat) : run,
    alternate,
  );
  if (!alternate) return "automatic";
  return alternate.choice.kind === "wait" ? "waited" : "replaced";
}

type Visit = {
  member: Member;
  priority: number;
  special?: Action;
  rotation?: readonly PlannedAction[];
  markRequirement?: MarkDemand;
  markRequirements?: readonly MarkRequest[];
  needsMarks?: boolean;
  buffSuppliers?: readonly MarkSupply[];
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

function performJointInput(
  combat: Combat,
  joint: JointAttackInput,
  nextAction?: Action,
): InputOutcome {
  if (joint.readyAt > combat.time) {
    if (joint.handoff) combat.holdJointAttack(joint.handoff);
    combat.wait(joint.readyAt);
    return "automatic";
  }
  if (joint.member !== combat.active) return "automatic";
  return decide(
    combat,
    jointChoice,
    joint.handoff
      ? "Planned Star Link handoff is ready"
      : "Star Link is ready and takes priority",
    () => {
      if (joint.handoff) combat.holdJointAttack(joint.handoff);
      combat.startJointAttack(joint);
    },
    nextAction,
  );
}

function immediateJointActions(combat: Combat): TimedAction[] {
  const joint = combat.nextJointAttack();
  if (!joint || joint.member !== combat.active || joint.readyAt > combat.time)
    return [];
  const { member } = joint;
  const { character, kibo } = member;
  const actions: TimedAction[] = [];
  const add = (actor: Actor, name: string, hit: Omit<Hit, "at">) => {
    actions.push([
      actor,
      {
        id: jointAttackCategory,
        name,
        category: jointAttackCategory,
        hits: [{ ...hit, at: 0 }],
      },
      0,
      false,
      false,
      member,
    ]);
  };
  if (character.jointAttack)
    add(character.actor, jointAttackCategory, character.jointAttack);
  if (kibo.jointAttack)
    add(kibo.actor, kibo.jointAttack.name, kibo.jointAttack.hit);
  return actions;
}

function waitForInput(
  combat: Combat,
  priority: number,
  until = combat.actionDeadline,
): boolean {
  const input = nextInput(
    combat,
    undefined,
    { kind: "rotation", priority },
    false,
  );
  if (input.kind === "joint" && input.joint.readyAt <= until)
    return performJointInput(combat, input.joint) === "replaced";
  combat.wait(until);
  return false;
}

function performSpecial(
  combat: Combat,
  member: Member,
  next: PlannedAction | undefined,
  priority: number,
): InputOutcome {
  if (combat.trace && !combat.canStartKiboSpecial(member)) return "automatic";
  let resumeAt = combat.time;
  const outcome = decide(
    combat,
    specialChoice,
    "Kibo special is ready and fits the rotation",
    () => {
      resumeAt = combat.startKiboSpecial(member, next);
    },
  );
  if (outcome !== "automatic") return outcome;
  return waitAfterSpecial(combat, resumeAt, priority)
    ? "replaced"
    : "automatic";
}

function waitAfterSpecial(
  combat: Combat,
  resumeAt: number,
  priority: number,
): boolean {
  while (combat.time < Math.min(resumeAt, combat.actionDeadline)) {
    if (waitForInput(combat, priority, resumeAt)) return true;
  }
  return false;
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
  if (special && !recipient.disabledKibo)
    actions.unshift([recipient.kibo.actor, special]);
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
  const kiboPlan = member.disabledKibo
    ? undefined
    : kibo.planSupport?.(combat, member);
  const canTriggerSupport =
    !member.disabledKibo &&
    (kiboPlan?.triggerSkill ?? Boolean(kibo.actor.damageSupportEffects));
  const kiboRequestsFieldTime = kiboPlan?.special === "requestFieldTime";
  const readySpecial =
    !member.disabledKibo && combat.ready(kibo.actor, kibo.special)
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
        ...actionHitsAfterEnd(combat, actor, action),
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
  { startAt = combat.time, waitForReservedMarks = true } = {},
) {
  const actions: TimedAction[] = [];
  const kiboTriggerCasts = new Map<Visit, number[]>();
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
  let time = startAt;
  let waitedForMarks = false;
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
    clock,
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
    clock.applyAction(time, combat.clockAction(actor, action));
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
    const delays = combat.motionInputs(actor, action, hits);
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
    if (member.disabledKibo) return;
    if (waitForReservedMarks && markRequirements?.length) {
      const until = pendingMarkConflict(
        combat,
        member.kibo.actor,
        special,
        markRequirements,
        { actions, at: time, recipient: member },
      );
      if (until !== undefined) {
        time = until;
        waitedForMarks = true;
      }
    }
    if (!scheduleAction(member.kibo.actor, special, mainAction, false, member))
      return;
    const timing = kiboSpecialInput(
      member,
      next,
      time,
      skill,
      attack,
      combat.timingOverride(member.kibo.actor, special),
    );
    time = timing.resumeAt;
    skill = timing.skill;
    attack = timing.attack;
    resonance = timing.resonance ?? resonance;
  }
  for (const visit of visits) {
    const { member, rotation, special, wantsSkill, markRequirements } = visit;
    enter(member);
    if (special)
      useSpecial(member, special, rotation?.[0], false, markRequirements);
    const { actor, kiboTrigger, normalAttack } = member.character;
    const planned =
      rotation ?? (wantsSkill ? [kiboTrigger ?? normalAttack] : []);
    const triggerCasts: number[] | undefined =
      wantsSkill && !rotation ? [] : undefined;
    for (const step of planned)
      for (const action of resolvePlanned(step)) {
        if (!combat.ready(actor, action)) continue;
        const index = actions.length;
        if (cast(actor, action)) triggerCasts?.push(index);
      }
    if (triggerCasts?.length) kiboTriggerCasts.set(visit, triggerCasts);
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
    (member !== combat.main ||
      combat.canUseMainSpecial(time, skill, undefined, clock)) &&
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
  const projected = {
    pursuit: Math.min(breakPursuitLimit, combat.pursuitStacks + pursuitGain),
    followUpPursuit,
    canAttack: firstAttack <= clock.deadline,
    clock,
    markContext,
    ultimateAt,
    consumption,
    requests,
    requirements,
    actions,
    kiboTriggerCasts,
    firstAttack: pursuitThrough,
  };
  if (!waitedForMarks) return projected;
  const immediate: typeof projected = projectSupportOrder(
    combat,
    visits,
    main,
    allRequests,
    pursuitFollowUp,
    { startAt, waitForReservedMarks: false },
  );
  return preservesAttackTiming(combat, recipient, immediate, projected)
    ? projected
    : immediate;
}

type AttackTiming = {
  actions: readonly TimedAction[];
  canAttack: boolean;
  clock: BattleClock;
  firstAttack: number;
  markContext: { deadline: number };
  ultimateAt?: number;
};

function preservesAttackTiming(
  combat: Combat,
  member: Member,
  immediate: AttackTiming,
  delayed: AttackTiming,
): boolean {
  if (immediate.canAttack && !delayed.canAttack) return false;
  const { actor, ultimate } = member.character;
  if (combat.time < combat.breakDamageEnd) {
    const fits = (projection: typeof immediate) => {
      const breakEnd = combat.breakDamageEndAt(projection.clock);
      return projection.ultimateAt !== undefined && ultimate
        ? combat.actionFitsDuringBreak(
            actor,
            ultimate,
            projection.ultimateAt,
            breakEnd,
            projection.markContext.deadline,
            projection.clock,
          )
        : projection.firstAttack < breakEnd;
    };
    if (fits(immediate) && !fits(delayed)) return false;
  }
  return preservesSupportCoverage(
    combat,
    immediate.actions,
    delayed.actions,
    [actor],
    immediate.markContext.deadline,
    delayed.markContext.deadline,
  );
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
  const recipients = [
    main.recipient,
    ...visits.map(({ member }) => member),
  ].map(({ character: { actor } }) => actor);
  const effects = ({ actions, markContext }: typeof original) =>
    supportEffectsBeforeHit(
      combat,
      actions,
      recipients,
      markContext.deadline,
      providers,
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
  const original = visits.length
    ? projectSupportOrder(combat, visits, main)
    : withoutPreparation;
  let best = original;
  let bestScore: number | undefined;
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
      if (prepared.pursuit <= withoutPreparation.pursuit) continue;
      if (followUp) {
        if (!prepared.followUpPursuit) continue;
        const withoutFollowUp = order.flatMap((step) =>
          step !== visit ? [step] : followUp.before ? [followUp.before] : [],
        );
        if (
          prepared.pursuit <=
          projectSupportOrder(combat, withoutFollowUp, main).pursuit
        )
          continue;
      }
      let preparedScore: number | undefined;
      if (
        prefersSupportOrder(best, prepared, () => {
          preparedScore = effects(prepared);
          bestScore ??= effects(best);
          return preparedScore - bestScore;
        })
      ) {
        best = prepared;
        bestScore = preparedScore;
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
        ...actionHitsAfterEnd(combat, actor, action),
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
  const effects = (projection: ReturnType<typeof projectSupportOrder>) =>
    projectSupportEffects(
      combat,
      projection.actions,
      recipients,
      projection.markContext.deadline,
    );
  let reference: SupportEffectCoverage | undefined;
  const supportScore = (visit: Visit, visits: readonly Visit[]) => {
    if (!upcoming) return 0;
    const prepared = projectSupportOrder(combat, visits, upcoming);
    if (!prepared.canAttack) return 0;
    if (!reference) {
      const baseline = projectSupportOrder(combat, [], upcoming);
      reference = effects({
        ...baseline,
        actions: [...immediateJointActions(combat), ...baseline.actions],
      }).covers;
    }
    const { character, kibo } = visit.member;
    const providers = [character.actor, kibo.actor];
    if (!visit.wantsSkill || visit.rotation)
      return effects(prepared).score(providers, reference);

    const casts = prepared.kiboTriggerCasts.get(visit);
    if (!casts) return 0;
    const withoutTrigger = projectSupportOrder(
      combat,
      visits.map((step) =>
        step === visit ? { ...step, wantsSkill: false } : step,
      ),
      upcoming,
    );
    return effects(prepared).score(providers, reference, {
      casts,
      withoutTrigger: effects(withoutTrigger).covers,
    });
  };
  const requestsBuff = upcoming
    ? (visit: Visit) => {
        const direct = supportScore(visit, [visit]);
        if (direct > 0) return { gain: direct };
        const suppliers = missingMarkDemands(combat, visit.member, visit)
          .flatMap((request) => [...markSuppliers(combat, request)])
          .map((supply) => ({
            supply,
            gain: supportScore(visit, [...supply, visit]),
          }))
          .filter(({ gain }) => gain > 0);
        if (suppliers.length)
          return {
            gain: Math.max(...suppliers.map(({ gain }) => gain)),
            suppliers: suppliers.map(({ supply }) => supply),
          };
      }
    : undefined;
  const candidates = supports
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
  if (duringBreak) {
    if (!markPlan) return;
    return candidates.find(
      (visit) =>
        !visit.buffSuppliers && preparesMainForBreak(combat, visit, markPlan),
    );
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
              originalBuffScore ??= supportScore(visit, [visit, ...following]);
              return supportScore(visit, order) - originalBuffScore;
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
  visit: Visit,
  markPlan = markDemandPlan(combat, combat.main),
): boolean {
  if (!markPlan) return false;
  const { plan: demand, original, requests } = markPlan;
  const prepared = projectSupportOrder(
    combat,
    [visit],
    demand,
    !!requests.length,
  );
  const { actor, ultimate } = combat.main.character;
  const breakEnd = combat.breakDamageEndAt(prepared.clock);
  const inTime =
    prepared.canAttack &&
    (prepared.ultimateAt !== undefined && ultimate
      ? combat.actionFitsDuringBreak(
          actor,
          ultimate,
          prepared.ultimateAt,
          breakEnd,
          prepared.markContext.deadline,
          prepared.clock,
        )
      : prepared.firstAttack < breakEnd);
  if (!inTime) return false;
  const effects = ({ actions, clock, markContext }: typeof prepared) =>
    supportEffectsBeforeHit(
      combat,
      actions,
      [actor],
      Math.min(markContext.deadline, combat.breakDamageEndAt(clock) - 1),
      [visit.member.character.actor, visit.member.kibo.actor],
    );
  return prefersSupportOrder(
    original,
    prepared,
    () => effects(prepared) - effects(original),
    () =>
      requests.some((request) =>
        improvesConsumption(combat, visit, request, prepared),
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

function markReservationWait(
  combat: Combat,
  member: Member,
  action: Action,
  requests: readonly MarkRequest[],
  following: readonly PlannedAction[],
) {
  const isSpecial = action === member.kibo.special;
  const { actor } = member.character;
  const source = isSpecial ? member.kibo.actor : actor;
  const until = pendingMarkConflict(combat, source, action, requests);
  if (until === undefined) return;
  const rotation = isSpecial ? following : [action, ...following];
  const visits =
    member === combat.main
      ? []
      : [
          {
            member,
            rotation,
            special: isSpecial ? action : undefined,
            priority: 0,
            wantsSkill: false,
          },
        ];
  const plan =
    member === combat.main
      ? {
          recipient: member,
          actions: [
            ...(isSpecial ? ([[source, action]] as const) : []),
            ...rotation.map((step) => [actor, step] as const),
          ],
        }
      : planMemberActions(combat, combat.main);
  if (!plan) return until;
  const immediate = projectSupportOrder(combat, visits, plan);
  const delayed = projectSupportOrder(combat, visits, plan, false, undefined, {
    startAt: until,
  });
  return preservesAttackTiming(combat, plan.recipient, immediate, delayed)
    ? until
    : undefined;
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
  }: {
    markRequirement?: MarkDemand;
    prioritizeRotation?: boolean;
    priority?: number;
    special?: RotationSpecial;
    markRequirements?: readonly MarkRequest[];
  } = {},
): void {
  const { actor } = member.character;
  let remaining: readonly PlannedAction[] | undefined;
  let followUpDeadline: number | undefined;
  let previous: Action | undefined;
  let finalJointFollowUps = false;
  let specialHoldUntil: number | undefined;
  let heldAction: { action: Action; until: number } | undefined;
  while (combat.time < combat.actionDeadline) {
    if (member === combat.main) {
      const following = combat.takeFinalJointRotation();
      if (following !== undefined) {
        remaining = following?.inputs;
        previous = following?.protectedAfter;
        finalJointFollowUps = following !== null;
        followUpDeadline = undefined;
        specialHoldUntil = undefined;
        heldAction = undefined;
      }
    }
    if (special && markRequirements)
      specialHoldUntil ??= markReservationWait(
        combat,
        member,
        member.kibo.special,
        markRequirements,
        remaining ?? rotation(),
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
        !preparesMainForBreak(combat, {
          member,
          rotation: remaining ?? rotation(),
          special: member.kibo.special,
          priority: special.priority,
          wantsSkill: false,
        }))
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
        if (performJointInput(combat, input.joint) === "replaced") return;
        continue;
      }
      if (member !== combat.main || combat.canUseMainSpecial()) {
        const outcome = performSpecial(
          combat,
          member,
          remaining ? remaining[0] : special.next,
          special.priority,
        );
        if (outcome === "replaced") return;
        if (outcome === "waited") continue;
      }
      if (special.afterUse) {
        markRequirement = special.afterUse();
        remaining = undefined;
      }
      special = undefined;
      continue;
    }
    if (remaining?.length === 0) {
      if (specialBlockedUntil) {
        if (waitForInput(combat, priority, specialBlockedUntil)) return;
        continue;
      }
      if (priority < jointPriority && !combat.inputReady()) {
        combat.wait();
        continue;
      }
      return;
    }
    if (!combat.inputReady({ category: "星響スキル" })) {
      if (waitForInput(combat, priority, specialBlockedUntil)) return;
      continue;
    }
    const [planned, ...rest] = remaining ?? rotation();
    if (!planned) {
      if (specialBlockedUntil) {
        if (waitForInput(combat, priority, specialBlockedUntil)) return;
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
        preparesMainForBreak(combat, {
          member,
          rotation: [action, ...nextInputs],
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
    if (finalJointFollowUps && (!isFollowUp || !ready)) {
      remaining = undefined;
      previous = undefined;
      followUpDeadline = undefined;
      finalJointFollowUps = false;
      specialHoldUntil = undefined;
      heldAction = undefined;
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
      if (performJointInput(combat, input.joint, action) === "replaced") return;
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
          markReservationWait(
            combat,
            member,
            action,
            markRequirements,
            nextInputs,
          );
        heldAction = until === undefined ? undefined : { action, until };
      }
      if (heldAction && combat.time < heldAction.until) {
        if (waitForInput(combat, priority, heldAction.until)) return;
        continue;
      }
      if (holdForBreak) {
        followUpDeadline = deadline;
        combat.wait(deadline);
        continue;
      }
      const outcome = decide(
        combat,
        actionChoice(member, action),
        isFollowUp
          ? "Protected follow-up is ready"
          : markRequirement
            ? "Support rotation supplies requested marks"
            : main
              ? "Main rotation action is ready"
              : "Support rotation action is ready",
        () => combat.startAction(member, action, nextInputs),
        action,
      );
      if (outcome === "replaced") return;
      if (outcome === "waited") continue;
      heldAction = undefined;
      previous = action;
    } else {
      previous = undefined;
    }
    remaining = nextInputs;
    followUpDeadline = undefined;
  }
}

function runBattle(combat: Combat): void {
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
      if (member === combat.active) combat.clearJointHandoff();
      else if (
        decide(
          combat,
          { kind: "switch", memberId: member.character.actor.id },
          support.buffSuppliers
            ? "Switch to maintain support effects"
            : support.markRequirement
              ? "Switch to prepare requested marks"
              : "Selected support visit takes priority",
          () => {
            combat.clearJointHandoff();
            combat.switchTo(member, { waitForEffects: false });
          },
        ) !== "automatic"
      )
        continue;
      let visit: Visit | undefined = support;
      const rotation = () =>
        visit?.rotation ??
        (visit?.wantsSkill
          ? [member.character.kiboTrigger ?? member.character.normalAttack]
          : []);
      performRotation(combat, member, rotation, {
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
      const handoff = input.kind === "joint" ? input.joint.handoff : undefined;
      if (combat.active !== main) {
        if (
          decide(
            combat,
            { kind: "switch", memberId: main.character.actor.id },
            handoff
              ? "Switch for the planned Star Link handoff"
              : prioritizeRotation
                ? "Return to the main rotation for Break"
                : "The main rotation takes priority",
            () => {
              if (handoff) combat.holdJointAttack(handoff);
              combat.switchTo(main, { waitForEffects: false });
            },
          ) !== "automatic"
        )
          continue;
      } else if (handoff) combat.holdJointAttack(handoff);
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
}

export function simulate(
  scenario: Scenario,
  options?: SimulationOptions & { branchSearch?: BranchSearchOptions },
): Result {
  const combat = new Combat(scenario, options);
  const search = options?.branchSearch;
  if (!search) {
    runBattle(combat);
    return combat.result();
  }

  const {
    alternatives: chooseAlternatives,
    maxDepth = 3,
    maxCandidates = 14,
    score = (state) => state.totalDamage,
  } = search;
  if (
    !Number.isSafeInteger(maxDepth) ||
    maxDepth < 0 ||
    !Number.isSafeInteger(maxCandidates) ||
    maxCandidates < 0
  )
    throw new RangeError("Branch search limits must be nonnegative integers");

  let evaluatedCandidates = 0;
  let limitReached = false;
  type Evaluation = { combat: Combat; score: number };

  function evaluate(
    state: Combat,
    depth: number,
    budget: number,
    firstInput?: () => void,
  ): Evaluation {
    let bestAlternative: Evaluation | undefined;
    branchDecisions.set(state, (decision) => {
      const { automatic, nextAction } = decision;
      const requested = chooseAlternatives(state, automatic);
      if (!requested?.length) return;
      const inputs = decision.inputs ?? candidates(state, nextAction);
      const alternatives = inputs.filter(
        ({ choice, rejection }) =>
          !rejection &&
          !sameInput(choice, automatic) &&
          requested.some((input) => sameInput(input, choice)),
      );
      if (!alternatives.length) return;
      const count = alternatives.length + 1;
      if (depth >= maxDepth || count > budget) {
        limitReached = true;
        branchDecisions.delete(state);
        return;
      }
      depth++;
      budget = Math.floor((budget - count) / count);
      evaluatedCandidates += count;
      let bestAtDecision: Evaluation | undefined;
      for (const alternative of alternatives) {
        const branch = state.fork();
        const candidate = evaluate(branch, depth, budget, () =>
          runInput(
            branch,
            { ...decision, inputs },
            () => alternative.run(branch),
            alternative,
          ),
        );
        if (!bestAtDecision || candidate.score > bestAtDecision.score)
          bestAtDecision = candidate;
      }
      if (
        bestAtDecision &&
        (!bestAlternative || bestAtDecision.score >= bestAlternative.score)
      )
        bestAlternative = bestAtDecision;
    });
    try {
      firstInput?.();
      runBattle(state);
    } finally {
      branchDecisions.delete(state);
    }
    const ordinary = { combat: state, score: score(state) };
    return bestAlternative && bestAlternative.score > ordinary.score
      ? bestAlternative
      : ordinary;
  }

  const result = evaluate(combat, 0, maxCandidates).combat.result();
  return { ...result, branchSearch: { evaluatedCandidates, limitReached } };
}
