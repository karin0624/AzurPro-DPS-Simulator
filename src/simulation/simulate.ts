import {
  type AppliedBuff,
  breakPursuitLimit,
  buildsBreakPursuit,
  Combat,
  type CombatStop,
  consumedMarks,
  type JointAttackInput,
  type ObservedBuff,
  type ObservedHit,
  second,
  wantedMarks,
} from "./combat.ts";
import { actionHits, actionHitsAfterEnd } from "./hits.ts";
import { enterLookaheadMember } from "./lookahead.ts";
import {
  type MarkInput,
  markInputs,
  markRequestsForInputs,
} from "./mark-inputs.ts";
import {
  holdsAnyMarks,
  type MarkConsumption,
  type MarkDemand,
  type MarkRequest,
  type MemberPlan,
  markRequestForHit,
  markRequestFromHit,
  onlyGrantsMarks,
  pendingMarkConflict,
  resolveActions,
} from "./marks.ts";
import {
  affectsHit,
  type SupportEffectCoverage,
  supportCoverage,
} from "./support-effects.ts";
import {
  type Action,
  type Actor,
  elements,
  type Marks,
  type Member,
  type PlannedAction,
  partyTarget,
  type Result,
  type Scenario,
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
  stopWhen?: CombatStop;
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

type BuffIdentity = Pick<AppliedBuff, "id" | "target">;
type Visit = {
  member: Member;
  priority: number;
  special?: Action;
  rotation?: readonly PlannedAction[];
  markRequirement?: MarkDemand;
  markRequirements?: readonly MarkRequest[];
  needsMarks?: boolean;
  buffSuppliers?: readonly MarkSupply[];
  buffSpecialOnly?: boolean;
  supportEffect?: string;
  renewalReasons?: readonly BuffIdentity[];
  wantsSkill: boolean;
  renewal?: { rotation?: readonly PlannedAction[]; special?: Action };
};
type MarkSupply = readonly [Visit, ...Visit[]];
type BuffRequest = {
  suppliers?: readonly MarkSupply[];
  renewalReasons?: readonly BuffIdentity[];
};
type RequestBuff = (
  visit: Visit,
  specialOnly?: boolean,
) => BuffRequest | undefined;
type SupportVisitPlan = {
  member: Member;
  ordinary: Visit | undefined;
  readySpecial: Action | undefined;
  canTriggerSupport: boolean;
  supportRotation: readonly PlannedAction[] | undefined;
  candidates?: readonly Visit[];
};
type SupportPlans = {
  preferred: SupportVisitPlan;
  firstDemand?: SupportVisitPlan;
};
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
  if (support && support.priority < Math.min(jointPriority, active.priority))
    return { kind: "support", priority: support.priority, visit: support };
  if (active.priority < jointPriority) return active;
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
  while (
    !combat.stopped &&
    combat.time < Math.min(resumeAt, combat.actionDeadline)
  ) {
    if (waitForInput(combat, priority, resumeAt)) return true;
  }
  return false;
}

function visitRotation(visit: Visit): readonly PlannedAction[] {
  const { member, rotation, wantsSkill } = visit;
  return (
    rotation ??
    (wantsSkill
      ? [member.character.kiboTrigger ?? member.character.normalAttack]
      : [])
  );
}

function planMemberActions(
  combat: Combat,
  recipient: Member,
  visit = recipient === combat.main
    ? undefined
    : supportVisit(combat, recipient),
): MemberPlan | undefined {
  if (recipient !== combat.main && !visit) return;
  return {
    recipient,
    rotation: visit
      ? () => visitRotation(visit)
      : (state) => recipient.character.rotation(state, recipient),
    special: visit ? visit.special : recipient.kibo.special,
  };
}

function markDemandPlan(
  combat: Combat,
  recipient: Member,
  visit?: Visit,
  reenterVia?: Member,
) {
  const actions = planMemberActions(combat, recipient, visit);
  if (!actions) return;
  const plan = { ...actions, reenterVia };
  const original = lookAheadOrder(combat, [], plan, true);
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
            plannedRotation: original.recipientRotation,
          }) satisfies MarkDemand,
      ),
  };
}

function missingMarkDemands(
  combat: Combat,
  recipient: Member,
  visit?: Visit,
): MarkDemand[] {
  const plan = planMemberActions(combat, recipient, visit);
  if (!plan) return [];
  const { requests, plannedRotation } = markRequestsForPlan(combat, plan);
  return requests.map((request) => ({
    ...plan,
    ...request,
    request,
    plannedRotation,
  }));
}

function markRequestsForPlan(
  combat: Combat,
  plan: MemberPlan,
  omitReservedGrants = false,
) {
  const { recipient, rotation, special } = plan;
  const requirements: MarkRequest[] = [];
  const inputs = markInputs(
    combat,
    [{ member: recipient, rotation: rotation(combat), special }],
    requirements,
  );
  const { character, kibo } = recipient;
  const requests = markRequestsForInputs(combat, inputs, omitReservedGrants);
  for (const requirement of requirements) {
    const previous = requests.filter(
      ({ attack, actorId, phase }) =>
        attack?.id === requirement.attack?.id &&
        actorId === requirement.actorId &&
        phase === requirement.phase,
    ).length;
    requests.push({ ...requirement, occurrence: previous });
  }
  const missing = requests.filter(
    ({ actorId, missing }) =>
      (actorId === character.actor.id ||
        (!recipient.disabledKibo && actorId === kibo.actor.id)) &&
      Object.keys(missing).length,
  );
  const plannedRotation = inputs
    .filter(
      ({ actor, action }) =>
        actor === character.actor && action !== character.onEntry,
    )
    .map(({ action }) => action);
  return { requests: missing, plannedRotation };
}

