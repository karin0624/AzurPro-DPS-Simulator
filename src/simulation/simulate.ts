import {
  canUseMainSpecial,
  nextJointAttack,
  readyDuringBreak,
  shouldHoldForBreak,
  specialFollowUp,
  startJointInput,
} from "./break-decisions.ts";
import {
  type AppliedBuff,
  breakPursuitLimit,
  buildsBreakPursuit,
  Combat,
  type CombatObserver,
  type CombatState,
  type CombatStop,
  type JointAttackInput,
  type ObservedBuff,
  type ObservedHit,
  second,
} from "./combat.ts";
import {
  enterMember,
  performExplicitRotation,
  resolveActions,
  rotationFor,
  supportRotationsFor,
  waitForMemberInput,
} from "./execution.ts";
import { actionHits, actionHitsAfterEnd } from "./hits.ts";
import {
  holdsAnyMarks,
  type MarkConsumption,
  type MarkDemand,
  type MarkRequest,
  type MemberPlan,
  markRequestFromHit,
  markStockAt,
  observeMarkInput,
  onlyGrantsMarks,
  pendingMarkConflict,
} from "./marks.ts";
import {
  advanceTo,
  type Decision,
  type Operation,
  project,
  projectedState,
  resolveDecision,
  runDecision,
} from "./search.ts";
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

type CandidateInput =
  | { kind: "switch"; member: Member }
  | { kind: "wait" }
  | {
      kind: "action";
      member: Member;
      action: Action;
      following: readonly Action[];
    }
  | { kind: "special"; member: Member }
  | { kind: "joint"; joint?: JointAttackInput };

type InputCandidate = {
  choice: InputChoice;
  input: CandidateInput;
  rejection?: string;
};

export type BranchSearchOptions = {
  alternatives: (
    combat: CombatState,
    automatic: InputChoice,
  ) => readonly InputChoice[] | undefined;
  score?: (combat: CombatState) => number;
  stopWhen?: CombatStop;
  maxDepth?: number;
  maxCandidates?: number;
};

type InputDecision = {
  automatic: InputChoice;
  reason: string;
  nextAction?: Action;
  inputs?: readonly InputCandidate[];
  resume?: InputResume;
};

type InputResume = (combat: Combat, outcome: InputOutcome) => Decision<void>;
type VisitResume = (combat: Combat) => Decision<void>;
type RotationResume = (combat: Combat, completed: boolean) => Decision<void>;

const branchDecisions = new WeakMap<
  Combat,
  (decision: InputDecision) => Decision<void>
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

function* candidates(
  combat: Combat,
  nextAction: Action | undefined,
): Decision<InputCandidate[]> {
  const active = combat.active;
  const inputs: InputCandidate[] = combat.members
    .filter((member) => member !== active)
    .map((member) => ({
      choice: { kind: "switch", memberId: member.character.actor.id },
      rejection: combat.inputReady()
        ? undefined
        : `Switch input locked until ${combat.inputReadyAt()} ms`,
      input: { kind: "switch", member },
    }));
  inputs.push({
    choice: { kind: "wait" },
    input: { kind: "wait" },
  });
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
    const [action, ...following] = yield* resolveActions(combat, planned);
    if (action && !selected.has(action.id))
      selected.set(action.id, { action, following });
  }
  for (const { action, following } of selected.values())
    inputs.push({
      choice: actionChoice(active, action),
      rejection: combat.inputRejection(actor, action),
      input: { kind: "action", member: active, action, following },
    });

  inputs.push({
    choice: specialChoice,
    rejection: active.disabledKibo
      ? "The active member has no Kibo"
      : combat.actionRejection(kibo.actor, kibo.special),
    input: { kind: "special", member: active },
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
    input: { kind: "joint", joint },
  });
  return inputs;
}

function* executeCandidate(
  combat: Combat,
  input: CandidateInput,
): Decision<void> {
  switch (input.kind) {
    case "switch":
      combat.clearJointHandoff();
      combat.switchTo(input.member, { waitForEffects: false });
      break;
    case "wait":
      combat.wait();
      break;
    case "action":
      combat.startAction(input.member, input.action, input.following);
      break;
    case "special":
      combat.startKiboSpecial(
        input.member,
        yield* specialFollowUp(input.member, rotationFor(combat, input.member)),
      );
      break;
    case "joint":
      if (input.joint) yield* startJointInput(combat, input.joint);
      break;
  }
}

type InputOutcome = "automatic" | "replaced" | "waited";

function* runInput(
  combat: Combat,
  decision: InputDecision,
  run: () => Operation<void>,
  alternate?: InputCandidate,
): Decision<void> {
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
    yield* combat.withInput(id, run);
  } else {
    yield* resolveDecision(run());
  }
  if (alternate?.choice.kind === "special")
    yield* waitForAlternativeSpecial(
      combat,
      combat.specialResumeAt,
      decision.resume,
    );
}

function* waitForAlternativeSpecial(
  combat: Combat,
  until: number,
  resume?: InputResume,
): Decision<void> {
  const afterJoint: InputResume = function* (branch, outcome) {
    if (outcome === "waited")
      yield* waitForAlternativeSpecial(branch, until, resume);
    if (resume) yield* resume(branch, "replaced");
    else yield* runBattle(branch);
  };
  yield* waitAfterSpecial(combat, until, Infinity, afterJoint);
}

function* decide(
  combat: Combat,
  automatic: InputChoice,
  reason: string,
  run: () => Operation<void>,
  nextAction?: Action,
  resume?: InputResume,
): Decision<InputOutcome> {
  const { trace } = combat;
  const search = branchDecisions.get(combat);
  if (!trace) {
    if (search) yield* search({ automatic, reason, nextAction, resume });
    yield* resolveDecision(run());
    return "automatic";
  }
  const id = trace.decisions.length + 1;
  const inputs = yield* candidates(combat, nextAction);
  const decision = { automatic, reason, inputs, resume };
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
  } else if (search) yield* search(decision);
  yield* runInput(
    combat,
    decision,
    alternate ? () => executeCandidate(combat, alternate.input) : run,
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
) => Decision<BuffRequest | undefined>;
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
type Rotation = (combat: Combat) => Operation<readonly PlannedAction[]>;
type RotationChange = { rotation: Rotation; markRequirement?: MarkDemand };
type RotationSpecial = {
  priority: number;
  next?: PlannedAction;
  afterUse?: (combat: Combat) => Decision<RotationChange>;
};

type BreakChoice = { kind: "action"; action: Action } | { kind: "special" };

type RotationOptions = {
  markRequirement?: MarkDemand;
  prioritizeRotation?: boolean;
  priority?: number;
  special?: RotationSpecial;
  markRequirements?: readonly MarkRequest[];
  breakChoice?: BreakChoice;
  openingRotationChosen?: boolean;
  recipientRotationSelected?: boolean;
  resume?: RotationResume;
};

