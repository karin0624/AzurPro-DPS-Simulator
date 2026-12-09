import type { Action, DamageElement, Element, Marks } from "./types.ts";

export type InitialCooldown = {
  actorId: string;
  actionId: string;
  remaining: number;
  charges?: number;
  shared?: boolean;
};

export type InitialState = {
  opening?: "battle-start" | "already-active";
  battleStartEffects?: boolean;
  activeMemberId?: string;
  stance?: number;
  marks?: Marks;
  lastObtainedMark?: Element;
  charges?: Readonly<Record<string, number>>;
  resources?: Readonly<Record<string, number>>;
  cooldowns?: readonly InitialCooldown[];
};

export type ActionTimingOverride = {
  actorId: string;
  actionId: string;
  effectDuration?: number;
  transitionReference?: number;
  hitTimes?: readonly number[];
  afterEndHitTimes?: readonly number[];
  skillInputDelay?: number;
  attackInputDelay?: number;
  battleClockPause?: number;
  hitMultipliers?: readonly number[];
  afterEndHitMultipliers?: readonly number[];
};

export type InputChoice =
  | { kind: "action"; actorId: string; actionId: string }
  | { kind: "switch"; memberId: string }
  | { kind: "special" }
  | { kind: "joint" }
  | { kind: "wait" };

export type Intervention = {
  decision: number;
  expected?: InputChoice;
  expectedActiveMemberId?: string;
  input: InputChoice;
};

export type SimulationOptions = {
  trace?: boolean;
  initialState?: InitialState;
  timingOverrides?: readonly ActionTimingOverride[];
  intervention?: Intervention;
};

type TraceTime = { at: number; battleAt: number };

export type TraceState = {
  stance?: number;
  marks: Marks;
  lastObtainedMark?: Element;
  duringBreak: boolean;
  activeMemberId?: string;
};

export type TraceHit = TraceTime & {
  id: number;
  index?: number;
  phase: "action" | "afterEnd" | "effect" | "joint";
  element: DamageElement;
  multiplier: number;
  stanceBefore?: number;
  stanceAfter?: number;
  stanceDamage?: number;
  marksBefore: Marks;
  marksAfter: Marks;
  damage: number;
  breakDamage: number;
  duringBreak: boolean;
};

export type TraceDamage = TraceTime & {
  actorId: string;
  hitId?: number;
  category: string;
  damage: number;
  duringBreak: boolean;
};

export type TraceAction = TraceTime & {
  id: number;
  actorId: string;
  memberId: string;
  actionId: string;
  name: string;
  category?: Action["category"];
  source: "input" | "automatic";
  decision?: number;
  causedBy?: number;
  state: TraceState;
  timing?: {
    endAt: number;
    transitionReferenceAt: number;
    skillInputAt?: number;
    attackInputAt?: number;
    resonanceInputAt?: number;
    resumeAt?: number;
    battleClockPause: number;
  };
  hits: TraceHit[];
  damageEvents: TraceDamage[];
  markChanges: (TraceTime & {
    element: Element;
    before: number;
    after: number;
  })[];
};

type TraceDecisionState = TraceTime &
  TraceState & {
    stateFingerprint: string;
    charges: Readonly<Record<string, number>>;
    resources: Readonly<Record<string, number>>;
    skillInputAt: number;
    attackInputAt: number;
    resonanceInputAt: number;
  };

export type TraceDecision = TraceDecisionState & {
  id: number;
  selected: InputChoice;
  automatic: InputChoice;
  reason: string;
  available: readonly InputChoice[];
  blocked: readonly { input: InputChoice; reason: string }[];
};

export type InterventionResult = {
  request: Intervention;
  status: "applied" | "rejected" | "unreached";
  reason?: string;
};

export type SimulationTrace = {
  initial?: TraceDecisionState;
  endedAt?: TraceTime;
  actions: TraceAction[];
  decisions: TraceDecision[];
  intervention?: InterventionResult;
  unusedOverrides?: Pick<ActionTimingOverride, "actorId" | "actionId">[];
  unreferencedCooldowns?: InitialCooldown[];
};

export function sameInput(left: InputChoice, right: InputChoice): boolean {
  if (left.kind === "action")
    return (
      right.kind === "action" &&
      left.actorId === right.actorId &&
      left.actionId === right.actionId
    );
  if (left.kind === "switch")
    return right.kind === "switch" && left.memberId === right.memberId;
  return left.kind === right.kind;
}