function planSupportVisit(
  combat: Combat,
  member: Member,
  demand?: MarkDemand,
  considersBuffs = false,
): SupportVisitPlan {
  const { character, kibo } = member;
  const missing =
    demand && Object.keys(demand.missing).length ? demand.missing : undefined;
  const wantsFieldTime =
    member === combat.main || character.wantsFieldTime?.(combat, member);
  const rotation =
    wantsFieldTime || missing || considersBuffs
      ? character.rotation(combat, member, missing)
      : [];
  const requestsFieldTime = wantsFieldTime && rotation.length > 0;
  const { actor, ultimate } = character;
  const standaloneUltimateRotation =
    member !== combat.main &&
    !rotation.length &&
    (missing || considersBuffs) &&
    ultimate &&
    combat.ready(actor, ultimate)
      ? [ultimate]
      : undefined;
  const kiboPlan = member.disabledKibo
    ? undefined
    : kibo.planSupport?.(combat, member);
  const canTriggerSupport =
    !member.disabledKibo &&
    (kiboPlan?.triggerSkill ?? Boolean(kibo.actor.onDamage));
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
  const supplied =
    !requestsFieldTime &&
    demand &&
    missing &&
    (candidate.rotation ||
      candidate.special ||
      (combat.active !== member && (character.onEntry || character.onExit)))
      ? suppliedMarks(combat, [markSupplier], demand)
      : undefined;
  const suppliesMarks = supplied !== undefined;
  const extraSpecial =
    availableSpecial === undefined ? readySpecial : undefined;
  const remainingDemand =
    demand && supplied && (standaloneUltimateRotation || extraSpecial)
      ? {
          ...demand,
          missing: supplied.missing,
          consumed: supplied.consumed,
        }
      : demand;
  const ultimateRotationForMarks =
    standaloneUltimateRotation &&
    remainingDemand &&
    Object.keys(remainingDemand.missing).length &&
    suppliedMarks(
      combat,
      [{ ...candidate, rotation: standaloneUltimateRotation }],
      remainingDemand,
    )
      ? standaloneUltimateRotation
      : undefined;
  const specialForMarks =
    !ultimateRotationForMarks &&
    extraSpecial &&
    remainingDemand &&
    Object.keys(remainingDemand.missing).length &&
    suppliedMarks(
      combat,
      [{ ...candidate, special: extraSpecial }],
      remainingDemand,
    )
      ? extraSpecial
      : undefined;
  const needsMarks = !!(
    missing &&
    !requestsFieldTime &&
    !suppliesMarks &&
    rotation
      .flatMap((step) => resolveActions(combat, step))
      .some((action) =>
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
  return {
    member,
    ordinary,
    readySpecial,
    canTriggerSupport,
    supportRotation: standaloneUltimateRotation ?? candidate.rotation,
  };
}

function chooseSupportVisit(
  combat: Combat,
  plan: SupportVisitPlan,
  requestsBuff?: RequestBuff,
): Visit | undefined {
  const { member, ordinary, readySpecial, canTriggerSupport, supportRotation } =
    plan;
  if (!requestsBuff) return ordinary;
  if (ordinary && readySpecial && !ordinary.special) {
    const withSpecial = {
      ...ordinary,
      special: readySpecial,
      buffSpecialOnly: true,
    };
    const request = requestsBuff(withSpecial, true);
    if (request)
      return {
        ...withSpecial,
        priority: buffPriority,
        buffSuppliers: request.suppliers,
        renewalReasons: ordinary.needsMarks
          ? request.renewalReasons
          : undefined,
      };
  }
  if (!plan.candidates) {
    const base: Visit = ordinary ?? {
      member,
      priority: buffPriority,
      wantsSkill: false,
    };
    const alternatives =
      member.character.supportRotations?.(combat, member) ?? [];
    const candidates: Visit[] = alternatives.flatMap(({ effect, rotation }) =>
      effect && !ordinary?.markRequirement
        ? [{ ...base, rotation, supportEffect: effect }]
        : [],
    );
    if (ordinary || combat.active !== member) candidates.push(base);
    if (!ordinary && readySpecial)
      candidates.push({ ...base, special: readySpecial });
    if (!ordinary && canTriggerSupport)
      candidates.push({ ...base, wantsSkill: true });
    if (supportRotation && supportRotation !== base.rotation)
      candidates.push({ ...base, rotation: supportRotation });
    for (const { effect, rotation } of alternatives)
      if (!effect && !ordinary?.markRequirement)
        candidates.push({ ...base, rotation });
    plan.candidates = candidates;
  }
  for (const visit of plan.candidates) {
    const request = requestsBuff(visit);
    if (request)
      return {
        ...visit,
        priority: buffPriority,
        buffSuppliers: request.suppliers,
        renewalReasons:
          ordinary && !ordinary.needsMarks ? undefined : request.renewalReasons,
      };
  }
  return ordinary;
}

function supportVisit(
  combat: Combat,
  member: Member,
  demand?: MarkDemand,
): Visit | undefined {
  return planSupportVisit(combat, member, demand).ordinary;
}

type SupportOrder = {
  hits: readonly ObservedHit[];
  recipientRotation: readonly Action[];
  firstNewCast: number;
  canAttack: boolean;
  inBreak: boolean;
  pursuit: number;
  followUpPursuit: boolean;
  consumption: readonly MarkConsumption[];
  requests: readonly MarkRequest[];
  requirements: readonly MarkRequest[];
  kiboTriggerCasts: ReadonlyMap<Visit, readonly number[]>;
  kiboSpecialCasts: ReadonlyMap<Visit, number>;
};

function lookAheadOrder(
  combat: Combat,
  visits: readonly Visit[],
  main: MemberPlan & { request?: MarkRequest },
  allRequests = main.request !== undefined,
  pursuitFollowUp?: { actor: Actor; action: Action },
): SupportOrder {
  const firstNewCast = combat.timeline.length;
  const hits: ObservedHit[] = [];
  const consumption: MarkConsumption[] = [];
  const requests: MarkRequest[] = [];
  const requirements: MarkRequest[] = [];
  const occurrences = new Map<string, Map<MarkRequest["phase"], number>>();
  const ultimateCasts: number[] = [];
  const recipientRotation: Action[] = [];
  let recipientStart = Infinity;
  const recipient = main.recipient;
  const { actor, onEntry } = recipient.character;
  const belongsToRecipient = (source: Actor) =>
    source === actor ||
    (!recipient.disabledKibo && source === recipient.kibo.actor);
  const recordRequest = (request: MarkRequest, list: MarkRequest[]) => {
    const actionId = JSON.stringify([request.actorId, request.attack?.id]);
    let phases = occurrences.get(actionId);
    if (!phases) {
      phases = new Map();
      occurrences.set(actionId, phases);
    }
    const occurrence = phases.get(request.phase) ?? 0;
    phases.set(request.phase, occurrence + 1);
    if (allRequests || !requests.length || list === requirements)
      list.push({ ...request, occurrence });
  };
  const branch = combat.fork({
    observe: {
      cast(state, event) {
        const { actor: source, action, at, cast } = event;
        if (cast >= recipientStart && source === actor && action !== onEntry)
          recipientRotation.push(action);
        if (source === actor && action.category === "星極スキル")
          ultimateCasts.push(cast);
        if (!belongsToRecipient(source)) return;
        const alternatives = action.heldMarkAlternatives;
        if (!alternatives) return;
        const hasMarks = holdsAnyMarks(alternatives, (element) =>
          state.countMarks(element),
        );
        const missing: Marks = {};
        if (!hasMarks)
          for (const element of elements) {
            const required = alternatives[element];
            if (required)
              missing[element] = required - state.countMarks(element);
          }
        recordRequest(
          {
            at,
            actorId: source.id,
            attack: action,
            phase: "start",
            occurrence: 0,
            consumed: Number(hasMarks),
            missing,
          },
          requests,
        );
      },
      hit(_state, hit) {
        hits.push(hit);
        if (!belongsToRecipient(hit.actor)) return;
        const request = markRequestFromHit(hit);
        if (!request) return;
        const pendingOrder = hit.cast < firstNewCast ? hit.order : undefined;
        consumption.push({
          attack: hit.action,
          actorId: hit.actor.id,
          count: request.consumed,
          byElement: typeof hit.hit.consumes === "function" ? {} : hit.consumed,
          pendingOrder,
        });
        recordRequest({ ...request, pendingOrder }, requests);
      },
      request(state, requested) {
        if (state.active !== recipient) return;
        for (const request of requested) recordRequest(request, requirements);
      },
    },
  });

  const enter = (member: Member) => {
    if (branch.active !== member) branch.clearJointHandoff();
    return enterLookaheadMember(branch, member);
  };
  const kiboTriggerCasts = new Map<Visit, number[]>();
  const kiboSpecialCasts = new Map<Visit, number>();
  for (const visit of visits) {
    const { member, special, markRequirements } = visit;
    if (!enter(member)) break;
    const firstCast = branch.timeline.length;
    const rotation = visitRotation(visit);
    performRotation(branch, member, () => rotation, {
      lookahead: true,
      priority: visit.priority < jointPriority ? visit.priority : Infinity,
      special: special && { priority: visit.priority, next: rotation[0] },
      markRequirements,
    });
    if (visit.wantsSkill && !visit.rotation) {
      const casts: number[] = [];
      for (let cast = firstCast; cast < branch.timeline.length; cast++)
        if (branch.timeline[cast].actor === member.character.actor)
          casts.push(cast);
      if (casts.length) kiboTriggerCasts.set(visit, casts);
    }
    if (special && visit.buffSpecialOnly)
      for (let cast = firstCast; cast < branch.timeline.length; cast++) {
        const entry = branch.timeline[cast];
        if (
          entry.actor === member.kibo.actor &&
          entry.action === special.name
        ) {
          kiboSpecialCasts.set(visit, cast);
          break;
        }
      }
  }
  if (!visits.length && branch.active === recipient && main.reenterVia)
    enter(main.reenterVia);
  recipientStart = branch.timeline.length;
  if (enter(recipient)) {
    const rotation = () => main.rotation(branch);
    performRotation(branch, recipient, rotation, {
      lookahead: true,
      special:
        main.special && branch.canStartKiboSpecial(recipient)
          ? {
              priority: Infinity,
              next:
                recipient.kibo.resonanceInputAfterSpecial?.[actor.id] ===
                undefined
                  ? undefined
                  : rotation()[0],
            }
          : undefined,
    });
  }

  for (
    let nextHit = branch.lastHitAtThrough(branch.actionDeadline);
    nextHit !== undefined;
    nextHit = branch.lastHitAtThrough(branch.actionDeadline)
  )
    branch.advanceUntil(nextHit);
  const attacks = hits.filter(
    (hit) =>
      hit.cast >= recipientStart &&
      hit.actor === actor &&
      hit.phase !== "joint" &&
      (hit.hit.multiplier > 0 || hit.canDamageStance),
  );
  const first = attacks.find(({ action }) => action !== onEntry) ?? attacks[0];
  const ultimateCastsHere = ultimateCasts.filter(
    (cast) => cast >= recipientStart,
  );
  const breakEnd = combat.battleTimeAt(combat.breakDamageEnd);
  const firstAttack = first?.at ?? Infinity;
  const through = firstAttack;
  const lastBeforeAttack = hits.findLast(({ at }) => at <= through);
  return {
    hits,
    recipientRotation,
    firstNewCast,
    canAttack: first !== undefined,
    inBreak: ultimateCastsHere.length
      ? ultimateCastsHere.every((cast) => {
          if (branch.lastPendingHitAt(cast) !== undefined) return false;
          const lastHit = attacks.findLast((hit) => hit.cast === cast);
          return lastHit !== undefined && lastHit.battleAt < breakEnd;
        })
      : first !== undefined && first.battleAt < breakEnd,
    pursuit: lastBeforeAttack?.pursuitAfter ?? branch.pursuitStacks,
    followUpPursuit:
      !!pursuitFollowUp &&
      hits.some(
        ({ actor, action, at, consumed, hit }) =>
          actor === pursuitFollowUp.actor &&
          action === pursuitFollowUp.action &&
          at <= through &&
          buildsBreakPursuit(hit) &&
          Object.values(consumed).some(Boolean),
      ),
    consumption,
    requests,
    requirements,
    kiboTriggerCasts,
    kiboSpecialCasts,
  };
}

function findMarkRequest(
  requests: readonly MarkRequest[],
  request: MarkRequest,
): MarkRequest | undefined {
  const matches = ({
    attack,
    actorId,
    phase,
    occurrence,
    pendingOrder,
  }: MarkRequest) =>
    pendingOrder === request.pendingOrder &&
    (pendingOrder !== undefined ||
      (attack?.id === request.attack?.id &&
        actorId === request.actorId &&
        phase === request.phase &&
        occurrence === request.occurrence));
  return requests.find(matches);
}

function suppliedMarks(
  combat: Combat,
  visits: readonly Visit[],
  demand: MarkDemand,
  input?: Action,
): MarkRequest | undefined {
  const { request, recipient } = demand;
  if (!request) return;
  const markVisits = visits.map((visit) => ({
    ...visit,
    rotation: visitRotation(visit),
  }));
  const rotation = [...(demand.plannedRotation ?? [])];
  if (
    request.attack &&
    request.pendingOrder === undefined &&
    request.actorId === recipient.character.actor.id &&
    request.attack !== recipient.character.onEntry &&
    request.occurrence >=
      rotation.filter(({ id }) => id === request.attack?.id).length
  ) {
    rotation.push(...(request.plannedActions ?? [request.attack]));
  }
  const inputs = markInputs(combat, [
    ...markVisits,
    { member: recipient, rotation, special: demand.special },
  ]);
  const supplierActors = new Set(
    visits.flatMap(({ member }) => [member.character.actor, member.kibo.actor]),
  );
  if (
    !inputs.some(
      ({ actor, events }) =>
        supplierActors.has(actor) &&
        events.some(
          (event) =>
            event.grantsMarks ||
            event.hit?.grantsMarksOnConsume ||
            event.hit?.refundsMarks,
        ),
    )
  )
    return;

  const shortage = (missing: Marks) =>
    elements.reduce((total, element) => total + (missing[element] ?? 0), 0);
  const improves = (
    after: MarkRequest,
    before: Pick<MarkRequest, "consumed" | "missing">,
  ) =>
    after.consumed > before.consumed ||
    shortage(after.missing) < shortage(before.missing);
  const requestsFor = (planned: readonly MarkInput[]) => {
    const requests = markRequestsForInputs(combat, planned);
    if (request.pendingOrder !== undefined) {
      const hit = combat.pendingMarkHit(request.pendingOrder);
      const [stock] = combat.markStocksAt(
        [request],
        planned.flatMap(({ events }) => events),
      );
      const result = hit && markRequestForHit(hit, stock);
      if (result) requests.push({ ...request, ...result });
    }
    return requests;
  };
  const after = requestsFor(inputs);
  const next = findMarkRequest(after, request);
  if (!next || !improves(next, demand)) return;
  const before = requestsFor(
    inputs.filter(
      ({ actor, action }) =>
        !supplierActors.has(actor) || (input && input !== action),
    ),
  );
  const without = findMarkRequest(before, request);
  if (!without || !improves(next, without)) return;
  const conflicts = before.some((other) => {
    if (other === without || !other.consumed) return false;
    const changed = findMarkRequest(after, other);
    return changed && changed.consumed < other.consumed;
  });
  if (!conflicts) return next;
}

function* markSuppliers(
  combat: Combat,
  demand: MarkDemand,
  recipients: readonly Member[] = [demand.recipient],
  plannedVisits?: ReadonlyMap<Member, SupportVisitPlan>,
): Generator<MarkSupply> {
  if (!Object.keys(demand.missing).length) return;
  const main = combat.main;
  const members = [...combat.members.filter((member) => member !== main), main];
  for (const member of members) {
    if (recipients.includes(member)) continue;
    const plannedVisit = plannedVisits?.get(member);
    const candidate = plannedVisit
      ? plannedVisit.ordinary
      : supportVisit(combat, member, demand);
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
      const direct = suppliedMarks(combat, [supplier], demand);
      if (direct) yield [supplier];
      if (recipients.length + 1 >= members.length) continue;
      const used = [...recipients, member];
      for (const request of missingMarkDemands(combat, member, supplier)) {
        for (const supply of markSuppliers(combat, request, used)) {
          const order = [...supply, supplier] as const;
          if (suppliedMarks(combat, order, demand)) yield order;
        }
      }
      const remaining = direct?.missing;
      if (
        demand.request &&
        direct &&
        remaining &&
        Object.keys(remaining).length
      ) {
        for (const supply of markSuppliers(
          combat,
          demand,
          used,
          plannedVisits,
        )) {
          const order = [supplier, ...supply] as const;
          if (suppliedMarks(combat, order, demand)) yield order;
        }
      }
    }
  }
}

function planSupportVisits(
  combat: Combat,
  supports: readonly Member[],
  requests: readonly MarkDemand[],
  considersBuffs: boolean,
): SupportPlans[] {
  const [firstRequest] = requests;
  if (!firstRequest)
    return supports.map((member) => ({
      preferred: planSupportVisit(combat, member, undefined, considersBuffs),
    }));

  const plannedByRequest = new Map<MarkDemand, Map<Member, SupportVisitPlan>>();
  const candidates = supports.map((member) => {
    const first = planSupportVisit(combat, member, firstRequest);
    let selected: SupportVisitPlan | undefined;
    for (const request of requests) {
      const plan =
        request === firstRequest
          ? first
          : planSupportVisit(combat, member, request);
      let plans = plannedByRequest.get(request);
      if (!plans) {
        plans = new Map();
        plannedByRequest.set(request, plans);
      }
      plans.set(member, plan);
      if (plan.ordinary?.markRequirement && !plan.ordinary.needsMarks) {
        selected = plan;
        break;
      }
    }
    return { member, first, selected };
  });
  for (const [request, plans] of plannedByRequest) {
    const waiting = candidates.filter(
      ({ member, selected }) =>
        !selected && plans.get(member)?.ordinary?.needsMarks,
    );
    if (!waiting.length) continue;
    for (const supply of markSuppliers(combat, request, undefined, plans)) {
      const member = supply.at(-1)?.member;
      const dependent = waiting.find((entry) => entry.member === member);
      if (!dependent) continue;
      dependent.selected = plans.get(dependent.member);
      if (waiting.every(({ selected }) => selected)) break;
    }
  }
  return candidates.map(({ first, selected }) => ({
    preferred: selected ?? first,
    firstDemand: first,
  }));
}

function compareMarkConsumption(
  before: readonly MarkConsumption[] | undefined,
  after: readonly MarkConsumption[],
): boolean {
  if (!before?.length) return true;
  const remaining = [...after];
  for (const { attack, actorId, count, byElement, pendingOrder } of before) {
    const index = remaining.findIndex(
      (hit) =>
        hit.actorId === actorId &&
        hit.attack?.id === attack?.id &&
        hit.pendingOrder === pendingOrder,
    );
    if (index === -1) {
      if (count && pendingOrder !== undefined) return false;
      continue;
    }
    const [hit] = remaining.splice(index, 1);
    if (
      hit.count < count ||
      elements.some(
        (element) => (hit.byElement[element] ?? 0) < (byElement[element] ?? 0),
      )
    )
      return false;
  }
  return true;
}

function prefersSupportOrder(
  original: SupportOrder,
  prepared: SupportOrder,
  providesBuff = () => false,
  suppliesMarks = () => false,
): boolean {
  if (!prepared.canAttack || prepared.pursuit < original.pursuit) return false;
  if (prepared.pursuit > original.pursuit) return true;
  return (
    providesBuff() ||
    (suppliesMarks() &&
      compareMarkConsumption(original.consumption, prepared.consumption))
  );
}

function preparePursuit(
  combat: Combat,
  supportPlans: readonly SupportPlans[],
  visits: readonly Visit[],
  main: MarkDemand,
  withoutPreparation: SupportOrder,
): Visit | undefined {
  if (
    combat.isEnemyBroken ||
    !combat.hasBreakBonus ||
    combat.pursuitStacks >= breakPursuitLimit
  )
    return;

  const original = visits.length
    ? lookAheadOrder(combat, visits, main)
    : withoutPreparation;
  let best = original;
  let selected = prefersSupportOrder(withoutPreparation, original)
    ? visits
    : undefined;
  const candidates = supportPlans.flatMap<{
    visit: Visit;
    followUp?: { before?: Visit; action: Action };
  }>(({ preferred, firstDemand }) => {
    const plan = firstDemand ?? preferred;
    const { member } = plan;
    const visit =
      plan.ordinary ??
      visits.find((visit) => visit.member === member && !visit.buffSuppliers) ??
      chooseSupportVisit(combat, plan, (candidate) => {
        const request = planMemberActions(combat, member, candidate);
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
    const request = planMemberActions(combat, member, visit);
    if (!request || !hasPursuitActions(combat, request)) continue;
    const normalOther = visits.find((support) => support.member !== member);
    const otherFirst = normalOther === visits[0];
    const orders = normalOther
      ? otherFirst
        ? [
            [normalOther, visit],
            [visit, normalOther],
          ]
        : [
            [visit, normalOther],
            [normalOther, visit],
          ]
      : [[visit]];
    for (const requirement of missingMarkDemands(combat, member, visit))
      for (const supply of markSuppliers(combat, requirement))
        orders.push([...supply, visit]);
    for (const order of orders) {
      const prepared = lookAheadOrder(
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
          lookAheadOrder(combat, withoutFollowUp, main).pursuit
        )
          continue;
      }
      if (prefersSupportOrder(best, prepared)) {
        best = prepared;
        selected = order;
      }
    }
  }
  if (!selected?.length) return;
  const [first, ...following] = selected;
  let renewalReasons = first.renewalReasons;
  if (renewalReasons) {
    const withoutFirst = lookAheadOrder(combat, following, main);
    if (!withoutFirst.canAttack || withoutFirst.pursuit < best.pursuit)
      renewalReasons = undefined;
  }
  return { ...first, priority: buffPriority, renewalReasons };
}

function hasPursuitActions(combat: Combat, plan: MemberPlan): boolean {
  const { actor, onEntry } = plan.recipient.character;
  const actions = plan
    .rotation(combat)
    .flatMap((step) => resolveActions(combat, step));
  if (onEntry && combat.active !== plan.recipient) actions.unshift(onEntry);
  return actions.some((action) =>
    [
      ...actionHits(combat, actor, action),
      ...actionHitsAfterEnd(combat, actor, action),
    ].some((hit) => hit.consumes && buildsBreakPursuit(hit)),
  );
}

function prioritizeMainDuringBreak(combat: Combat): boolean {
  const { actor, ultimate } = combat.main.character;
  return (
    combat.returnToMainForBreak ||
    Boolean(ultimate && combat.readyDuringBreak(actor, ultimate))
  );
}

function sameBuff(left: BuffIdentity, right: BuffIdentity): boolean {
  return left.id === right.id && left.target === right.target;
}

function buffRequest(
  combat: Combat,
  buffs: Iterable<ObservedBuff>,
): BuffRequest | undefined {
  let renewalReasons: BuffIdentity[] | undefined;
  for (const buff of buffs) {
    const { id } = buff;
    const target = buff.onField ? undefined : buff.target;
    if (combat.buffStacks(id, target) < buff.stacks) return {};
    renewalReasons ??= [];
    const effect = { id, target };
    if (!renewalReasons.some((reason) => sameBuff(reason, effect)))
      renewalReasons.push(effect);
  }
  return renewalReasons && { renewalReasons };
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
  const supports = combat.members.filter((member) => member !== main);
  const markPlan = allowMarkSupply
    ? markDemandPlan(combat, main, undefined, reenter ? supports[0] : undefined)
    : undefined;
  const demand = markPlan?.plan;
  const requests = markPlan?.requests ?? [];
  const recipients = [main.character.actor, main.kibo.actor];
  const effects = ({ hits, firstNewCast }: SupportOrder) =>
    supportCoverage(hits, recipients, firstNewCast);
  let reference: SupportEffectCoverage | undefined;
  function* providedBuffs(
    visit: Visit,
    visits: readonly Visit[],
    specialOnly = visit.buffSpecialOnly,
    projected?: SupportOrder,
  ): Generator<ObservedBuff> {
    if (!demand) return;
    const prepared = projected ?? lookAheadOrder(combat, visits, demand);
    if (!prepared.canAttack) return;
    reference ??= effects(markPlan.original).covers;
    const { character, kibo } = visit.member;
    const providers = specialOnly
      ? [kibo.actor]
      : [character.actor, kibo.actor];
    const coverage = effects(prepared);
    const specialCast = prepared.kiboSpecialCasts.get(visit);
    if (specialOnly && specialCast === undefined) return;
    const accepts = (buff: ObservedBuff) =>
      (!specialOnly || buff.cast === specialCast) &&
      (!visit.supportEffect || visit.supportEffect === buff.id);
    if (!visit.wantsSkill || visit.rotation) {
      yield* coverage.providedBuffs(providers, accepts, reference);
      return;
    }

    const casts = prepared.kiboTriggerCasts.get(visit);
    if (!casts) return;
    const triggered = (buff: ObservedBuff) =>
      accepts(buff) &&
      buff.triggeredBy !== undefined &&
      casts.includes(buff.triggeredBy);
    let withoutTrigger: SupportEffectCoverage | undefined;
    yield* coverage.providedBuffs(providers, triggered, (id, buff) => {
      if (reference?.(id, buff)) return true;
      withoutTrigger ??= effects(
        lookAheadOrder(
          combat,
          visits.map((step) =>
            step === visit ? { ...step, wantsSkill: false } : step,
          ),
          demand,
        ),
      ).covers;
      return withoutTrigger(id, buff);
    });
  }
  const requestsBuff = demand
    ? (visit: Visit, specialOnly?: boolean): BuffRequest | undefined => {
        const direct = buffRequest(
          combat,
          providedBuffs(visit, [visit], specialOnly),
        );
        if (direct) return direct;
        const suppliers: MarkSupply[] = [];
        for (const request of missingMarkDemands(combat, visit.member, visit))
          for (const supply of markSuppliers(combat, request))
            if (
              providedBuffs(visit, [...supply, visit], specialOnly).next()
                .done === false
            )
              suppliers.push(supply);
        if (suppliers.length) return { suppliers };
      }
    : undefined;
  const supportPlans = planSupportVisits(
    combat,
    supports,
    requests,
    requestsBuff !== undefined,
  );
  const visits = supportPlans
    .map(({ preferred }) => chooseSupportVisit(combat, preferred, requestsBuff))
    .filter((visit) => visit !== undefined)
    .sort((a, b) => a.priority - b.priority);
  if (duringBreak) {
    if (!markPlan) return;
    for (const visit of visits) {
      if (visit.buffSuppliers) continue;
      const preparation = supportForBreak(combat, visit, markPlan);
      if (preparation) return preparation;
    }
    return;
  }
  const preparation =
    markPlan &&
    preparePursuit(
      combat,
      supportPlans,
      visits,
      requests[0] ?? markPlan.plan,
      markPlan.original,
    );
  const candidate = preparation ?? visits[0];
  const pendingRequirements =
    candidate && !candidate.buffSuppliers
      ? pendingMarkRequirements(combat, candidate.member, candidate)
      : undefined;
  const visit =
    candidate && pendingRequirements?.length
      ? { ...candidate, markRequirements: pendingRequirements }
      : candidate;
  if (visit?.buffSuppliers && demand) {
    const following = visits.filter((other) => other.member !== visit.member);
    const original = lookAheadOrder(combat, [visit, ...following], demand);
    const originalProvidesBuff =
      providedBuffs(visit, [visit, ...following], undefined, original).next()
        .done === false;
    for (const supply of visit.buffSuppliers) {
      const order = [
        ...supply,
        visit,
        ...following.filter(
          (other) =>
            !supply.some((supplier) => supplier.member === other.member),
        ),
      ];
      const prepared = lookAheadOrder(combat, order, demand, visit.needsMarks);
      let renewalReasons: readonly BuffIdentity[] | undefined;
      if (
        prefersSupportOrder(original, prepared, () => {
          if (originalProvidesBuff) return false;
          const request = buffRequest(
            combat,
            providedBuffs(visit, order, undefined, prepared),
          );
          renewalReasons = request?.renewalReasons;
          return request !== undefined;
        })
      )
        return {
          ...supply[0],
          priority: visit.priority,
          renewalReasons,
        };
    }
  } else if (visit && demand) {
    for (const requirement of missingMarkDemands(combat, visit.member, visit)) {
      for (const supply of markSuppliers(combat, requirement)) {
        return {
          ...supply[0],
          priority: visit.priority,
          renewalReasons: visit.renewalReasons,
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
  if (markRequirement) {
    const visit = (rotation: readonly PlannedAction[]): Visit => ({
      member,
      rotation,
      priority: 0,
      wantsSkill: false,
    });
    return Boolean(
      suppliedMarks(combat, [visit([action])], markRequirement) ??
        (remaining.length &&
          suppliedMarks(
            combat,
            [visit([action, ...remaining])],
            markRequirement,
            action,
          )),
    );
  }
  const events = combat.actionMarkEvents(actor, action, combat.time);
  const at = events.at(-1)?.at;
  if (at === undefined) return false;
  const [without] = combat.markStocksAt([{ at }]);
  const [withAction] = combat.markStocksAt([{ at }], events);
  return elements.some((element) => withAction[element] > without[element]);
}

function supportForBreak(
  combat: Combat,
  visit: Visit,
  markPlan = markDemandPlan(combat, combat.main),
): Visit | undefined {
  if (!markPlan) return;
  const { plan: demand, original, requests } = markPlan;
  const prepared = lookAheadOrder(combat, [visit], demand, !!requests.length);
  if (!prepared.inBreak) return;
  const recipients = [combat.main.character.actor];
  const providers = [visit.member.character.actor, visit.member.kibo.actor];
  const breakEnd = combat.battleTimeAt(combat.breakDamageEnd);
  const effects = ({ hits, firstNewCast }: SupportOrder) =>
    supportCoverage(
      hits.filter(({ battleAt }) => battleAt < breakEnd),
      recipients,
      firstNewCast,
    );
  const suppliesMarks = () =>
    requests.some((request) => suppliedMarks(combat, [visit], request));
  let request: BuffRequest | undefined;
  if (
    !prefersSupportOrder(
      original,
      prepared,
      () => {
        request = buffRequest(
          combat,
          effects(prepared).providedBuffs(
            providers,
            undefined,
            effects(original).covers,
          ),
        );
        return request !== undefined;
      },
      suppliesMarks,
    )
  )
    return;
  const renewalReasons = request?.renewalReasons;
  return {
    ...visit,
    renewalReasons:
      renewalReasons &&
      !(
        suppliesMarks() &&
        compareMarkConsumption(original.consumption, prepared.consumption)
      )
        ? renewalReasons
        : undefined,
  };
}

function pendingMarkRequirements(
  combat: Combat,
  member: Member,
  visit?: Visit,
) {
  if (
    combat.isEnemyBroken ||
    !combat.pendingMarkRepeats(combat.actionDeadline).length
  )
    return;
  const plan = planMemberActions(combat, member, visit);
  if (!plan) return;
  return markRequestsForPlan(combat, plan, true).requests;
}

function markReservationWait(
  combat: Combat,
  member: Member,
  action: Action,
  requests: readonly MarkRequest[],
) {
  const actor =
    action === member.kibo.special ? member.kibo.actor : member.character.actor;
  const until = pendingMarkConflict(combat, actor, action, requests);
  if (until === undefined) return;
  const buffs = [...combat.activeBuffExpiries()].filter(
    (buff): buff is typeof buff & { target: string } =>
      buff.target === partyTarget || buff.target === actor.id,
  );
  if (!buffs.length) return until;
  const hits = actionHits(combat, actor, action);
  const afterEnd = actionHitsAfterEnd(combat, actor, action);
  const duration = Math.round(
    combat.motionDuration(actor, action, hits) * second,
  );
  const immediate = combat.battleTimeForAction(actor, action, combat.time);
  const delayed = combat.battleTimeForAction(actor, action, until);
  const breakEnd = combat.battleTimeAt(combat.breakEnd);
  let stocksByPhase:
    | Map<MarkRequest["phase"], Readonly<Required<Marks>>>
    | undefined;
  const losesBuff = (
    hit: (typeof hits)[number],
    offset: number,
    phase: MarkRequest["phase"],
  ) => {
    const before = immediate(combat.time + offset);
    const after = delayed(until + offset);
    const expired = buffs.filter(
      ({ expiresAt }) => before < expiresAt && after >= expiresAt,
    );
    if (!expired.length) return false;
    const consumed: Marks = {};
    if (hit.consumes) {
      if (!stocksByPhase) {
        const inputs = combat.actionMarkEvents(
          actor,
          action,
          combat.time,
          hits,
        );
        const spending = inputs.filter(({ hit }) => hit?.consumes);
        const stocks = combat.markStocksAt(
          spending.map((event) => ({ at: event.at, before: event })),
          inputs,
        );
        stocksByPhase = new Map(
          spending.map(({ phase }, index) => [phase, stocks[index]]),
        );
      }
      const stock = stocksByPhase.get(phase);
      if (stock) {
        const wanted = wantedMarks(hit, stock);
        if (wanted)
          for (const element of elements) {
            const count = consumedMarks(
              stock[element],
              wanted[element] ?? 0,
              hit.minimumMarks,
            );
            if (count) consumed[element] = count;
          }
      }
    }
    return expired.some((buff) =>
      affectsHit(buff, {
        actor,
        category: action.category,
        hit,
        consumed,
        duringBreak: before < breakEnd,
        canDamageStance: false,
      }),
    );
  };
  if (
    hits.some((hit, index) =>
      losesBuff(hit, Math.round(hit.at * second), index),
    ) ||
    afterEnd.some((hit, index) =>
      losesBuff(
        hit,
        duration + Math.round(hit.at * second),
        `afterEnd/${index}`,
      ),
    )
  )
    return;
  return until;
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
    lookahead = false,
    openingRotationChosen = false,
  }: {
    markRequirement?: MarkDemand;
    prioritizeRotation?: boolean;
    priority?: number;
    special?: RotationSpecial;
    markRequirements?: readonly MarkRequest[];
    lookahead?: boolean;
    openingRotationChosen?: boolean;
  } = {},
): boolean {
  const { actor } = member.character;
  let remaining: readonly PlannedAction[] | undefined;
  let followUpDeadline: number | undefined;
  let previous: Action | undefined;
  let finalJointFollowUps = false;
  let specialHoldUntil: number | undefined;
  let heldAction: { action: Action; until: number } | undefined;
  while (!combat.stopped && combat.time < combat.actionDeadline) {
    let rotationChosen = openingRotationChosen;
    openingRotationChosen = false;
    if (member === combat.main) {
      const following = combat.takeFinalJointRotation();
      if (following !== undefined) {
        rotationChosen = false;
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
      );
    const specialBlockedUntil =
      special &&
      specialHoldUntil !== undefined &&
      combat.time < specialHoldUntil
        ? specialHoldUntil
        : undefined;
    if (
      !lookahead &&
      special &&
      specialHoldUntil !== undefined &&
      member !== combat.main &&
      prioritizeMainDuringBreak(combat) &&
      (specialBlockedUntil !== undefined ||
        !supportForBreak(combat, {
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
        if (performJointInput(combat, input.joint) === "replaced") return false;
        continue;
      }
      if (member !== combat.main || combat.canUseMainSpecial()) {
        const outcome = performSpecial(
          combat,
          member,
          remaining ? remaining[0] : special.next,
          special.priority,
        );
        if (outcome === "replaced") return false;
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
        if (waitForInput(combat, priority, specialBlockedUntil)) return false;
        continue;
      }
      if (priority < jointPriority && !combat.inputReady()) {
        combat.wait();
        continue;
      }
      return true;
    }
    if (!combat.inputReady({ category: "星響スキル" })) {
      if (waitForInput(combat, priority, specialBlockedUntil)) return false;
      continue;
    }
    const [planned, ...rest] = remaining ?? rotation();
    if (!planned) {
      if (specialBlockedUntil) {
        if (waitForInput(combat, priority, specialBlockedUntil)) return false;
        continue;
      }
      return true;
    }
    const [action, ...followUps] = resolveActions(combat, planned);
    const nextInputs = [...followUps, ...rest];
    if (
      !lookahead &&
      member !== combat.main &&
      prioritizeMainDuringBreak(combat) &&
      !(
        action &&
        supportForBreak(combat, {
          member,
          rotation: [action, ...nextInputs],
          priority: 0,
          wantsSkill: false,
        })
      )
    )
      return false;
    const ready = action && !combat.actionRejection(actor, action);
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
    const rotationInput = { kind: "rotation", priority } satisfies ActiveInput;
    const input = rotationChosen
      ? rotationInput
      : nextInput(
          combat,
          !lookahead && maySwitch && combat.inputReady()
            ? nextSupport(combat, remaining === undefined)
            : undefined,
          rotationInput,
          !lookahead && combat.inputReady() && (!main || maySwitch),
        );
    if (input.kind === "support") return false;
    if (input.kind === "joint") {
      if (input.joint.member !== member) return false;
      if (performJointInput(combat, input.joint, action) === "replaced")
        return false;
      continue;
    }
    if (
      action &&
      ready &&
      (lookahead ||
        main ||
        useSupportAction(combat, member, action, markRequirement, nextInputs))
    ) {
      if (!combat.inputReady(action)) {
        combat.wait(specialBlockedUntil);
        continue;
      }
      if (heldAction?.action !== action) {
        const until =
          markRequirements &&
          markReservationWait(combat, member, action, markRequirements);
        heldAction = until === undefined ? undefined : { action, until };
      }
      if (heldAction && combat.time < heldAction.until) {
        if (waitForInput(combat, priority, heldAction.until)) return false;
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
      if (outcome === "replaced") return false;
      if (outcome === "waited") continue;
      heldAction = undefined;
      previous = action;
    } else {
      previous = undefined;
    }
    remaining = nextInputs;
    followUpDeadline = undefined;
  }
  return !combat.stopped && !special && remaining?.length === 0;
}

type SupportVisitHooks = {
  onSwitch?: (visit: Visit, cast: number) => void;
  onVisit: (combat: Combat, visit: Visit) => Visit;
};

function* renewalCandidates(combat: Combat, visit: Visit): Generator<Visit> {
  const { member, special, renewal } = visit;
  const { character, kibo } = member;
  if (!special && !renewal?.special && combat.canStartKiboSpecial(member))
    yield { ...visit, renewal: { ...renewal, special: kibo.special } };
  if (renewal?.rotation) return;
  const planned = visitRotation(visit);
  const used = planned.flatMap((step) => resolveActions(combat, step));
  const alternatives = character.supportRotations?.(combat, member) ?? [];
  for (const { rotation, effect } of alternatives) {
    if (
      rotation.length &&
      !rotation.some((step) =>
        resolveActions(combat, step).some((action) =>
          used.some(({ id }) => id === action.id),
        ),
      )
    )
      yield {
        ...visit,
        renewal: { ...renewal, rotation },
        supportEffect: effect,
      };
  }
  if (planned.length) return;
  const rotation = character.rotation(combat, member);
  if (rotation.some((step) => resolveActions(combat, step).length))
    yield { ...visit, renewal: { ...renewal, rotation } };
  if (kibo.actor.onDamage && combat.canTriggerKiboSkill(member))
    yield {
      ...visit,
      renewal: {
        ...renewal,
        rotation: [character.kiboTrigger ?? character.normalAttack],
      },
    };
}

function observeVisitBuffs(
  combat: Combat,
  visit: Visit,
  observe: (buff: AppliedBuff, at: number) => void,
  until = Infinity,
) {
  const { member } = visit;
  const firstCast = combat.timeline.length;
  const branch = combat.fork({
    observe: {
      buff(state, buff) {
        const cast = buff.triggeredBy ?? buff.cast;
        if (
          cast !== undefined &&
          cast >= firstCast &&
          (buff.source === member.character.actor ||
            buff.source === member.kibo.actor)
        )
          observe(buff, state.battleTime);
      },
    },
  });
  branch.runUntil(
    (state) => state.battleTime >= until,
    () => {
      performSupportVisit(branch, visit);
      const pending = branch.lastPendingEffectAt(firstCast);
      if (pending !== undefined) branch.advanceUntil(pending);
    },
  );
}

type BuffExpiry = BuffIdentity & { expiresAt: number };

function hasRenewalOpportunity(
  combat: Combat,
  visit: Visit,
  effects: readonly BuffExpiry[],
): boolean {
  const until = Math.max(...effects.map(({ expiresAt }) => expiresAt));
  let remaining = effects;
  const reentries: { cast: number; eligible: boolean }[] = [];
  const { member } = visit;
  const unmatched = (buff: AppliedBuff, at: number) => (effect: BuffExpiry) =>
    !sameBuff(buff, effect) || at >= effect.expiresAt;
  const branch = combat.fork({
    observe: {
      buff(state, buff) {
        const buffCast = buff.triggeredBy ?? buff.cast;
        const { source } = buff;
        if (
          buffCast !== undefined &&
          (source === member.character.actor || source === member.kibo.actor) &&
          reentries.findLast(({ cast }) => cast <= buffCast)?.eligible
        )
          remaining = remaining.filter(unmatched(buff, state.battleTime));
      },
    },
  });
  branch.runUntil(
    (state) =>
      !remaining.length ||
      remaining.some(({ expiresAt }) => state.battleTime >= expiresAt),
    () => {
      performSupportVisit(branch, visit);
      runBattle(
        branch,
        {
          onSwitch(next, cast) {
            if (next.member !== member) return;
            const onlyRenewsSameBuffs = next.renewalReasons?.every((reason) =>
              effects.some((effect) => sameBuff(reason, effect)),
            );
            reentries.push({ cast, eligible: !onlyRenewsSameBuffs });
          },
          onVisit(state, next) {
            if (
              !remaining.length ||
              next.member !== member ||
              !reentries.at(-1)?.eligible ||
              prioritizeMainDuringBreak(state)
            )
              return next;
            let renewal: Visit | undefined;
            for (const candidate of renewalCandidates(state, next)) {
              let pending = remaining;
              observeVisitBuffs(
                state,
                candidate,
                (buff, at) => {
                  const remains = unmatched(buff, at);
                  if (!pending.every(remains))
                    pending = pending.filter(remains);
                },
                until,
              );
              if (!pending.length) {
                remaining = pending;
                return next;
              }
              if (pending !== remaining) renewal ??= candidate;
            }
            return renewal ?? next;
          },
        },
        visit.member,
      );
    },
  );
  return !remaining.length;
}

function renewSupport(combat: Combat, visit: Visit): Visit {
  if (visit.member === combat.main || prioritizeMainDuringBreak(combat))
    return visit;
  const { character, kibo } = combat.main;
  const targets = [partyTarget, character.actor.id, kibo.actor.id];
  const mainElements = [...character.elements, ...(kibo.elements ?? [])];
  const active = [...combat.activeBuffExpiries()].filter(
    ({ target, elements }) =>
      (target === undefined || targets.includes(target)) &&
      (!elements || elements.some((element) => mainElements.includes(element))),
  );
  if (!active.length) return visit;
  const until = Math.max(...active.map(({ expiresAt }) => expiresAt));
  let ordinary: { buff: AppliedBuff; at: number }[] | undefined;
  let selected = visit;
  for (const option of renewalCandidates(combat, visit)) {
    const candidate = {
      ...selected,
      renewal: { ...selected.renewal, ...option.renewal },
    };
    if (option.renewal?.rotation && selected.renewal?.rotation) continue;
    const effects: BuffExpiry[] = [];
    observeVisitBuffs(
      combat,
      candidate,
      ({ id, target }, at) => {
        if (option.supportEffect && option.supportEffect !== id) return;
        const effect = active.find(
          (entry) => entry.id === id && entry.target === target,
        );
        if (!effect || at >= effect.expiresAt || effects.includes(effect))
          return;
        effects.push(effect);
      },
      until,
    );
    if (!effects.length) continue;
    if (!ordinary) {
      ordinary = [];
      observeVisitBuffs(
        combat,
        selected,
        (buff, at) => ordinary?.push({ buff, at }),
        until,
      );
    }
    const added = effects.filter(
      ({ id, target, expiresAt }) =>
        !ordinary?.some(
          ({ buff, at }) =>
            buff.id === id && buff.target === target && at < expiresAt,
        ),
    );
    if (added.length && !hasRenewalOpportunity(combat, selected, added)) {
      selected = candidate;
      ordinary = undefined;
    }
  }
  return selected;
}

function performSupportVisit(combat: Combat, support: Visit): void {
  const { member } = support;
  let visit: Visit | undefined = support;
  const rotation = () => (visit ? visitRotation(visit) : []);
  const markRequirements =
    support.markRequirements ??
    pendingMarkRequirements(combat, member, support);
  const completed = performRotation(combat, member, rotation, {
    markRequirement: support.markRequirement,
    markRequirements,
    priority: support.priority < jointPriority ? support.priority : Infinity,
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
  const renewal = support.renewal;
  if (!completed || !renewal || prioritizeMainDuringBreak(combat)) return;
  performRotation(combat, member, () => renewal.rotation ?? [], {
    markRequirements,
    special: renewal.special && {
      priority: Infinity,
      next: renewal.rotation?.[0],
    },
  });
}

function runBattle(
  combat: Combat,
  hooks: SupportVisitHooks = { onVisit: renewSupport },
  lastSupport?: Member,
): void {
  while (!combat.stopped && combat.time < combat.actionDeadline) {
    if (combat.active !== lastSupport) lastSupport = undefined;
    const before = combat.time;
    const beforeActions = combat.timeline.length;
    const ready = combat.inputReady();
    const checkSupport = ready && !combat.mainHasFinalJointRotation;
    const input = nextInput(
      combat,
      checkSupport ? nextSupport(combat) : undefined,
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
            hooks.onSwitch?.(support, combat.timeline.length);
            combat.switchTo(member, { waitForEffects: false });
          },
        ) !== "automatic"
      )
        continue;
      const visit =
        member === lastSupport ? support : hooks.onVisit(combat, support);
      lastSupport = member;
      performSupportVisit(combat, visit);
    } else {
      const main = combat.main;
      const continuesMain = combat.active === main;
      const prioritizeRotation =
        !continuesMain && prioritizeMainDuringBreak(combat);
      const handoff = input.kind === "joint" ? input.joint.handoff : undefined;
      if (!continuesMain) {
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
          openingRotationChosen:
            checkSupport && continuesMain && input.kind === "rotation",
          markRequirements: pendingMarkRequirements(combat, main),
          special: combat.canStartKiboSpecial(main)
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
    stopWhen,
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
      state.runUntil(stopWhen, () => {
        firstInput?.();
        runBattle(state);
      });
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