type RotationProgress = RotationChange & {
  remaining?: readonly PlannedAction[];
  previous?: Action;
  followUpDeadline?: number;
  finalJointFollowUps: boolean;
  special?: RotationSpecial;
  specialHoldUntil?: number;
  specialResumeAt?: number;
  heldAction?: { action: Action; until: number };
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

function* nextInput(
  combat: Combat,
  support?: Visit,
  active: ActiveInput = { kind: "rotation", priority: Infinity },
  canSwitch = combat.inputReady(),
): Decision<Input> {
  if (support && support.priority < Math.min(jointPriority, active.priority))
    return { kind: "support", priority: support.priority, visit: support };
  if (active.priority < jointPriority) return active;
  const joint = yield* nextJointAttack(combat);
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

function* performJointInput(
  combat: Combat,
  joint: JointAttackInput,
  nextAction?: Action,
  resume?: InputResume,
): Decision<InputOutcome> {
  if (joint.readyAt > combat.time) {
    if (joint.handoff) combat.holdJointAttack(joint.handoff);
    combat.wait(joint.readyAt);
    return "automatic";
  }
  if (joint.member !== combat.active) return "automatic";
  return yield* decide(
    combat,
    jointChoice,
    joint.handoff
      ? "Planned Star Link handoff is ready"
      : "Star Link is ready and takes priority",
    function* () {
      if (joint.handoff) combat.holdJointAttack(joint.handoff);
      yield* startJointInput(combat, joint);
    },
    nextAction,
    resume,
  );
}

function* waitForInput(
  combat: Combat,
  priority: number,
  until = combat.actionDeadline,
  resume?: InputResume,
): Decision<boolean> {
  const input = yield* nextInput(
    combat,
    undefined,
    { kind: "rotation", priority },
    false,
  );
  if (input.kind === "joint" && input.joint.readyAt <= until)
    return (
      (yield* performJointInput(combat, input.joint, undefined, resume)) ===
      "replaced"
    );
  combat.wait(until);
  return false;
}

function* waitAfterSpecial(
  combat: Combat,
  resumeAt: number,
  priority: number,
  resume?: InputResume,
): Decision<boolean> {
  while (
    !combat.stopped &&
    combat.time < Math.min(resumeAt, combat.actionDeadline)
  ) {
    if (yield* waitForInput(combat, priority, resumeAt, resume)) return true;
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

function* planMemberActions(
  combat: Combat,
  recipient: Member,
  visit?: Visit,
): Decision<MemberPlan | undefined> {
  if (recipient !== combat.main)
    visit ??= yield* supportVisit(combat, recipient);
  if (recipient !== combat.main && !visit) return;
  return {
    recipient,
    rotation: visit && visitRotation(visit),
    special: visit ? visit.special : recipient.kibo.special,
  };
}

function* memberRotation(
  combat: Combat,
  plan: MemberPlan,
): Decision<readonly PlannedAction[]> {
  return plan.rotation ?? (yield* rotationFor(combat, plan.recipient));
}

type MarkPlan = {
  original: SupportOrder;
  plan: MarkDemand;
  requests: MarkDemand[];
};

function* markDemandPlan(
  combat: Combat,
  recipient: Member,
  visit?: Visit,
  reenterVia?: Member,
): Decision<MarkPlan | undefined> {
  const actions = yield* planMemberActions(combat, recipient, visit);
  if (!actions) return;
  const plan = { ...actions, reenterVia };
  const original = yield* evaluateSupportOrder(combat, [], plan, {
    allRequests: true,
  });
  return {
    original,
    plan: { ...plan, missing: {}, consumed: 0 },
    requests: markDemands(
      plan,
      [...original.requests, ...original.requirements],
      original.recipientRotation,
    ),
  };
}

function markDemands(
  plan: MemberPlan,
  requests: readonly MarkRequest[],
  plannedRotation: readonly Action[],
): MarkDemand[] {
  const missing = requests.filter(({ missing }) => Object.keys(missing).length);
  return missing.map((request) => ({
    ...plan,
    ...request,
    request,
    plannedRotation,
  }));
}

function* missingMarkDemands(
  combat: Combat,
  recipient: Member,
  visit?: Visit,
): Decision<MarkDemand[]> {
  const plan = yield* planMemberActions(combat, recipient, visit);
  if (!plan) return [];
  const { requests, plannedRotation } = yield* markRequestsForPlan(
    combat,
    plan,
  );
  return markDemands(plan, requests, plannedRotation);
}

function* markRequestsForPlan(
  combat: Combat,
  plan: MemberPlan,
  omitReservedGrants = false,
) {
  const {
    requests,
    requirements,
    recipientRotation,
    recipientSpecialUsed,
    requestPrefixes,
  } = yield* evaluateSupportOrder(combat, [], plan, {
    allRequests: true,
    explicit: true,
    omitReservedGrants,
  });
  const recorded = [...requests];
  for (const request of requirements) {
    const { plannedActions } = request;
    if (
      plannedActions &&
      recipientSpecialUsed &&
      plan.special &&
      canSupplyMarks(
        combat,
        plan.recipient.kibo.actor,
        plan.special,
        request.missing,
      ) &&
      requirements.some(
        (other) => other !== request && other.plannedActions === plannedActions,
      )
    ) {
      const earlier = yield* evaluateSupportOrder(
        combat,
        [],
        {
          recipient: plan.recipient,
          rotation: [
            ...recipientRotation.slice(0, requestPrefixes.get(request) ?? 0),
            ...plannedActions,
          ],
        },
        { explicit: true, allRequests: true, omitReservedGrants },
      );
      if ((findMarkRequest(earlier.requests, request)?.consumed ?? 0) > 0)
        continue;
    }
    recorded.push(request);
  }
  const missing = recorded.filter(
    ({ missing, pendingOrder }) =>
      pendingOrder === undefined && Object.keys(missing).length,
  );
  return { requests: missing, plannedRotation: recipientRotation };
}

function* planSupportVisit(
  combat: Combat,
  member: Member,
  demand?: MarkDemand,
  considersBuffs = false,
): Decision<SupportVisitPlan> {
  const { character, kibo } = member;
  const missing =
    demand && Object.keys(demand.missing).length ? demand.missing : undefined;
  const wantsFieldTime =
    member === combat.main || character.wantsFieldTime?.(combat, member);
  const rotation =
    wantsFieldTime || missing || considersBuffs
      ? yield* rotationFor(combat, member, missing)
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
      ? yield* suppliedMarks(combat, [markSupplier], demand)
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
    (yield* suppliedMarks(
      combat,
      [{ ...candidate, rotation: standaloneUltimateRotation }],
      remainingDemand,
    ))
      ? standaloneUltimateRotation
      : undefined;
  const specialForMarks =
    !ultimateRotationForMarks &&
    extraSpecial &&
    remainingDemand &&
    Object.keys(remainingDemand.missing).length &&
    (yield* suppliedMarks(
      combat,
      [{ ...candidate, special: extraSpecial }],
      remainingDemand,
    ))
      ? extraSpecial
      : undefined;
  let needsMarks = false;
  if (missing && !requestsFieldTime && !suppliesMarks) {
    const grantsRequiredMarks = (action: Action) =>
      [
        ...actionHits(combat, actor, action),
        ...actionHitsAfterEnd(combat, actor, action),
      ].some(({ grantsMarksOnConsume }) =>
        elements.some(
          (element) => missing[element] && grantsMarksOnConsume?.[element],
        ),
      );
    for (const step of rotation) {
      if (!(yield* resolveActions(combat, step)).some(grantsRequiredMarks))
        continue;
      needsMarks = true;
      break;
    }
  }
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

function* chooseSupportVisit(
  combat: Combat,
  plan: SupportVisitPlan,
  requestsBuff?: RequestBuff,
): Decision<Visit | undefined> {
  const { member, ordinary, readySpecial, canTriggerSupport, supportRotation } =
    plan;
  if (!requestsBuff) return ordinary;
  if (ordinary && readySpecial && !ordinary.special) {
    const withSpecial = {
      ...ordinary,
      special: readySpecial,
      buffSpecialOnly: true,
    };
    const request = yield* requestsBuff(
      { ...withSpecial, priority: buffPriority },
      true,
    );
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
    const alternatives = yield* supportRotationsFor(combat, member);
    const candidates: Visit[] = alternatives.flatMap(({ effect, rotation }) =>
      effect && !ordinary?.markRequirement
        ? [{ ...base, rotation, supportEffect: effect }]
        : [],
    );
    if (ordinary || combat.active !== member) candidates.push(base);
    if (!ordinary && readySpecial)
      candidates.push({
        ...base,
        special: readySpecial,
        buffSpecialOnly: true,
      });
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
    const proposed = { ...visit, priority: buffPriority };
    const request = yield* requestsBuff(proposed);
    if (request)
      return {
        ...proposed,
        buffSuppliers: request.suppliers,
        renewalReasons:
          ordinary && !ordinary.needsMarks ? undefined : request.renewalReasons,
      };
  }
  return ordinary;
}

function* supportVisit(
  combat: Combat,
  member: Member,
  demand?: MarkDemand,
): Decision<Visit | undefined> {
  return (yield* planSupportVisit(combat, member, demand)).ordinary;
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
  requestPrefixes: ReadonlyMap<MarkRequest, number>;
  recipientSpecialUsed: boolean;
  hasMarkSupplier: boolean;
  incidentalInputs: ReadonlyMap<Member, ReadonlySet<string>>;
  kiboTriggerCasts: readonly (readonly number[] | undefined)[];
  kiboSpecialCasts: readonly (number | undefined)[];
  transitionCasts: ReadonlySet<number>;
};

type OrderOptions = {
  allRequests?: boolean;
  pursuitFollowUp?: { actor: Actor; action: Action };
  pursuitOnly?: boolean;
  explicit?: boolean;
  omitReservedGrants?: boolean;
  supplies?: Readonly<Marks>;
  skipInputs?: OrderExecution["skipInputs"];
  breakChoice?: BreakChoice;
};

type OrderExecution = {
  visits: readonly Visit[];
  recipient: MemberPlan;
  explicit: boolean;
  breakChoice?: BreakChoice;
  skipInputs?: ReadonlyMap<Member, ReadonlySet<string>>;
  startRecipient(cast: number): void;
};

type OrderCasts = Pick<SupportOrder, "kiboTriggerCasts" | "kiboSpecialCasts">;

type BattleCommand =
  | { type: "order"; order: OrderExecution }
  | { type: "support"; visit: Visit }
  | { type: "renewal"; visit: Visit; hooks: SupportVisitHooks }
  | {
      type: "alternative";
      branch: BranchContext;
      depth: number;
      budget: number;
      first: BranchInput;
    };

export type BattleInstruction = { kind: "battle"; command: BattleCommand };

function* battleStep<T = void>(command: BattleCommand): Decision<T> {
  return (yield { kind: "battle", command }) as T;
}

function* executeBattle(
  combat: Combat,
  { command }: BattleInstruction,
): Decision<unknown> {
  switch (command.type) {
    case "order":
      return yield* performOrder(combat, command.order);
    case "support":
      return yield* performSupportVisit(combat, command.visit);
    case "renewal":
      yield* performSupportVisit(combat, command.visit);
      return yield* runBattle(combat, command.hooks, command.visit.member);
    case "alternative":
      return yield* evaluateBranches(
        combat,
        command.branch,
        command.depth,
        command.budget,
        command.first,
      );
  }
}

function* evaluateSupportOrder(
  combat: Combat,
  visits: readonly Visit[],
  main: MemberPlan & { request?: MarkRequest },
  {
    allRequests = main.request !== undefined,
    pursuitFollowUp,
    pursuitOnly = false,
    explicit = false,
    omitReservedGrants = false,
    supplies,
    skipInputs,
    breakChoice,
  }: OrderOptions = {},
): Decision<SupportOrder> {
  const firstNewCast = combat.timeline.length;
  const hits: ObservedHit[] = [];
  const consumption: MarkConsumption[] = [];
  const requests: MarkRequest[] = [];
  const requirements: MarkRequest[] = [];
  const occurrences = new Map<string, Map<MarkRequest["phase"], number>>();
  const ultimateCasts: number[] = [];
  const recipientRotation: Action[] = [];
  const requestPrefixes = new Map<MarkRequest, number>();
  let recipientSpecialUsed = false;
  let recipientStart = Infinity;
  let firstAttackAt = Infinity;
  const recipient = main.recipient;
  const { actor, onEntry } = recipient.character;
  let hasMarkSupplier = false;
  const incidentalInputs = new Map<Member, Set<string>>();
  const supplierInputs = new Map<number, { member: Member; action: Action }>();
  const standaloneVisits = visits.filter(
    ({ buffSpecialOnly, rotation }) => buffSpecialOnly && !rotation,
  );
  const transitionCasts = new Set<number>();
  const suppliers =
    supplies &&
    new Map(
      visits.flatMap(
        ({ member }) =>
          [
            [member.character.actor, member],
            [member.kibo.actor, member],
          ] as const,
      ),
    );
  const belongsToRecipient = (source: Actor) =>
    source === actor ||
    (!recipient.disabledKibo && source === recipient.kibo.actor);
  const recipientAttack = (hit: ObservedHit) =>
    hit.cast >= recipientStart &&
    hit.actor === actor &&
    hit.phase !== "joint" &&
    (hit.hit.multiplier > 0 || hit.canDamageStance);
  const pursuitObserved: CombatStop = (branch) =>
    Number.isFinite(firstAttackAt) &&
    (branch.time > firstAttackAt ||
      (!branch.hasPendingEventsAt(firstAttackAt) &&
        !branch.inputReady({ category: "星響スキル" }) &&
        !branch.inputReady() &&
        !branch.availableJointAttack()));
  const recordRequest = (request: MarkRequest, list: MarkRequest[]) => {
    const actionId = JSON.stringify([request.actorId, request.attack?.id]);
    let phases = occurrences.get(actionId);
    if (!phases) {
      phases = new Map();
      occurrences.set(actionId, phases);
    }
    const occurrence = phases.get(request.phase) ?? 0;
    phases.set(request.phase, occurrence + 1);
    if (allRequests || !requests.length || list === requirements) {
      const observed = { ...request, occurrence };
      list.push(observed);
      if (list === requirements)
        requestPrefixes.set(observed, recipientRotation.length);
    }
  };
  const observe: CombatObserver = {
    observesHit: (source, hit) =>
      !explicit || (belongsToRecipient(source) && !!hit.consumes),
    observesHitBuffs: (source) =>
      !explicit && !pursuitOnly && belongsToRecipient(source),
    markGrant:
      suppliers &&
      ((cast, element, declared) => {
        if (declared || !supplies?.[element]) return;
        const source = supplierInputs.get(cast);
        if (!source) return;
        const { member, action } = source;
        let inputs = incidentalInputs.get(member);
        if (!inputs) {
          inputs = new Set();
          incidentalInputs.set(member, inputs);
        }
        inputs.add(action.id);
      }),
    cast(state, event) {
      const { actor: source, action, at, cast } = event;
      if (
        standaloneVisits.some(
          ({ member: { character } }) =>
            source === character.actor &&
            (action === character.onEntry || action === character.onExit),
        )
      )
        transitionCasts.add(cast);
      const supplier = suppliers?.get(source);
      if (supplies && supplier) {
        if (canSupplyMarks(state, source, action, supplies))
          hasMarkSupplier = true;
        else if (
          source === supplier.character.actor &&
          action !== supplier.character.onEntry &&
          action !== supplier.character.onExit
        )
          supplierInputs.set(cast, { member: supplier, action });
      }
      if (cast >= recipientStart) {
        if (source === actor && action !== onEntry)
          recipientRotation.push(action);
        if (source === recipient.kibo.actor && action === main.special)
          recipientSpecialUsed = true;
      }
      if (source === actor && action.category === "星極スキル")
        ultimateCasts.push(cast);
      if (pursuitOnly || !belongsToRecipient(source)) return;
      const alternatives = action.heldMarkAlternatives;
      if (!alternatives) return;
      const hasMarks = holdsAnyMarks(alternatives, (element) =>
        state.countMarks(element),
      );
      const missing: Marks = {};
      if (!hasMarks)
        for (const element of elements) {
          const required = alternatives[element];
          if (required) missing[element] = required - state.countMarks(element);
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
      if (pursuitOnly) {
        if (recipientAttack(hit) && hit.action !== onEntry)
          firstAttackAt = Math.min(firstAttackAt, hit.at);
        return;
      }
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
  };

  const { casts, branch } = yield* project(
    combat,
    (function* (): Decision<{ casts: OrderCasts; branch: CombatState }> {
      const casts = yield* battleStep<OrderCasts>({
        type: "order",
        order: {
          visits,
          recipient: main,
          explicit,
          breakChoice,
          skipInputs,
          startRecipient(cast) {
            recipientStart = cast;
          },
        },
      });
      return { casts, branch: yield* projectedState() };
    })(),
    {
      observe,
      omitReservedMarkGrants: omitReservedGrants,
      continueAfterDeadline: explicit,
      stopWhen: pursuitOnly ? pursuitObserved : undefined,
    },
  );
  const { kiboTriggerCasts, kiboSpecialCasts } = casts;
  if (standaloneVisits.length)
    for (let cast = firstNewCast; cast < branch.timeline.length; cast++) {
      const { action } = branch.timeline[cast];
      if (action === "出場" || action === "交代") transitionCasts.add(cast);
    }
  const attacks = hits.filter(recipientAttack);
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
    requestPrefixes,
    recipientSpecialUsed,
    hasMarkSupplier,
    incidentalInputs,
    kiboTriggerCasts,
    kiboSpecialCasts,
    transitionCasts,
  };
}

function* performOrder(
  combat: Combat,
  {
    visits,
    recipient: main,
    explicit,
    breakChoice,
    skipInputs,
    startRecipient,
  }: OrderExecution,
): Decision<OrderCasts> {
  const enter = (member: Member) => {
    if (combat.active !== member) combat.clearJointHandoff();
    return enterMember(combat, member);
  };
  const kiboTriggerCasts: (number[] | undefined)[] = [];
  const kiboSpecialCasts: (number | undefined)[] = [];
  for (const [index, visit] of visits.entries()) {
    const { member, special } = visit;
    if (!enter(member)) break;
    const firstCast = combat.timeline.length;
    if (explicit)
      yield* performExplicitRotation(
        combat,
        member,
        visitRotation(visit),
        special,
        skipInputs?.get(member),
      );
    else
      yield* performSupportVisit(
        combat,
        visit,
        undefined,
        index === 0 ? breakChoice : undefined,
      );
    if (visit.wantsSkill && !visit.rotation) {
      const casts: number[] = [];
      for (let cast = firstCast; cast < combat.timeline.length; cast++)
        if (combat.timeline[cast].actor === member.character.actor)
          casts.push(cast);
      if (casts.length) kiboTriggerCasts[index] = casts;
    }
    if (special && visit.buffSpecialOnly)
      for (let cast = firstCast; cast < combat.timeline.length; cast++) {
        const entry = combat.timeline[cast];
        if (
          entry.actor === member.kibo.actor &&
          entry.action === special.name
        ) {
          kiboSpecialCasts[index] = cast;
          break;
        }
      }
  }
  const { recipient, reenterVia } = main;
  if (!visits.length && combat.active === recipient && reenterVia)
    enter(reenterVia);
  const continues = combat.active === recipient;
  if (waitForMemberInput(combat, recipient)) {
    const prioritizeRotation =
      !explicit && !continues && (yield* prioritizeMainDuringBreak(combat));
    startRecipient(combat.timeline.length);
    if (!continues) {
      combat.clearJointHandoff();
      combat.switchTo(recipient, { waitForEffects: false });
    }
    if (explicit)
      yield* performExplicitRotation(
        combat,
        recipient,
        yield* memberRotation(combat, main),
        main.special,
      );
    else
      yield* performMainRotation(combat, main, {
        prioritizeRotation,
        recipientRotationSelected: true,
      });
  }
  for (
    let nextHit = combat.lastHitAtThrough(combat.actionDeadline);
    !combat.stopped && nextHit !== undefined;
    nextHit = combat.lastHitAtThrough(combat.actionDeadline)
  )
    combat.advanceUntil(nextHit);
  return { kiboTriggerCasts, kiboSpecialCasts };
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

function canSupplyMarks(
  combat: CombatState,
  actor: Actor,
  action: Action,
  missing: Readonly<Marks>,
): boolean {
  const matches = (grant: Action["grantsMarks"] | "repeatLast") =>
    Boolean(
      grant &&
        (typeof grant !== "object" ||
          elements.some((element) => missing[element] && grant[element])),
    );
  return (
    matches(action.grantsMarks) ||
    matches(action.grantsMarksOnEnd) ||
    [
      ...actionHits(combat, actor, action),
      ...actionHitsAfterEnd(combat, actor, action),
    ].some(
      (hit) =>
        matches(hit.grantsMarks) ||
        matches(hit.grantsMarksOnConsume) ||
        matches(hit.refundsMarks),
    )
  );
}

function* suppliedMarks(
  combat: Combat,
  visits: readonly Visit[],
  demand: MarkDemand,
  input?: Action,
): Decision<MarkRequest | undefined> {
  const { request, recipient } = demand;
  if (!request) return;

  const rotation: PlannedAction[] = [...(demand.plannedRotation ?? [])];
  if (
    request.attack &&
    request.pendingOrder === undefined &&
    request.actorId === recipient.character.actor.id &&
    request.attack !== recipient.character.onEntry &&
    request.occurrence >=
      rotation.filter(
        (action) =>
          typeof action !== "function" && action.id === request.attack?.id,
      ).length
  )
    rotation.push(...(request.plannedActions ?? [request.attack]));
  const plan = { ...demand, rotation };
  const shortage = (marks: Marks) =>
    elements.reduce((total, element) => total + (marks[element] ?? 0), 0);
  const improves = (
    after: MarkRequest,
    before: Pick<MarkRequest, "consumed" | "missing">,
  ) =>
    after.consumed > before.consumed ||
    shortage(after.missing) < shortage(before.missing);

  const options = { explicit: true, allRequests: true };
  const evaluated = yield* evaluateSupportOrder(combat, visits, plan, {
    ...options,
    supplies: demand.missing,
  });
  if (!evaluated.hasMarkSupplier) return;
  const after = evaluated.requests;
  const next = findMarkRequest(after, request);
  if (!next || !improves(next, demand)) return;
  const withoutInput = input
    ? visits.map((visit) => ({
        ...visit,
        rotation: visitRotation(visit).filter((action) => action !== input),
      }))
    : [];
  const before = (yield* evaluateSupportOrder(
    combat,
    withoutInput,
    plan,
    options,
  )).requests;
  const without = findMarkRequest(before, request);
  if (!without || !improves(next, without)) return;
  if (evaluated.incidentalInputs.size) {
    const replay = yield* evaluateSupportOrder(combat, visits, plan, {
      ...options,
      skipInputs: evaluated.incidentalInputs,
    });
    const eligible = findMarkRequest(replay.requests, request);
    if (
      !eligible ||
      !improves(eligible, demand) ||
      !improves(eligible, without)
    )
      return;
  }
  const conflicts = before.some((other) => {
    if (other === without || !other.consumed) return false;
    const changed = findMarkRequest(after, other);
    return changed && changed.consumed < other.consumed;
  });
  if (conflicts) return;
  return next;
}

function* markSuppliers(
  combat: Combat,
  demand: MarkDemand,
  recipients: readonly Member[] = [demand.recipient],
  plannedVisits?: ReadonlyMap<Member, SupportVisitPlan>,
  firstOnly = false,
): Decision<MarkSupply[]> {
  const supplies: MarkSupply[] = [];
  if (!Object.keys(demand.missing).length) return supplies;
  const main = combat.main;
  const members = [...combat.members.filter((member) => member !== main), main];
  for (const member of members) {
    if (recipients.includes(member)) continue;
    const plannedVisit = plannedVisits?.get(member);
    const candidate = plannedVisit
      ? plannedVisit.ordinary
      : yield* supportVisit(combat, member, demand);
    if (!candidate) continue;
    const planned = candidate.rotation ?? [];
    const plans: Visit[] = [];
    if (member === main) {
      const protectsFollowUp = main.character.protectsFollowUp;
      const resolved: (readonly Action[])[] = [];
      for (const action of planned)
        resolved.push(yield* resolveActions(combat, action));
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
      const direct = yield* suppliedMarks(combat, [supplier], demand);
      if (direct) {
        supplies.push([supplier]);
        if (firstOnly) return supplies;
      }
      if (recipients.length + 1 >= members.length) continue;
      const used = [...recipients, member];
      for (const request of yield* missingMarkDemands(
        combat,
        member,
        supplier,
      )) {
        for (const supply of yield* markSuppliers(combat, request, used)) {
          const order = [...supply, supplier] as const;
          if (yield* suppliedMarks(combat, order, demand)) {
            supplies.push(order);
            if (firstOnly) return supplies;
          }
        }
      }
      if (direct && Object.keys(direct.missing).length) {
        for (const supply of yield* markSuppliers(
          combat,
          demand,
          used,
          plannedVisits,
        )) {
          const order = [supplier, ...supply] as const;
          if (yield* suppliedMarks(combat, order, demand)) {
            supplies.push(order);
            if (firstOnly) return supplies;
          }
        }
      }
    }
  }
  return supplies;
}

function* planSupportVisits(
  combat: Combat,
  supports: readonly Member[],
  requests: readonly MarkDemand[],
  considersBuffs: boolean,
): Decision<SupportPlans[]> {
  const [firstRequest] = requests;
  if (!firstRequest) {
    const result: SupportPlans[] = [];
    for (const member of supports)
      result.push({
        preferred: yield* planSupportVisit(
          combat,
          member,
          undefined,
          considersBuffs,
        ),
      });
    return result;
  }

  const plannedByRequest = new Map<MarkDemand, Map<Member, SupportVisitPlan>>();
  const candidates: {
    member: Member;
    first: SupportVisitPlan;
    selected?: SupportVisitPlan;
  }[] = [];
  for (const member of supports) {
    const first = yield* planSupportVisit(combat, member, firstRequest);
    let selected: SupportVisitPlan | undefined;
    for (const request of requests) {
      const plan =
        request === firstRequest
          ? first
          : yield* planSupportVisit(combat, member, request);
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
    candidates.push({ member, first, selected });
  }
  for (const [request, plans] of plannedByRequest) {
    const waiting = candidates.filter(
      ({ member, selected }) =>
        !selected && plans.get(member)?.ordinary?.needsMarks,
    );
    if (!waiting.length) continue;
    for (const supply of yield* markSuppliers(
      combat,
      request,
      undefined,
      plans,
    )) {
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
  improvesSupport = false,
): boolean {
  return (
    prepared.canAttack &&
    (prepared.pursuit > original.pursuit ||
      (prepared.pursuit === original.pursuit && improvesSupport))
  );
}

function prioritizeFirstVisit(visits: readonly Visit[]): readonly Visit[] {
  const [first, ...following] = visits;
  return first && first.priority !== buffPriority
    ? [{ ...first, priority: buffPriority }, ...following]
    : visits;
}

function* preparePursuit(
  combat: Combat,
  supportPlans: readonly SupportPlans[],
  visits: readonly Visit[],
  main: MarkDemand,
  withoutPreparation: SupportOrder,
): Decision<Visit | undefined> {
  if (
    combat.isEnemyBroken ||
    !combat.hasBreakBonus ||
    combat.pursuitStacks >= breakPursuitLimit
  )
    return;

  const original = visits.length
    ? yield* evaluateSupportOrder(combat, prioritizeFirstVisit(visits), main, {
        pursuitOnly: true,
      })
    : withoutPreparation;
  let best = original;
  let selected = prefersSupportOrder(withoutPreparation, original)
    ? visits
    : undefined;
  const candidates: {
    visit: Visit;
    followUp?: { before?: Visit; action: Action };
  }[] = [];
  for (const { preferred, firstDemand } of supportPlans) {
    const plan = firstDemand ?? preferred;
    const { member } = plan;
    const visit =
      plan.ordinary ??
      visits.find((visit) => visit.member === member && !visit.buffSuppliers) ??
      (yield* chooseSupportVisit(combat, plan, function* (candidate) {
        const request = yield* planMemberActions(combat, member, candidate);
        if (request && (yield* hasPursuitActions(combat, request))) return {};
      }));
    if (visit) candidates.push({ visit });
    const followUp = member.character.pursuitFollowUp;
    if (!followUp) continue;
    const base = visit ?? { member, priority: buffPriority, wantsSkill: false };
    const extended = {
      ...base,
      rotation: [...(base.rotation ?? []), followUp],
    };
    candidates.push({
      visit: extended,
      followUp: { before: visit, action: followUp },
    });
  }
  for (const { visit, followUp } of candidates) {
    const { member } = visit;
    const request = yield* planMemberActions(combat, member, visit);
    if (!request || !(yield* hasPursuitActions(combat, request))) continue;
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
    for (const requirement of yield* missingMarkDemands(combat, member, visit))
      for (const supply of yield* markSuppliers(combat, requirement))
        orders.push([...supply, visit]);
    for (const order of orders) {
      const prepared = yield* evaluateSupportOrder(
        combat,
        prioritizeFirstVisit(order),
        main,
        {
          pursuitOnly: true,
          pursuitFollowUp: followUp && {
            actor: member.character.actor,
            action: followUp.action,
          },
        },
      );
      if (prepared.pursuit <= withoutPreparation.pursuit) continue;
      if (followUp) {
        if (!prepared.followUpPursuit) continue;
        const withoutFollowUp = order.flatMap((step) =>
          step !== visit ? [step] : followUp.before ? [followUp.before] : [],
        );
        if (
          prepared.pursuit <=
          (yield* evaluateSupportOrder(
            combat,
            prioritizeFirstVisit(withoutFollowUp),
            main,
            {
              pursuitOnly: true,
            },
          )).pursuit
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
    const withoutFirst = yield* evaluateSupportOrder(combat, following, main, {
      pursuitOnly: true,
    });
    if (!withoutFirst.canAttack || withoutFirst.pursuit < best.pursuit)
      renewalReasons = undefined;
  }
  return { ...first, priority: buffPriority, renewalReasons };
}

function* hasPursuitActions(
  combat: Combat,
  plan: MemberPlan,
): Decision<boolean> {
  const { actor, onEntry } = plan.recipient.character;
  const actions: Action[] = [];
  for (const step of yield* memberRotation(combat, plan))
    actions.push(...(yield* resolveActions(combat, step)));
  if (onEntry && combat.active !== plan.recipient) actions.unshift(onEntry);
  return actions.some((action) =>
    [
      ...actionHits(combat, actor, action),
      ...actionHitsAfterEnd(combat, actor, action),
    ].some((hit) => hit.consumes && buildsBreakPursuit(hit)),
  );
}

function* prioritizeMainDuringBreak(combat: CombatState): Decision<boolean> {
  const { actor, ultimate } = combat.main.character;
  return (
    combat.returnToMainForBreak ||
    Boolean(ultimate && (yield* readyDuringBreak(combat, actor, ultimate)))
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

function* nextSupport(
  combat: Combat,
  allowMarkSupply = true,
): Decision<Visit | undefined> {
  if (combat.members.length === 1) return;
  const main = combat.main;
  const { character } = main;
  const duringBreak = yield* prioritizeMainDuringBreak(combat);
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
    ? yield* markDemandPlan(
        combat,
        main,
        undefined,
        reenter ? supports[0] : undefined,
      )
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
  ): Decision<readonly ObservedBuff[]> {
    if (!markPlan) return [];
    const prepared =
      projected ?? (yield* evaluateSupportOrder(combat, visits, markPlan.plan));
    if (!prepared.canAttack) return [];
    reference ??= effects(markPlan.original).covers;
    const { character, kibo } = visit.member;
    const providers =
      specialOnly && visit.rotation
        ? [kibo.actor]
        : [character.actor, kibo.actor];
    const coverage = effects(prepared);
    const visitIndex = visits.indexOf(visit);
    const specialCast = prepared.kiboSpecialCasts[visitIndex];
    if (specialOnly && specialCast === undefined) return [];
    const accepts = (buff: ObservedBuff) => {
      const origin = buff.triggeredBy ?? buff.cast;
      return (
        (!specialOnly ||
          buff.cast === specialCast ||
          (!visit.rotation &&
            origin !== undefined &&
            prepared.transitionCasts.has(origin))) &&
        (!visit.supportEffect || visit.supportEffect === buff.id)
      );
    };
    if (!visit.wantsSkill || visit.rotation) {
      return [...coverage.providedBuffs(providers, accepts, reference)];
    }

    const casts = prepared.kiboTriggerCasts[visitIndex];
    if (!casts) return [];
    const triggered = (buff: ObservedBuff) =>
      accepts(buff) &&
      buff.triggeredBy !== undefined &&
      casts.includes(buff.triggeredBy);
    if (coverage.providedBuffs(providers, triggered, reference).next().done)
      return [];
    const withoutTrigger = effects(
      yield* evaluateSupportOrder(
        combat,
        visits.map((step) =>
          step === visit ? { ...step, wantsSkill: false } : step,
        ),
        markPlan.plan,
      ),
    ).covers;
    return [
      ...coverage.providedBuffs(
        providers,
        triggered,
        (id, buff) => !!reference?.(id, buff) || withoutTrigger(id, buff),
      ),
    ];
  }
  const requestsBuff = demand
    ? function* (
        visit: Visit,
        specialOnly?: boolean,
      ): Decision<BuffRequest | undefined> {
        const direct = buffRequest(
          combat,
          yield* providedBuffs(visit, [visit], specialOnly),
        );
        if (direct) return direct;
        const suppliers: MarkSupply[] = [];
        for (const request of yield* missingMarkDemands(
          combat,
          visit.member,
          visit,
        ))
          for (const supply of yield* markSuppliers(combat, request))
            if (
              (yield* providedBuffs(
                visit,
                [
                  { ...supply[0], priority: visit.priority },
                  ...supply.slice(1),
                  visit,
                ],
                specialOnly,
              )).length
            )
              suppliers.push(supply);
        if (suppliers.length) return { suppliers };
      }
    : undefined;
  const supportPlans = yield* planSupportVisits(
    combat,
    supports,
    requests,
    requestsBuff !== undefined,
  );
  const visits: Visit[] = [];
  for (const { preferred } of supportPlans) {
    const visit = yield* chooseSupportVisit(combat, preferred, requestsBuff);
    if (visit) visits.push(visit);
  }
  visits.sort((a, b) => a.priority - b.priority);
  if (duringBreak) {
    if (!markPlan) return;
    for (const visit of visits) {
      if (visit.buffSuppliers) continue;
      const preparation = yield* supportForBreak(combat, visit, markPlan);
      if (preparation) return preparation;
    }
    return;
  }
  const preparation =
    markPlan &&
    (yield* preparePursuit(
      combat,
      supportPlans,
      visits,
      requests[0] ?? markPlan.plan,
      markPlan.original,
    ));
  const candidate = preparation ?? visits[0];
  const pendingRequirements =
    candidate && !candidate.buffSuppliers
      ? yield* pendingMarkRequirements(combat, candidate.member, candidate)
      : undefined;
  const visit =
    candidate && pendingRequirements?.length
      ? { ...candidate, markRequirements: pendingRequirements }
      : candidate;
  if (visit?.buffSuppliers && demand) {
    const following = visits.filter((other) => other.member !== visit.member);
    const original = yield* evaluateSupportOrder(
      combat,
      [visit, ...following],
      demand,
    );
    const originalProvidesBuff =
      (yield* providedBuffs(visit, [visit, ...following], undefined, original))
        .length > 0;
    for (const supply of visit.buffSuppliers) {
      const order = [
        { ...supply[0], priority: visit.priority },
        ...supply.slice(1),
        visit,
        ...following.filter(
          (other) =>
            !supply.some((supplier) => supplier.member === other.member),
        ),
      ];
      const prepared = yield* evaluateSupportOrder(combat, order, demand, {
        allRequests: visit.needsMarks,
      });
      if (!prepared.canAttack || prepared.pursuit < original.pursuit) continue;
      const request =
        prepared.pursuit === original.pursuit && !originalProvidesBuff
          ? buffRequest(
              combat,
              yield* providedBuffs(visit, order, undefined, prepared),
            )
          : undefined;
      if (prefersSupportOrder(original, prepared, request !== undefined))
        return {
          ...supply[0],
          priority: visit.priority,
          renewalReasons: request?.renewalReasons,
        };
    }
  } else if (visit && demand) {
    for (const requirement of yield* missingMarkDemands(
      combat,
      visit.member,
      visit,
    )) {
      const [supply] = yield* markSuppliers(
        combat,
        requirement,
        undefined,
        undefined,
        true,
      );
      if (!supply) continue;
      if (
        requirement.request?.plannedActions &&
        requirement.special &&
        canSupplyMarks(
          combat,
          requirement.recipient.kibo.actor,
          requirement.special,
          requirement.missing,
        )
      ) {
        const recipient = yield* evaluateSupportOrder(
          combat,
          supply,
          requirement,
          {
            explicit: true,
            allRequests: true,
          },
        );
        if (
          recipient.recipientSpecialUsed &&
          !findMarkRequest(recipient.requests, requirement.request)
        )
          continue;
      }
      return {
        ...supply[0],
        priority: visit.priority,
        renewalReasons: visit.renewalReasons,
      };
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

function* useSupportAction(
  combat: Combat,
  member: Member,
  action: Action,
  markRequirement: MarkDemand | undefined,
  remaining: readonly PlannedAction[],
): Decision<boolean> {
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
      (yield* suppliedMarks(combat, [visit([action])], markRequirement)) ??
        (remaining.length &&
          (yield* suppliedMarks(
            combat,
            [visit([action, ...remaining])],
            markRequirement,
            action,
          ))),
    );
  }
  const withAction = yield* observeMarkInput(combat, actor, action);
  const without = yield* markStockAt(combat, withAction.at);
  return elements.some(
    (element) => withAction.stock[element] > without[element],
  );
}

function* supportForBreak(
  combat: Combat,
  visit: Visit,
  markPlan?: MarkPlan,
  breakChoice?: BreakChoice,
): Decision<Visit | undefined> {
  markPlan ??= yield* markDemandPlan(combat, combat.main);
  if (!markPlan) return;
  const { plan: demand, original, requests } = markPlan;
  const breakEnd = combat.battleTimeAt(combat.breakDamageEnd);
  const prepared = yield* evaluateSupportOrder(combat, [visit], demand, {
    allRequests: !!requests.length,
    breakChoice,
  });
  if (
    !prepared.inBreak ||
    !prepared.canAttack ||
    prepared.pursuit < original.pursuit
  )
    return;
  if (prepared.pursuit > original.pursuit)
    return { ...visit, renewalReasons: undefined };
  const recipients = [combat.main.character.actor];
  const providers = [visit.member.character.actor, visit.member.kibo.actor];
  const effects = ({ hits, firstNewCast }: SupportOrder) =>
    supportCoverage(
      hits.filter(({ battleAt }) => battleAt < breakEnd),
      recipients,
      firstNewCast,
    );
  const request = buffRequest(
    combat,
    effects(prepared).providedBuffs(
      providers,
      undefined,
      effects(original).covers,
    ),
  );
  if (request && !request.renewalReasons)
    return { ...visit, renewalReasons: undefined };
  if (compareMarkConsumption(original.consumption, prepared.consumption))
    for (const demand of requests)
      if (yield* suppliedMarks(combat, [visit], demand))
        return { ...visit, renewalReasons: undefined };
  if (request) return { ...visit, renewalReasons: request.renewalReasons };
}

function* pendingMarkRequirements(
  combat: Combat,
  member: Member,
  visit?: Visit,
): Decision<readonly MarkRequest[] | undefined> {
  if (
    combat.isEnemyBroken ||
    !combat.pendingMarkRepeats(combat.actionDeadline).length
  )
    return;
  const plan = yield* planMemberActions(combat, member, visit);
  if (!plan) return;
  return (yield* markRequestsForPlan(combat, plan, true)).requests;
}

function* markReservationWait(
  combat: Combat,
  member: Member,
  action: Action,
  requests: readonly MarkRequest[],
): Decision<number | undefined> {
  const actor =
    action === member.kibo.special ? member.kibo.actor : member.character.actor;
  const until = yield* pendingMarkConflict(combat, actor, action, requests);
  if (until === undefined) return;
  const buffs = [...combat.activeBuffExpiries()].filter(
    (buff): buff is typeof buff & { target: string } =>
      buff.target === partyTarget || buff.target === actor.id,
  );
  if (!buffs.length) return until;
  const immediate = yield* observeMarkInput(combat, actor, action);
  const beforeExpiry = immediate.hits.filter((hit) =>
    buffs.some(
      (buff) => hit.battleAt < buff.expiresAt && affectsHit(buff, hit),
    ),
  );
  if (!beforeExpiry.length) return until;
  const delayed = yield* observeMarkInput(combat, actor, action, until);
  const losesBuff = beforeExpiry.some((hit) => {
    const after = delayed.hits.find(
      (next) => next.phase === hit.phase && next.index === hit.index,
    );
    return buffs.some(
      (buff) =>
        hit.battleAt < buff.expiresAt &&
        buff.expiresAt <= (after?.battleAt ?? Infinity) &&
        affectsHit(buff, hit),
    );
  });
  if (!losesBuff) return until;
}

function* performRotation(
  combat: Combat,
  member: Member,
  rotation: Rotation,
  {
    markRequirement,
    prioritizeRotation = false,
    priority = Infinity,
    special,
    markRequirements,
    breakChoice,
    openingRotationChosen = false,
    recipientRotationSelected = false,
    resume,
  }: RotationOptions = {},
  progress?: RotationProgress,
): Decision<boolean> {
  const { actor } = member.character;
  let remaining = progress?.remaining;
  let followUpDeadline = progress?.followUpDeadline;
  let previous = progress?.previous;
  let finalJointFollowUps = progress?.finalJointFollowUps ?? false;
  let specialHoldUntil = progress?.specialHoldUntil;
  let specialResumeAt = progress?.specialResumeAt;
  let heldAction = progress?.heldAction;
  if (progress) {
    markRequirement = progress.markRequirement;
    rotation = progress.rotation;
    special = progress.special;
  }
  const continuation = (): InputResume | undefined => {
    if (!resume || !branchDecisions.has(combat)) return;
    const progress: RotationProgress = {
      rotation,
      markRequirement,
      remaining,
      previous,
      followUpDeadline,
      finalJointFollowUps,
      special,
      specialHoldUntil,
      specialResumeAt,
      heldAction,
    };
    return function* (branch, outcome) {
      const completed =
        outcome === "waited" &&
        (yield* performRotation(
          branch,
          member,
          progress.rotation,
          { prioritizeRotation, priority, markRequirements, resume },
          progress,
        ));
      yield* resume(branch, completed);
    };
  };
  const finishSpecial = function* () {
    if (special?.afterUse) {
      const change = yield* special.afterUse(combat);
      rotation = change.rotation;
      markRequirement = change.markRequirement;
      remaining = undefined;
    }
    special = undefined;
    specialResumeAt = undefined;
    if (breakChoice?.kind === "special") breakChoice = undefined;
  };
  while (!combat.stopped && combat.time < combat.actionDeadline) {
    if (special && specialResumeAt !== undefined) {
      if (
        yield* waitAfterSpecial(
          combat,
          specialResumeAt,
          special.priority,
          continuation(),
        )
      )
        return false;
      yield* finishSpecial();
      continue;
    }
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
      specialHoldUntil ??= yield* markReservationWait(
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
      breakChoice?.kind !== "special" &&
      special &&
      specialHoldUntil !== undefined &&
      member !== combat.main &&
      (yield* prioritizeMainDuringBreak(combat)) &&
      (specialBlockedUntil !== undefined ||
        !(yield* supportForBreak(
          combat,
          {
            member,
            rotation: remaining ?? (yield* resolveDecision(rotation(combat))),
            special: member.kibo.special,
            priority: special.priority,
            wantsSkill: false,
          },
          undefined,
          { kind: "special" },
        )))
    ) {
      special = undefined;
      continue;
    }
    if (special && specialBlockedUntil === undefined) {
      const input = yield* nextInput(
        combat,
        undefined,
        { kind: "special", priority: special.priority },
        false,
      );
      if (input.kind === "joint") {
        if (
          (yield* performJointInput(
            combat,
            input.joint,
            undefined,
            continuation(),
          )) === "replaced"
        )
          return false;
        continue;
      }
      if (
        combat.canStartKiboSpecial(member) &&
        (member !== combat.main || (yield* canUseMainSpecial(combat)))
      ) {
        const next = remaining ? remaining[0] : special.next;
        const outcome = yield* decide(
          combat,
          specialChoice,
          "Kibo special is ready and fits the rotation",
          () => {
            specialResumeAt = combat.startKiboSpecial(member, next);
          },
          undefined,
          continuation(),
        );
        if (outcome === "replaced") return false;
        if (outcome === "waited") continue;
        if (
          yield* waitAfterSpecial(
            combat,
            specialResumeAt ?? combat.time,
            special.priority,
            continuation(),
          )
        )
          return false;
      }
      yield* finishSpecial();
      continue;
    }
    if (remaining?.length === 0) {
      if (specialBlockedUntil) {
        if (
          yield* waitForInput(
            combat,
            priority,
            specialBlockedUntil,
            continuation(),
          )
        )
          return false;
        continue;
      }
      if (priority < jointPriority && !combat.inputReady()) {
        combat.wait();
        continue;
      }
      return true;
    }
    if (!combat.inputReady({ category: "星響スキル" })) {
      if (
        yield* waitForInput(
          combat,
          priority,
          specialBlockedUntil,
          continuation(),
        )
      )
        return false;
      continue;
    }
    const [planned, ...rest] =
      remaining ?? (yield* resolveDecision(rotation(combat)));
    if (!planned) {
      if (specialBlockedUntil) {
        if (
          yield* waitForInput(
            combat,
            priority,
            specialBlockedUntil,
            continuation(),
          )
        )
          return false;
        continue;
      }
      return true;
    }
    const [action, ...followUps] = yield* resolveActions(combat, planned);
    const nextInputs = [...followUps, ...rest];
    const checkingAction =
      breakChoice?.kind === "action" && breakChoice.action === action;
    if (
      !checkingAction &&
      member !== combat.main &&
      (yield* prioritizeMainDuringBreak(combat)) &&
      !(
        action &&
        (yield* supportForBreak(
          combat,
          {
            member,
            rotation: [action, ...nextInputs],
            priority,
            wantsSkill: false,
          },
          undefined,
          { kind: "action", action },
        ))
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
      (yield* shouldHoldForBreak(
        combat,
        actor,
        action,
        deadline - combat.time,
      ));
    const maySwitch =
      main &&
      !markRequirement &&
      !(prioritizeRotation && combat.breakTimeRemaining) &&
      (followUpDeadline === undefined || isFollowUp) &&
      !(isFollowUp && ready && !holdForBreak) &&
      !(
        action?.holdForBreak && (yield* readyDuringBreak(combat, actor, action))
      );
    const rotationInput = { kind: "rotation", priority } satisfies ActiveInput;
    const input = rotationChosen
      ? rotationInput
      : yield* nextInput(
          combat,
          !recipientRotationSelected && maySwitch && combat.inputReady()
            ? yield* nextSupport(combat, remaining === undefined)
            : undefined,
          rotationInput,
          combat.inputReady() && (!main || maySwitch),
        );
    if (input.kind === "support") return false;
    if (input.kind === "joint") {
      if (input.joint.member !== member) return false;
      if (
        (yield* performJointInput(
          combat,
          input.joint,
          action,
          continuation(),
        )) === "replaced"
      )
        return false;
      continue;
    }
    if (action && ready) {
      if (!combat.inputReady(action)) {
        combat.wait(specialBlockedUntil);
        continue;
      }
      if (heldAction?.action !== action) {
        const until =
          markRequirements &&
          (yield* markReservationWait(
            combat,
            member,
            action,
            markRequirements,
          ));
        heldAction = until === undefined ? undefined : { action, until };
      }
      if (heldAction && combat.time < heldAction.until) {
        if (
          yield* waitForInput(
            combat,
            priority,
            heldAction.until,
            continuation(),
          )
        )
          return false;
        continue;
      }
      if (holdForBreak) {
        followUpDeadline = deadline;
        combat.wait(deadline);
        continue;
      }
      if (
        main ||
        (yield* useSupportAction(
          combat,
          member,
          action,
          markRequirement,
          nextInputs,
        ))
      ) {
        const outcome = yield* decide(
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
          continuation(),
        );
        if (outcome === "replaced") return false;
        if (outcome === "waited") continue;
        heldAction = undefined;
        previous = action;
      } else {
        previous = undefined;
      }
    } else {
      previous = undefined;
    }
    if (breakChoice?.kind === "action") breakChoice = undefined;
    recipientRotationSelected = false;
    remaining = nextInputs;
    followUpDeadline = undefined;
  }
  return !combat.stopped && !special && remaining?.length === 0;
}

type SupportVisitHooks = {
  onSwitch?: (visit: Visit, cast: number) => void;
  onVisit: (combat: CombatState, visit: Visit) => Decision<Visit>;
};

function* renewalCandidates(
  combat: CombatState,
  visit: Visit,
): Decision<Visit[]> {
  const candidates: Visit[] = [];
  const { member, special, renewal } = visit;
  const { character, kibo } = member;
  if (!special && !renewal?.special && combat.canStartKiboSpecial(member))
    candidates.push({
      ...visit,
      renewal: { ...renewal, special: kibo.special },
    });
  if (renewal?.rotation) return candidates;
  const planned = visitRotation(visit);
  const used = new Set<string>();
  for (const step of planned)
    for (const action of yield* resolveActions(combat, step))
      used.add(action.id);
  const alternatives = yield* supportRotationsFor(combat, member);
  for (const { rotation, effect } of alternatives) {
    if (!rotation.length) continue;
    let overlaps = false;
    for (const step of rotation) {
      if (!(yield* resolveActions(combat, step)).some(({ id }) => used.has(id)))
        continue;
      overlaps = true;
      break;
    }
    if (!overlaps)
      candidates.push({
        ...visit,
        renewal: { ...renewal, rotation },
        supportEffect: effect,
      });
  }
  if (planned.length) return candidates;
  const rotation = yield* rotationFor(combat, member);
  for (const step of rotation) {
    if (!(yield* resolveActions(combat, step)).length) continue;
    candidates.push({ ...visit, renewal: { ...renewal, rotation } });
    break;
  }
  if (kibo.actor.onDamage && combat.canTriggerKiboSkill(member))
    candidates.push({
      ...visit,
      renewal: {
        ...renewal,
        rotation: [character.kiboTrigger ?? character.normalAttack],
      },
    });
  return candidates;
}

function* observeVisitBuffs(
  combat: CombatState,
  visit: Visit,
  observe: (buff: AppliedBuff, at: number) => void,
  until: number,
): Decision<void> {
  const { member } = visit;
  const firstCast = combat.timeline.length;
  yield* project(
    combat,
    (function* () {
      yield* battleStep({ type: "support", visit });
      const pending = (yield* projectedState()).lastPendingEffectAt(firstCast);
      if (pending !== undefined) yield* advanceTo(pending);
    })(),
    {
      stopWhen: (state) => state.battleTime >= until,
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
    },
  );
}

type BuffExpiry = BuffIdentity & { expiresAt: number };

function* hasRenewalOpportunity(
  combat: CombatState,
  visit: Visit,
  effects: readonly BuffExpiry[],
): Decision<boolean> {
  const until = Math.max(...effects.map(({ expiresAt }) => expiresAt));
  let remaining = effects;
  const reentries: { cast: number; eligible: boolean }[] = [];
  const { member } = visit;
  const unmatched = (buff: AppliedBuff, at: number) => (effect: BuffExpiry) =>
    !sameBuff(buff, effect) || at >= effect.expiresAt;
  const observe: CombatObserver = {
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
  };
  const hooks: SupportVisitHooks = {
    onSwitch(next, cast) {
      if (next.member !== member) return;
      const onlyRenewsSameBuffs = next.renewalReasons?.every((reason) =>
        effects.some((effect) => sameBuff(reason, effect)),
      );
      reentries.push({ cast, eligible: !onlyRenewsSameBuffs });
    },
    *onVisit(state, next) {
      if (
        !remaining.length ||
        next.member !== member ||
        !reentries.at(-1)?.eligible ||
        (yield* prioritizeMainDuringBreak(state))
      )
        return next;
      let renewal: Visit | undefined;
      for (const candidate of yield* renewalCandidates(state, next)) {
        let pending = remaining;
        yield* observeVisitBuffs(
          state,
          candidate,
          (buff, at) => {
            const remains = unmatched(buff, at);
            if (!pending.every(remains)) pending = pending.filter(remains);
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
  };
  yield* project(combat, battleStep({ type: "renewal", visit, hooks }), {
    observe,
    stopWhen: (state) =>
      !remaining.length ||
      remaining.some(({ expiresAt }) => state.battleTime >= expiresAt),
  });
  return !remaining.length;
}

function* renewSupport(combat: CombatState, visit: Visit): Decision<Visit> {
  if (
    visit.member === combat.main ||
    (yield* prioritizeMainDuringBreak(combat))
  )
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
  for (const option of yield* renewalCandidates(combat, visit)) {
    const candidate = {
      ...selected,
      renewal: { ...selected.renewal, ...option.renewal },
    };
    if (option.renewal?.rotation && selected.renewal?.rotation) continue;
    const effects: BuffExpiry[] = [];
    yield* observeVisitBuffs(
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
      yield* observeVisitBuffs(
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
    if (
      added.length &&
      !(yield* hasRenewalOpportunity(combat, selected, added))
    ) {
      selected = candidate;
      ordinary = undefined;
    }
  }
  return selected;
}

function* performSupportVisit(
  combat: Combat,
  support: Visit,
  resume?: VisitResume,
  breakChoice?: BreakChoice,
): Decision<void> {
  const { member, renewal } = support;
  const rotation = () => visitRotation(support);
  const markRequirements =
    support.markRequirements ??
    (yield* pendingMarkRequirements(combat, member, support));
  const finishVisit = function* (
    state: Combat,
    completed: boolean,
  ): Decision<void> {
    if (!completed || !renewal || (yield* prioritizeMainDuringBreak(state)))
      return;
    yield* performRotation(state, member, () => renewal.rotation ?? [], {
      markRequirements,
      special: renewal.special && {
        priority: Infinity,
        next: renewal.rotation?.[0],
      },
      resume,
    });
  };
  const completed = yield* performRotation(combat, member, rotation, {
    breakChoice,
    markRequirement: support.markRequirement,
    markRequirements,
    priority: support.priority < jointPriority ? support.priority : Infinity,
    special: support.special
      ? {
          priority: support.priority,
          next: support.rotation?.[0],
          afterUse: support.rotation
            ? undefined
            : function* (state) {
                const visit = yield* supportVisit(
                  state,
                  member,
                  support.markRequirement ??
                    (yield* missingMarkDemands(state, state.main))[0],
                );
                return {
                  rotation: () => (visit ? visitRotation(visit) : []),
                  markRequirement:
                    support.markRequirement ?? visit?.markRequirement,
                };
              },
        }
      : undefined,
    resume:
      resume &&
      function* (state, completed) {
        yield* finishVisit(state, completed);
        yield* resume(state);
      },
  });
  yield* finishVisit(combat, completed);
}

function* performMainRotation(
  combat: Combat,
  plan: MemberPlan,
  options: Pick<
    RotationOptions,
    | "prioritizeRotation"
    | "openingRotationChosen"
    | "recipientRotationSelected"
    | "resume"
  >,
): Decision<void> {
  const { recipient, special } = plan;
  yield* performRotation(
    combat,
    recipient,
    (state) => memberRotation(state, plan),
    {
      ...options,
      markRequirements: yield* pendingMarkRequirements(combat, recipient),
      special:
        special && combat.canStartKiboSpecial(recipient)
          ? {
              priority: Infinity,
              next: yield* specialFollowUp(
                recipient,
                memberRotation(combat, plan),
              ),
            }
          : undefined,
    },
  );
}

function* runBattle(
  combat: Combat,
  hooks: SupportVisitHooks = { onVisit: renewSupport },
  lastSupport?: Member,
): Decision<void> {
  while (!combat.stopped && combat.time < combat.actionDeadline) {
    if (combat.active !== lastSupport) lastSupport = undefined;
    const before = combat.time;
    const beforeActions = combat.timeline.length;
    const resume: VisitResume | undefined = branchDecisions.has(combat)
      ? (state) => runBattle(state, hooks, lastSupport)
      : undefined;
    const ready = combat.inputReady();
    const checkSupport = ready && !combat.mainHasFinalJointRotation;
    const input = yield* nextInput(
      combat,
      checkSupport ? yield* nextSupport(combat) : undefined,
    );
    if (input.kind === "joint" && input.joint.member === combat.active) {
      yield* performJointInput(combat, input.joint, undefined, resume);
    } else if (!ready) {
      combat.wait();
    } else if (input.kind === "support") {
      const { visit: support } = input;
      const { member } = support;
      if (member === combat.active) combat.clearJointHandoff();
      else if (
        (yield* decide(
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
          undefined,
          resume,
        )) !== "automatic"
      )
        continue;
      const visit =
        member === lastSupport
          ? support
          : yield* hooks.onVisit(combat, support);
      lastSupport = member;
      yield* performSupportVisit(combat, visit, resume);
    } else {
      const main = combat.main;
      const continuesMain = combat.active === main;
      const prioritizeRotation =
        !continuesMain && (yield* prioritizeMainDuringBreak(combat));
      const handoff = input.kind === "joint" ? input.joint.handoff : undefined;
      if (!continuesMain) {
        if (
          (yield* decide(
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
            undefined,
            resume,
          )) !== "automatic"
        )
          continue;
      } else if (handoff) combat.holdJointAttack(handoff);
      yield* performMainRotation(
        combat,
        { recipient: main, special: main.kibo.special },
        {
          prioritizeRotation,
          openingRotationChosen:
            checkSupport && continuesMain && input.kind === "rotation",
          resume,
        },
      );
    }
    if (combat.time === before && combat.timeline.length === beforeActions)
      combat.wait();
  }
}

type BranchContext = {
  alternatives: BranchSearchOptions["alternatives"];
  score: NonNullable<BranchSearchOptions["score"]>;
  stopWhen?: CombatStop;
  maxDepth: number;
  evaluatedCandidates: number;
  limitReached: boolean;
};
type BranchInput = { decision: InputDecision; alternative: InputCandidate };
type BranchEvaluation = { combat: Combat; score: number };

function* evaluateBranches(
  state: Combat,
  branch: BranchContext,
  depth: number,
  budget: number,
  first?: BranchInput,
): Decision<BranchEvaluation> {
  const {
    alternatives: chooseAlternatives,
    maxDepth,
    score,
    stopWhen,
  } = branch;
  let bestAlternative: BranchEvaluation | undefined;
  branchDecisions.set(state, function* (decision) {
    const { automatic, nextAction } = decision;
    const requested = chooseAlternatives(state, automatic);
    if (!requested?.length) return;
    const inputs = decision.inputs ?? (yield* candidates(state, nextAction));
    const alternatives = inputs.filter(
      ({ choice, rejection }) =>
        !rejection &&
        !sameInput(choice, automatic) &&
        requested.some((input) => sameInput(input, choice)),
    );
    if (!alternatives.length) return;
    const count = alternatives.length + 1;
    if (depth >= maxDepth || count > budget) {
      branch.limitReached = true;
      branchDecisions.delete(state);
      return;
    }
    depth++;
    budget = Math.floor((budget - count) / count);
    branch.evaluatedCandidates += count;
    let bestAtDecision: BranchEvaluation | undefined;
    for (const alternative of alternatives) {
      const candidate = yield* project(
        state,
        battleStep<BranchEvaluation>({
          type: "alternative",
          branch,
          depth,
          budget,
          first: { decision: { ...decision, inputs }, alternative },
        }),
        { trace: true, stopWhen },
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
    if (!first) yield* runBattle(state);
    else if (!state.stopped) {
      const { decision, alternative } = first;
      yield* runInput(
        state,
        decision,
        () => executeCandidate(state, alternative.input),
        alternative,
      );
      if (decision.resume)
        yield* decision.resume(
          state,
          alternative.choice.kind === "wait" ? "waited" : "replaced",
        );
      else yield* runBattle(state);
    }
  } finally {
    branchDecisions.delete(state);
  }
  const ordinary = { combat: state, score: score(state) };
  return bestAlternative && bestAlternative.score > ordinary.score
    ? bestAlternative
    : ordinary;
}

export function simulate(
  scenario: Scenario,
  options?: SimulationOptions & { branchSearch?: BranchSearchOptions },
): Result {
  const combat = new Combat(scenario, options);
  const search = options?.branchSearch;
  if (!search) {
    runDecision(runBattle(combat), executeBattle);
    return combat.result();
  }

  const {
    alternatives,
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

  const branch = {
    alternatives,
    score,
    stopWhen,
    maxDepth,
    evaluatedCandidates: 0,
    limitReached: false,
  };
  const evaluation = combat.runUntil(stopWhen, () =>
    runDecision(
      evaluateBranches(combat, branch, 0, maxCandidates),
      executeBattle,
    ),
  );
  const result = evaluation.combat.result();
  const { evaluatedCandidates, limitReached } = branch;
  return { ...result, branchSearch: { evaluatedCandidates, limitReached } };
}
