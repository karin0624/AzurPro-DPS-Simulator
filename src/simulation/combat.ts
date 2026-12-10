import {
  type AnimaId,
  type AnimaStage,
  animaMatchesRole,
  breakAnima,
  castAnima,
  chargedAnimaBonuses,
  consumeAnimaMark,
  criticalHitAnima,
  gainAnimaCharge,
  healAnima,
  hitAnima,
  overlimitAnima,
  shieldAnima,
  trackAnimaMarks,
} from "./anima.ts";
import {
  attackPower,
  calculateDamage,
  type DamageBonuses,
  type DamageInput,
  defensePower,
  levelReduction,
} from "./damage.ts";
import {
  castEquipment,
  consumeMarkWithEquipment,
  criticalHitWithEquipment,
  type EquipmentId,
  enterWithEquipment,
  healWithEquipment,
  hitWithEquipment,
  overlimitWithEquipment,
} from "./equipment.ts";
import {
  actionHits,
  actionHitsAfterEnd,
  firstHitTime,
  lastHitTime,
} from "./hits.ts";
import { type Decision, type Operation, resolveDecision } from "./search.ts";
import { addBonuses } from "./stats.ts";
import { markConsumptionBuff } from "./support-effects.ts";
import {
  attackInputDelay,
  BattleClock,
  intervalTimes,
  second,
  skillInputDelay,
} from "./timing.ts";
import {
  type Action,
  type Actor,
  type BreakWindow,
  type Buff,
  type Cooldown,
  type DamageElement,
  type DamageEvent,
  type Element,
  elementNames,
  elements,
  type Hit,
  jointAttackCategory,
  type MarkGrant,
  type MarkRequest,
  type Marks,
  type Member,
  type PartyBuff,
  type PlannedAction,
  partyTarget,
  type Result,
  type Scenario,
  type TimelineEntry,
} from "./types.ts";

import type {
  ActionTimingOverride,
  InitialCooldown,
  InitialState,
  SimulationOptions,
  SimulationTrace,
  TraceAction,
  TraceHit,
  TraceState,
} from "./validation.ts";

type ScheduledEvent = {
  at: number;
  order: number;
  run: (combat: Combat) => void;
  cast?: number;
  hit?: boolean;
  repeatsMark?: boolean;
  mayAffectStance?: false;
};
type DamageHistory = {
  previous?: DamageHistory;
  events: readonly DamageEvent[];
  length: number;
  count: number;
};
type Stance = NonNullable<Scenario["enemy"]["stance"]>;
export type FinalJointHandoff = {
  pressAt: number;
  immediateAt: number;
  action: Action;
};
export type FinalJointRotation = {
  inputs: readonly PlannedAction[];
  protectedAfter: Action;
};
export type JointAttackInput = {
  member: Member;
  readyAt: number;
  handoff?: FinalJointHandoff;
};
type CooldownScope = "action" | "effect";
type BuffSource = {
  source?: Actor;
  cast?: number;
  triggeredBy?: number;
  onField?: true;
};
export type ObservedBuff = Buff & BuffSource & { stacks: number };
export type AppliedBuff = Omit<ObservedBuff, "target"> & { target?: string };
type ActiveBuff = ObservedBuff & { expiresAt: number };
export type ObservedCast = {
  actor: Actor;
  action: Action;
  cast: number;
  at: number;
};
export type ObservedHit = {
  actor: Actor;
  action?: Action;
  category?: Action["category"];
  cast: number;
  at: number;
  battleAt: number;
  order?: number;
  phase: TraceHit["phase"];
  index?: number;
  hit: Omit<Hit, "at">;
  before: Readonly<Required<Marks>>;
  wanted?: Marks;
  consumed: Marks;
  pursuitAfter: number;
  duringBreak: boolean;
  canDamageStance: boolean;
  buffs: readonly ObservedBuff[];
};
type ObservedEvent = { at: number; order: number };
type ObservedMarkRepeat = { at: number; order?: number; element?: Element };
export type ReadonlyData<T> = T extends (...args: never[]) => unknown
  ? T
  : { readonly [K in keyof T]: ReadonlyData<T[K]> };

type CombatProperty =
  | "actionDeadline"
  | "active"
  | "activeBuffExpiries"
  | "animaFor"
  | "availableJointAttack"
  | "battleTime"
  | "battleTimeAt"
  | "breakBattleEnd"
  | "breakDamageBattleEnd"
  | "breakDamageEnd"
  | "breakTimeRemaining"
  | "buffStacks"
  | "canStartKiboSpecial"
  | "canTriggerKiboSkill"
  | "characterStageFor"
  | "countMarks"
  | "finalJointTiming"
  | "firstPendingHitAt"
  | "hasBreakBonus"
  | "hasBuff"
  | "hasPendingEventsAt"
  | "hasPendingStanceEffects"
  | "inputReady"
  | "inputReadyAt"
  | "isEnemyBroken"
  | "jointCooldownEnd"
  | "lastPendingEffectAt"
  | "lastPendingHitAt"
  | "main"
  | "mainFollowUpInputs"
  | "markStock"
  | "memberForActor"
  | "members"
  | "pendingMarkRepeats"
  | "pursuitStacks"
  | "ready"
  | "requestMarks"
  | "resource"
  | "returnToMainForBreak"
  | "specialResumeAt"
  | "stanceDepleted"
  | "stopped"
  | "time"
  | "timeline"
  | "timingOverride"
  | "totalDamage"
  | "trace"
  | "traceDecisionState";

export type CombatState = {
  readonly [K in keyof Combat as K extends CombatProperty
    ? K
    : never]: Combat[K] extends (...args: infer Args) => infer R
    ? (...args: Args) => ReadonlyData<R>
    : ReadonlyData<Combat[K]>;
};

export type CombatObserver = {
  buff?: (combat: CombatState, buff: ReadonlyData<AppliedBuff>) => void;
  cast?: (combat: CombatState, cast: ReadonlyData<ObservedCast>) => void;
  event?: (combat: CombatState, event: ReadonlyData<ObservedEvent>) => void;
  hit?: (combat: CombatState, hit: ReadonlyData<ObservedHit>) => void;
  observesHit?: (
    actor: Actor,
    hit: ReadonlyData<ObservedHit["hit"]>,
  ) => boolean;
  observesHitBuffs?: (actor: Actor) => boolean;
  hitAt?: (actor: Actor, action: Action, cast: number, at: number) => void;
  markGrant?: (cast: number, element: Element, declared: boolean) => void;
  repeatMark?: (
    combat: CombatState,
    repeat: ReadonlyData<ObservedMarkRepeat>,
  ) => void;
  request?: (
    combat: CombatState,
    requests: ReadonlyData<MarkRequest[]>,
  ) => void;
};
export type CombatStop = (combat: CombatState) => boolean;
type FieldBuff = {
  effect: Omit<Buff, "target">;
  expiresAt: number;
  linger: number;
  stacks: number;
  source?: BuffSource;
};

export { second } from "./timing.ts";
export const markLimit = 5;
export const breakPursuitLimit = 6;

function kiboSpecialInput(
  member: Member,
  nextInput: PlannedAction | undefined,
  time: number,
  skill: number,
  attack: number,
  override?: ActionTimingOverride,
) {
  const defaultAt = time + second;
  const delay =
    member.kibo.resonanceInputAfterSpecial?.[member.character.actor.id];
  const hasResonanceWindow =
    delay !== undefined &&
    typeof nextInput === "object" &&
    nextInput.category === "星響スキル";
  const resonance = hasResonanceWindow
    ? Math.max(skill, time + Math.round(delay * second))
    : undefined;
  const skillOverride = override?.skillInputDelay;
  const attackOverride = override?.attackInputDelay;
  const skillInput =
    skillOverride === undefined
      ? hasResonanceWindow
        ? Math.max(skill, defaultAt)
        : skill
      : Math.max(skill, time + Math.round(skillOverride * second));
  const attackInput =
    attackOverride === undefined
      ? hasResonanceWindow
        ? Math.max(attack, defaultAt)
        : attack
      : Math.max(attack, time + Math.round(attackOverride * second));
  return {
    resumeAt: Math.min(
      resonance ?? defaultAt,
      skillOverride === undefined ? Infinity : skillInput,
      attackOverride === undefined ? Infinity : attackInput,
    ),
    skill: skillInput,
    attack: attackInput,
    resonance,
  };
}

export function buildsBreakPursuit(
  hit: Pick<Hit, "breakMultiplierPerMark" | "breakMultiplierOnConsume">,
): boolean {
  return (
    hit.breakMultiplierPerMark !== undefined ||
    hit.breakMultiplierOnConsume !== undefined
  );
}

function resolveMarkGrant(
  grant: MarkGrant | undefined,
  stock: Readonly<Marks>,
  lastMark: Element | undefined,
  time: number,
): Marks | undefined {
  if (grant !== "repeatLast") return grant;
  if (!lastMark) return;
  if ((stock[lastMark] ?? 0) < markLimit) return { [lastMark]: 1 };
  const candidates = elements.filter(
    (element) => (stock[element] ?? 0) < markLimit,
  );
  if (!candidates.length) return;
  const roll = Math.imul(time, 2654435761) >>> 0;
  return { [candidates[Math.floor((roll / 2 ** 32) * candidates.length)]]: 1 };
}

function grantedMarks(current: number, amount: number): number {
  return Math.min(amount, markLimit - current);
}

function activeBuffStacks(
  buff: { expiresAt: number; stacks: number } | undefined,
  elapsed: number,
): number {
  return buff && buff.expiresAt > elapsed ? buff.stacks : 0;
}

function consumedMarks(
  current: number,
  wanted: number,
  minimum = 1,
): number | undefined {
  const count = Math.min(current, wanted);
  return count < minimum ? undefined : count;
}

function wantedMarks(
  hit: Pick<Hit, "consumes">,
  stock: Readonly<Marks>,
): Marks | undefined {
  return typeof hit.consumes === "function"
    ? hit.consumes(stock)
    : hit.consumes;
}

function refundedMarks(
  hit: Pick<Hit, "refundsMarks">,
  element: Element,
  wanted: Marks,
  count: number,
): number | undefined {
  return count === wanted[element] ? hit.refundsMarks?.[element] : undefined;
}

const fullCharge = 100;
export const lightOverlimitCooldown: Cooldown = {
  id: "light-overlimit",
  duration: 5,
};

export function actionCooldowns(actor: Actor, action: Action): Cooldown[] {
  const cooldowns: Cooldown[] = [];
  if (action.cooldown) {
    const reduction =
      (actor.bonuses?.cooldownReduction ?? 0) +
      (action.category === "星響スキル"
        ? (actor.bonuses?.resonanceCooldownReduction ?? 0)
        : 0);
    cooldowns.push({
      id: JSON.stringify(["action", actor.id, action.id]),
      duration: action.cooldown * Math.max(0, 1 - reduction),
      maxCharges: action.maxCharges,
    });
  }
  if (action.sharedCooldown) {
    cooldowns.push({
      id: JSON.stringify(["group", actor.id, action.sharedCooldown.id]),
      duration: action.sharedCooldown.duration,
    });
  }
  return cooldowns;
}

function usedCooldown(cooldown: Cooldown, at: number, previousFull = 0) {
  const recharge = Math.round(cooldown.duration * second);
  if (!cooldown.maxCharges) return { ready: at + recharge, full: undefined };
  const full = Math.max(at, previousFull) + recharge;
  return { ready: full - (cooldown.maxCharges - 1) * recharge, full };
}

export function actionDuration(
  action: Action,
  hits: readonly Hit[],
  override?: ActionTimingOverride,
): number {
  return (
    override?.effectDuration ??
    (hits.length ? lastHitTime(hits) : (action.effectDuration ?? 0))
  );
}

function usesSkillInput(action?: Pick<Action, "category">): boolean {
  return (
    !action ||
    action.category === "星響スキル" ||
    action.category === "星極スキル"
  );
}

export function actionInputDelays(
  action: Action,
  hits: readonly Hit[],
  duration: number,
  override?: ActionTimingOverride,
) {
  const reference = Math.min(
    duration,
    override?.transitionReference ??
      action.transitionReference ??
      (hits.length ? firstHitTime(hits) : duration),
  );
  return {
    reference: Math.round(reference * second),
    skill: Math.round(
      (override?.skillInputDelay ?? skillInputDelay(reference, duration)) *
        second,
    ),
    attack: Math.round(
      (override?.attackInputDelay ?? attackInputDelay(reference, duration)) *
        second,
    ),
  };
}

export class Combat {
  readonly timeline: TimelineEntry[] = [];
  readonly members: readonly Member[];
  readonly main: Member;
  readonly trace?: SimulationTrace;
  private readonly actionTrace?: Map<TimelineEntry, TraceAction>;
  private readonly overrides?: Map<string, ActionTimingOverride>;
  private readonly usedOverrides?: Set<ActionTimingOverride>;
  private readonly initialCooldownCharges?: Map<string, number>;
  private readonly unreferencedCooldowns?: Map<string, InitialCooldown>;
  private currentDecision?: number;
  private currentHit?: { entry: TimelineEntry; hit: TraceHit };
  private observer?: CombatObserver;
  private stopWhen?: CombatStop;
  private currentEventOrder?: number;
  private reservedMarkOrder?: number;
  private transitionSource?: BuffSource;
  private readonly triggers = new Map<number, number>();
  private readonly castFlags = new Set<string>();

  active?: Member;
  lastObtainedMark?: Element;
  time = 0;

  private readonly scenario: Scenario;
  private readonly battleClock: BattleClock;
  private readonly events: ScheduledEvent[] = [];
  private nextEventOrder = 0;
  private readonly damageEvents: DamageEvent[] = [];
  private readonly damageHistory?: DamageHistory;
  private readonly breakWindows: BreakWindow[] = [];
  private readonly stanceDamageByActor = new Map<Actor, number>();
  private readonly jointAttackStanceDamageByKibo = new Map<Actor, number>();
  private readonly buffs = new Map<string, ActiveBuff>();
  private readonly fieldBuffs = new Map<string, FieldBuff>();
  private readonly cooldowns = {
    action: new Map<string, number>(),
    effect: new Map<string, number>(),
  };
  private readonly fullRechargeAt = new Map<string, number>();
  private readonly resonanceCooldowns = new Set<string>();
  private readonly marks: Record<Element, number> = {
    fire: 0,
    wind: 0,
    earth: 0,
    wood: 0,
    ice: 0,
    water: 0,
    lightning: 0,
    light: 0,
    dark: 0,
  };
  private readonly charges = new Map<string, number>();
  private readonly resources = new Map<string, number>();
  private skillInputAt = 0;
  private resonanceInputAt?: number;
  private attackInputAt = 0;
  private entryIndex?: number;
  private readonly characterMembers: Map<Actor, Member>;
  private stanceRemaining: number;
  private lastStanceHitAt = 0;
  private brokenUntil = 0;
  private stanceRecoveryAt?: number;
  private breakPursuit = 0;
  private breaksOnEntry = 0;
  private nextJointAttackPoint = 0;
  private heldFinalJoint?: FinalJointHandoff;
  private mainFollowUps?: {
    previous: Action;
    inputs: readonly PlannedAction[];
  };
  private finalJointRotation?: FinalJointRotation | null;
  private resumeAfterSpecial = 0;
  private pendingJoint?: { reachedAt: number };

  constructor(scenario: Scenario, options?: SimulationOptions) {
    this.scenario = scenario;
    if (options?.trace || options?.intervention) {
      this.trace = { actions: [], decisions: [] };
      if (options.intervention)
        this.trace.intervention = {
          request: options.intervention,
          status: "unreached",
          reason: "The battle ended before this input decision",
        };
      this.actionTrace = new Map();
    }
    if (options?.timingOverrides?.length) {
      this.overrides = new Map(
        options.timingOverrides.map((override) => [
          JSON.stringify([override.actorId, override.actionId]),
          override,
        ]),
      );
      this.usedOverrides = new Set();
      if (this.overrides.size !== options.timingOverrides.length)
        throw new Error("Duplicate actor and action in timing overrides");
    }
    this.battleClock = new BattleClock(scenario.duration);
    this.stanceRemaining = scenario.enemy.stance?.max ?? 0;
    this.members = scenario.members;
    this.characterMembers = new Map(
      this.members.map((member) => [member.character.actor, member]),
    );
    const characterIds = new Set(
      this.members.map(({ character }) => character.actor.id),
    );
    if (characterIds.size !== this.members.length)
      throw new Error("同じキャラクターを編成できません。");
    const main = this.members.find((member) => member.isMain);
    if (!main) throw new Error("主力キャラクターを設定してください。");
    this.main = main;
    const initialState = options?.initialState;
    if (
      initialState?.battleStartEffects ??
      initialState?.opening !== "already-active"
    ) {
      for (const { character, kibo, disabledKibo } of this.members) {
        character.onBattleStart?.(this, character.actor);
        if (!disabledKibo) kibo.onBattleStart?.(this, kibo.actor);
      }
    }
    if (initialState?.cooldowns?.length) {
      this.initialCooldownCharges = new Map();
      if (this.trace) this.unreferencedCooldowns = new Map();
    }
    if (initialState) this.applyInitialState(initialState);
    if (this.members.some(({ character }) => character.actor.chargePerSecond)) {
      this.scheduleEvery(
        1,
        (combat) => {
          for (const member of combat.members) {
            const { actor } = member.character;
            const recovery =
              combat.active === member
                ? actor.chargePerSecond?.active
                : actor.chargePerSecond?.reserve;
            if (recovery) combat.gainCharge(actor, recovery);
          }
        },
        { mayAffectStance: false },
      );
    }
    if (this.trace) this.trace.initial = this.traceDecisionState();
  }

  fork(options?: {
    observe?: CombatObserver;
    trace?: boolean;
    omitReservedMarkGrants?: boolean;
    continueAfterDeadline?: boolean;
  }): Combat {
    const trace =
      (options === undefined || options.trace) && this.trace
        ? structuredClone(this.trace)
        : undefined;
    const actionTrace = trace && new Map<TimelineEntry, TraceAction>();
    const copyEntry = (entry: TimelineEntry) => {
      const copy = {
        ...entry,
        damageEvents: [...entry.damageEvents],
        marks: { ...entry.marks },
      };
      const action = this.actionTrace?.get(entry);
      if (trace && action) actionTrace?.set(copy, trace.actions[action.id - 1]);
      return copy;
    };
    const shareHistory = options !== undefined && !trace;
    const timeline = shareHistory
      ? this.timeline.slice()
      : this.timeline.map(copyEntry);
    if (shareHistory) {
      const currentCast = this.entryIndex;
      if (currentCast !== undefined)
        timeline[currentCast] = copyEntry(timeline[currentCast]);
      for (const { cast } of this.events)
        if (cast !== undefined && timeline[cast] === this.timeline[cast])
          timeline[cast] = copyEntry(timeline[cast]);
    }
    return {
      __proto__: Combat.prototype,
      ...this,
      timeline,
      trace,
      actionTrace,
      observer: options?.observe,
      stopWhen: undefined,
      currentHit: undefined,
      currentEventOrder: undefined,
      reservedMarkOrder: options?.omitReservedMarkGrants
        ? this.nextEventOrder
        : this.reservedMarkOrder,
      triggers: new Map(this.triggers),
      castFlags: new Set(this.castFlags),
      battleClock: this.battleClock.fork(options?.continueAfterDeadline),
      usedOverrides: this.usedOverrides && new Set(this.usedOverrides),
      initialCooldownCharges:
        this.initialCooldownCharges && new Map(this.initialCooldownCharges),
      unreferencedCooldowns:
        this.unreferencedCooldowns && new Map(this.unreferencedCooldowns),
      events: [...this.events],
      damageEvents: [],
      damageHistory: this.damageEvents.length
        ? {
            previous: this.damageHistory,
            events: this.damageEvents,
            length: this.damageEvents.length,
            count: (this.damageHistory?.count ?? 0) + this.damageEvents.length,
          }
        : this.damageHistory,
      breakWindows: [...this.breakWindows],
      stanceDamageByActor: new Map(this.stanceDamageByActor),
      jointAttackStanceDamageByKibo: new Map(
        this.jointAttackStanceDamageByKibo,
      ),
      buffs: new Map(this.buffs),
      fieldBuffs: new Map(this.fieldBuffs),
      cooldowns: {
        action: new Map(this.cooldowns.action),
        effect: new Map(this.cooldowns.effect),
      },
      fullRechargeAt: new Map(this.fullRechargeAt),
      resonanceCooldowns: new Set(this.resonanceCooldowns),
      marks: { ...this.marks },
      charges: new Map(this.charges),
      resources: new Map(this.resources),
    } as unknown as Combat;
  }

  oncePerCast(key: string): boolean {
    const id = `${this.entryIndex}/${key}`;
    if (this.castFlags.has(id)) return false;
    this.castFlags.add(id);
    return true;
  }

  requestMarks(requests: readonly MarkRequest[]): void {
    this.observer?.request?.(this, requests);
  }

  get stopped(): boolean {
    return this.stopWhen?.(this) ?? false;
  }

  runUntil<T>(stopWhen: CombatStop | undefined, run: () => T): T {
    const previous = this.stopWhen;
    this.stopWhen = stopWhen;
    try {
      return run();
    } finally {
      this.stopWhen = previous;
    }
  }

  private get entry(): TimelineEntry | undefined {
    return this.entryIndex === undefined
      ? undefined
      : this.timeline[this.entryIndex];
  }

  private applyInitialState(state: InitialState): void {
    const { stance } = this.scenario.enemy;
    if (state.stance !== undefined) {
      if (
        !stance ||
        !Number.isFinite(state.stance) ||
        state.stance <= 0 ||
        state.stance > stance.max
      )
        throw new RangeError(
          "Starting stance must be positive and at most the enemy stance maximum",
        );
      this.stanceRemaining = state.stance;
      if (state.stance <= (stance.jointAttackPoints?.[0] ?? 0) * stance.max)
        this.pendingJoint = { reachedAt: this.time };
    }
    for (const element of elements) {
      const amount = state.marks?.[element];
      if (amount !== undefined) {
        if (!Number.isInteger(amount) || amount < 0 || amount > markLimit)
          throw new RangeError(
            `Starting ${element} marks must be in 0–${markLimit}`,
          );
        this.marks[element] = amount;
      }
    }
    if (state.lastObtainedMark !== undefined)
      this.lastObtainedMark = state.lastObtainedMark;
    const actorIds = new Set(
      this.members.flatMap(({ character, kibo }) => [
        character.actor.id,
        kibo.actor.id,
      ]),
    );
    for (const [id, value] of Object.entries(state.charges ?? {})) {
      if (
        !actorIds.has(id) ||
        !Number.isFinite(value) ||
        value < 0 ||
        value > fullCharge
      )
        throw new RangeError(`Invalid starting charge for ${id}`);
      this.charges.set(id, value);
    }
    for (const [id, value] of Object.entries(state.resources ?? {})) {
      if (!Number.isFinite(value))
        throw new RangeError(`Invalid starting resource ${id}`);
      this.resources.set(id, value);
    }
    const cooldownIds = new Set<string>();
    for (const cooldown of state.cooldowns ?? []) {
      const { actorId, actionId, shared, remaining, charges } = cooldown;
      if (
        !actorIds.has(actorId) ||
        !Number.isFinite(remaining) ||
        remaining < 0 ||
        (charges !== undefined &&
          (!Number.isInteger(charges) || charges < 0 || shared))
      )
        throw new RangeError(
          `Invalid starting cooldown for ${actorId}/${actionId}`,
        );
      const id = JSON.stringify([
        shared ? "group" : "action",
        actorId,
        actionId,
      ]);
      if (cooldownIds.has(id))
        throw new Error(
          `Duplicate starting cooldown for ${actorId}/${actionId}`,
        );
      cooldownIds.add(id);
      this.fullRechargeAt.delete(id);
      this.cooldowns.action.set(id, Math.round(remaining));
      this.unreferencedCooldowns?.set(id, cooldown);
      if (!shared && (charges !== undefined || remaining > 0))
        this.initialCooldownCharges?.set(id, charges ?? 0);
      if (actionId === "resonance") this.resonanceCooldowns.add(id);
    }
    const active =
      state.activeMemberId === undefined
        ? this.main
        : this.members.find(
            ({ character }) => character.actor.id === state.activeMemberId,
          );
    if (!active)
      throw new Error(`Unknown starting member ${state.activeMemberId}`);
    if (state.opening === "already-active") this.active = active;
    else if (state.activeMemberId !== undefined)
      this.switchTo(active, { waitForEffects: false });
  }

  timingOverride(
    actor: Actor,
    action: Action,
  ): ActionTimingOverride | undefined {
    return this.overrides?.get(JSON.stringify([actor.id, action.id]));
  }

  motionDuration(actor: Actor, action: Action, hits: readonly Hit[]): number {
    return actionDuration(action, hits, this.timingOverride(actor, action));
  }

  motionInputs(
    actor: Actor,
    action: Action,
    hits: readonly Hit[],
    duration = this.motionDuration(actor, action, hits),
  ) {
    return actionInputDelays(
      action,
      hits,
      duration,
      this.timingOverride(actor, action),
    );
  }

  clockAction(actor: Actor, action: Action): Action {
    if (action.category !== "星極スキル") return action;
    const pause = this.timingOverride(actor, action)?.battleClockPause;
    return pause === undefined
      ? action
      : { ...action, battleClockPause: pause };
  }

  traceState(): TraceState {
    const { stance } = this.scenario.enemy;
    return {
      stance: stance && this.stanceAtHit(stance),
      marks: { ...this.marks },
      lastObtainedMark: this.lastObtainedMark,
      duringBreak: this.battleTime < (this.stanceRecoveryAt ?? 0),
      activeMemberId: this.active?.character.actor.id,
    };
  }

  traceDecisionState() {
    const state = this.traceState();
    const charges = Object.fromEntries(this.charges);
    const resources = Object.fromEntries(this.resources);
    return {
      at: this.time,
      battleAt: this.battleTime,
      ...state,
      charges,
      resources,
      skillInputAt: this.skillInputAt,
      attackInputAt: this.attackInputAt,
      resonanceInputAt: this.inputReadyAt({ category: "星響スキル" }),
      stateFingerprint: JSON.stringify({
        state,
        charges,
        resources,
        timelineCount: this.timeline.length,
        damageEventCount:
          (this.damageHistory?.count ?? 0) + this.damageEvents.length,
        lastDamage: (
          this.damageEvents.at(-1) ??
          this.damageHistory?.events[this.damageHistory.length - 1]
        )?.damage,
        cooldowns: [...this.cooldowns.action],
        effectCooldowns: [...this.cooldowns.effect],
        fullRechargeAt: [...this.fullRechargeAt],
        initialCooldownCharges: [...(this.initialCooldownCharges ?? [])],
        resonanceCooldowns: [...this.resonanceCooldowns],
        buffs: [...this.buffs],
        fieldBuffs: [...this.fieldBuffs],
        pendingEvents: this.events.map(
          ({ at, order, cast, hit, repeatsMark }) => [
            at,
            order,
            cast,
            hit,
            repeatsMark,
          ],
        ),
        deadline: this.actionDeadline,
        stanceRemaining: this.stanceRemaining,
        lastStanceHitAt: this.lastStanceHitAt,
        brokenUntil: this.brokenUntil,
        stanceRecoveryAt: this.stanceRecoveryAt,
        breakPursuit: this.breakPursuit,
        breaksOnEntry: this.breaksOnEntry,
        nextJointAttackPoint: this.nextJointAttackPoint,
        pendingJoint: this.pendingJoint,
        heldFinalJoint: this.heldFinalJoint,
        resumeAfterSpecial: this.resumeAfterSpecial,
      }),
    };
  }

  *withInput<T>(decision: number, run: () => Operation<T>): Decision<T> {
    const previous = this.currentDecision;
    this.currentDecision = decision;
    try {
      return yield* resolveDecision(run());
    } finally {
      this.currentDecision = previous;
    }
  }

  get actionDeadline(): number {
    return this.battleClock.deadline;
  }

  get battleTime(): number {
    return this.battleClock.elapsedAt(this.time);
  }

  battleTimeAt(at: number): number {
    return this.battleClock.elapsedAt(at);
  }

  buff(effect: Buff, count = 1, source = this.buffSource()): number {
    const key = `${effect.target}:${effect.id}`;
    const elapsed = this.battleTime;
    const stacks = activeBuffStacks(this.buffs.get(key), elapsed);
    if (count === 0) return stacks;
    const activeStacks = Math.min(stacks + count, effect.maxStacks ?? 1);
    const applied = {
      ...effect,
      ...source,
      stacks: activeStacks,
      expiresAt: elapsed + effect.duration * second,
    };
    this.buffs.set(key, applied);
    this.observer?.buff?.(this, applied);
    return activeStacks;
  }

  private buffSource(): BuffSource | undefined {
    if (!this.observer?.hit && !this.observer?.buff) return;
    const cast = this.entryIndex;
    return (
      this.transitionSource ??
      (cast === undefined
        ? undefined
        : {
            source: this.entry?.actor,
            cast,
            triggeredBy: this.triggers.get(cast),
          })
    );
  }

  buffStacks(id: string, target: string | undefined): number {
    const buff =
      target === undefined
        ? this.fieldBuffs.get(id)
        : this.buffs.get(`${target}:${id}`);
    return buff ? activeBuffStacks(buff, this.battleTime) : 0;
  }

  *activeBuffExpiries() {
    const elapsed = this.battleTime;
    for (const buff of this.buffs.values())
      if (Number.isFinite(buff.expiresAt) && buff.expiresAt > elapsed)
        yield buff;
    for (const { effect, expiresAt } of this.fieldBuffs.values())
      if (Number.isFinite(expiresAt) && expiresAt > elapsed)
        yield { ...effect, target: undefined, expiresAt };
  }

  removeBuff(id: string, target: string): void {
    this.buffs.delete(`${target}:${id}`);
  }

  hasBuff(
    id: string,
    target = partyTarget,
    at = this.time,
    clock = this.battleClock,
  ): boolean {
    return (
      (this.buffs.get(`${target}:${id}`)?.expiresAt ?? 0) > clock.elapsedAt(at)
    );
  }

  buffOnField(effect: Omit<Buff, "target">, linger = 0, count = 1): number {
    const previous = this.fieldBuffs.get(effect.id);
    const elapsed = this.battleTime;
    const current = activeBuffStacks(previous, elapsed);
    if (count === 0) return current;
    const stacks = Math.min(current + count, effect.maxStacks ?? 1);
    const expiresAt = elapsed + effect.duration * second;
    const source = { ...this.buffSource(), onField: true } as const;
    this.fieldBuffs.set(effect.id, {
      effect,
      expiresAt,
      linger,
      stacks,
      source,
    });
    this.observer?.buff?.(this, { ...effect, ...source, stacks });
    if (this.active)
      this.applyFieldBuff(
        effect,
        this.active,
        effect.duration + linger,
        stacks,
        source,
      );
    return stacks;
  }

  private applyFieldBuff(
    effect: PartyBuff,
    member: Member,
    duration: number,
    stacks: number,
    source: BuffSource | undefined,
  ): void {
    const target = member.character.actor.id;
    this.removeBuff(effect.id, target);
    if (duration > 0)
      this.buff({ ...effect, target, duration }, stacks, source);
  }

  countMarks(element: Element): number {
    return this.marks[element];
  }

  markStock(): Readonly<Required<Marks>> {
    return { ...this.marks };
  }

  marksConsumedBy(
    hit: Pick<Hit, "consumes">,
    stock: Readonly<Marks> = this.marks,
  ): Marks | undefined {
    return wantedMarks(hit, stock);
  }

  private marksGrantedBy(actor: Actor, action: Action): Marks | undefined {
    const { grantsMarks } = action;
    return typeof grantsMarks === "function"
      ? grantsMarks(this, actor)
      : grantsMarks;
  }

  characterStageFor(actor: Actor): number {
    return this.characterMembers.get(actor)?.characterStage ?? 0;
  }

  gainMarks(element: Element, amount: number, declared = false): number {
    if (
      this.currentEventOrder !== undefined &&
      this.reservedMarkOrder !== undefined &&
      this.currentEventOrder < this.reservedMarkOrder
    )
      return 0;
    const granted = grantedMarks(this.marks[element], amount);
    this.changeMarks(element, granted);
    if (granted > 0) this.lastObtainedMark = element;
    if (granted && this.entry) trackAnimaMarks(this, this.entry.actor, element);
    if (granted && this.active)
      gainAnimaCharge(this, this.active.character.actor);
    if (granted && this.entryIndex !== undefined)
      this.observer?.markGrant?.(this.entryIndex, element, declared);
    return granted;
  }

  private grantMarks(grant: MarkGrant | undefined): void {
    const marks = resolveMarkGrant(
      grant,
      this.marks,
      this.lastObtainedMark,
      this.time,
    );
    if (!marks && grant !== "repeatLast") return;
    let obtained: Element | undefined;
    for (const element of elements) {
      const amount = marks?.[element];
      if (amount && this.gainMarks(element, amount, true) > 0)
        obtained = element;
    }
    if (grant === "repeatLast")
      this.observer?.repeatMark?.(this, {
        at: this.time,
        order: this.currentEventOrder,
        element: obtained,
      });
  }

  animaFor(actor: Actor): { id: AnimaId; stage: AnimaStage } | undefined {
    const member = this.characterMembers.get(actor);
    if (
      member &&
      !member.disabledAnima &&
      animaMatchesRole(member.anima, actor)
    ) {
      return { id: member.anima, stage: member.animaStage };
    }
  }

  equipmentFor(actor: Actor): EquipmentId | undefined {
    const member = this.characterMembers.get(actor);
    return member?.disabledEquipment ? undefined : member?.equipment;
  }

  equipmentAffixRank(actor: Actor, affix: number): number | undefined {
    return this.characterMembers.get(actor)?.equipmentAffixes?.[affix];
  }

  healParty(actor: Actor, category: Action["category"]): void {
    healAnima(this, actor, category);
    healWithEquipment(this, actor);
  }

  shieldParty(): void {
    if (this.active) shieldAnima(this, this.active.character.actor);
  }

  resource(id: string): number {
    return this.resources.get(id) ?? 0;
  }

  setResource(id: string, amount: number): void {
    this.resources.set(id, amount);
  }

  gainCharge(actor: Actor, amount: number): number {
    const recovered =
      amount *
      (1 +
        (this.bonuses(actor, undefined, true).chargeRecovery ?? 0) +
        this.marks.wind * this.scenario.windCharge.held);
    this.gainFixedCharge(actor, recovered);
    return recovered;
  }

  private gainHitCharge(actor: Actor, amount: number): void {
    const recovered = this.gainCharge(actor, amount);
    if (actor !== this.active?.character.actor) return;
    for (const member of this.members) {
      if (member !== this.active)
        this.gainFixedCharge(member.character.actor, recovered / 2);
    }
  }

  gainFixedCharge(actor: Actor, amount: number): void {
    const charge = this.charges.get(actor.id) ?? 0;
    this.charges.set(actor.id, Math.min(fullCharge, charge + amount));
  }

  ready(actor: Actor, action: Action, at = this.time): boolean {
    return (
      actionCooldowns(actor, action).every((cooldown) =>
        this.cooldownReady("action", cooldown, at),
      ) && (this.charges.get(actor.id) ?? 0) >= (action.chargeCost ?? 0)
    );
  }

  inputRejection(actor: Actor, action: Action): string | undefined {
    if (!this.inputReady(action))
      return `Input locked until ${this.inputReadyAt(action)} ms`;
    return this.actionRejection(actor, action);
  }

  actionRejection(actor: Actor, action: Action): string | undefined {
    const cooldown = actionCooldowns(actor, action).find(
      (cooldown) => !this.cooldownReady("action", cooldown),
    );
    if (cooldown)
      return `Cooldown until ${this.cooldownAvailableAt("action", cooldown)} ms`;
    const charge = this.charges.get(actor.id) ?? 0;
    if (charge < (action.chargeCost ?? 0))
      return `Charge ${charge} is below the required ${action.chargeCost}`;
    return action.inputRequirement?.(this, actor);
  }

  reduceActionCooldown(actor: Actor, action: Action, duration: number): void {
    for (const cooldown of actionCooldowns(actor, action)) {
      this.applyInitialCooldownCharges(cooldown);
      this.reduceCooldown(cooldown.id, duration);
    }
  }

  reduceResonanceCooldowns(duration: number): void {
    for (const id of this.resonanceCooldowns) this.reduceCooldown(id, duration);
  }

  private reduceCooldown(id: string, duration: number): void {
    const full = this.fullRechargeAt.get(id);
    if (full !== undefined)
      this.fullRechargeAt.set(
        id,
        Math.max(this.time, full - duration * second),
      );
    const readyAt = this.cooldowns.action.get(id);
    if (readyAt !== undefined && readyAt > this.time)
      this.cooldowns.action.set(
        id,
        Math.max(this.time, readyAt - duration * second),
      );
  }

  get isEnemyBroken(): boolean {
    return this.battleTime < this.brokenUntil;
  }

  get pursuitStacks(): number {
    const { stance } = this.scenario.enemy;
    if (
      (this.stanceRecoveryAt !== undefined &&
        this.battleTime >= this.stanceRecoveryAt) ||
      (stance &&
        this.stanceRemaining > 0 &&
        this.stanceRemaining < stance.max &&
        this.recoveredStance(stance) === stance.max)
    )
      return 0;
    return this.breakPursuit;
  }

  get breakTimeRemaining(): number {
    return Math.max(
      0,
      Math.min(this.breakEnd, this.actionDeadline) - this.time,
    );
  }

  get breakEnd(): number {
    return this.hasBreakBonus
      ? this.battleClock.actionAt(this.brokenUntil)
      : this.time;
  }

  get breakDamageEnd(): number {
    return this.hasBreakBonus && this.stanceRecoveryAt !== undefined
      ? this.battleClock.actionAt(this.stanceRecoveryAt)
      : this.time;
  }

  get hasBreakBonus(): boolean {
    return (this.scenario.enemy.stance?.damageMultiplier ?? 1) > 1;
  }

  get returnToMainForBreak(): boolean {
    return (
      this.breakTimeRemaining > second &&
      this.active !== this.main &&
      this.breaksOnEntry < this.breakWindows.length
    );
  }

  get breakBattleEnd(): number {
    return this.brokenUntil;
  }

  get stanceDepleted(): boolean {
    return this.stanceRemaining === 0;
  }

  get breakDamageBattleEnd(): number | undefined {
    return this.stanceRecoveryAt;
  }

  hasPendingStanceEffects(through: number): boolean {
    for (const event of this.events) {
      if (event.at > through) break;
      if (event.mayAffectStance !== false) return true;
    }
    return false;
  }

  memberForActor(actor: Actor): Member | undefined {
    return this.characterMembers.get(actor);
  }

  tryEffectCooldown(cooldown: Cooldown): boolean {
    if (!this.effectReady(cooldown)) return false;
    this.startCooldown("effect", cooldown);
    return true;
  }

  effectReady(cooldown: Cooldown, at = this.time): boolean {
    return this.cooldownReady("effect", cooldown, at);
  }

  canTriggerKiboSkill(member: Member): boolean {
    if (member.disabledKibo) return false;
    const { actor, skills } = member.kibo;
    return skills.some((skill) => this.ready(actor, skill));
  }

  inputReady(action?: Pick<Action, "category">): boolean {
    return this.time >= this.inputReadyAt(action);
  }

  inputReadyAt(action?: Pick<Action, "category">): number {
    if (
      action?.category === "星響スキル" &&
      this.resonanceInputAt !== undefined
    )
      return this.resonanceInputAt;
    return usesSkillInput(action) ? this.skillInputAt : this.attackInputAt;
  }

  switchTo(member: Member, { waitForEffects = true } = {}): void {
    const previous = this.active;
    if (previous === member) return;

    this.mainFollowUps = undefined;
    this.active = member;
    this.resonanceInputAt = undefined;
    this.breaksOnEntry = this.breakWindows.length;
    this.skillInputAt = this.time;
    this.attackInputAt = this.time;
    const elapsed = this.battleTime;
    for (const {
      effect,
      expiresAt,
      linger,
      stacks,
      source,
    } of this.fieldBuffs.values()) {
      if (expiresAt <= elapsed) continue;
      if (previous)
        this.applyFieldBuff(effect, previous, linger, stacks, source);
      this.applyFieldBuff(
        effect,
        member,
        (expiresAt - elapsed) / second + linger,
        stacks,
        source,
      );
    }
    const transition = this.log(
      member.character.actor,
      member.character.actor.id,
      previous ? "交代" : "出場",
    );
    const tracedTransition = this.traceAction(
      transition,
      "switch",
      this.currentDecision ? "input" : "automatic",
    );
    const source = this.transitionSource;
    const cast = this.timeline.length - 1;
    const observesBuffSource = this.observer?.hit || this.observer?.buff;
    try {
      if (!member.disabledKibo) {
        if (observesBuffSource)
          this.transitionSource = { source: member.kibo.actor, cast };
        member.kibo.onEntry?.(this, member.kibo.actor);
      }
      if (observesBuffSource)
        this.transitionSource = { source: member.character.actor, cast };
      enterWithEquipment(this, member.character.actor);
    } finally {
      this.transitionSource = source;
    }

    const exit = previous?.character.onExit;
    const entry = member.character.onEntry;
    const exitDurationMs =
      previous && exit && this.ready(previous.character.actor, exit)
        ? this.cast(
            previous,
            previous.character.actor,
            exit,
            false,
            "automatic",
            tracedTransition?.id,
          )
        : 0;
    const entryDurationMs =
      entry && this.ready(member.character.actor, entry)
        ? this.cast(
            member,
            member.character.actor,
            entry,
            true,
            "automatic",
            tracedTransition?.id,
          )
        : 0;
    this.advanceUntil(
      this.time +
        (waitForEffects ? Math.max(exitDurationMs, entryDurationMs) : 0),
    );
  }

  startAction(
    member: Member,
    action: Action,
    followUps: readonly PlannedAction[] = [],
  ): void {
    this.heldFinalJoint = undefined;
    if (member === this.main)
      this.mainFollowUps = followUps.length
        ? { previous: action, inputs: followUps }
        : undefined;
    this.cast(member, member.character.actor, action, true, "input");
    this.advanceUntil(this.time);
  }

  get specialResumeAt(): number {
    return this.resumeAfterSpecial;
  }

  canStartKiboSpecial(member: Member): boolean {
    return (
      !member.disabledKibo &&
      this.time < this.actionDeadline &&
      this.ready(member.kibo.actor, member.kibo.special)
    );
  }

  startKiboSpecial(member: Member, nextInput?: PlannedAction): number {
    const { actor, special } = member.kibo;
    if (!this.canStartKiboSpecial(member)) return this.time;
    const begun = this.trace?.actions.length;
    this.cast(member, actor, special, false, "input");
    const timing = kiboSpecialInput(
      member,
      nextInput,
      this.time,
      this.skillInputAt,
      this.attackInputAt,
      this.timingOverride(actor, special),
    );
    this.skillInputAt = timing.skill;
    this.attackInputAt = timing.attack;
    this.resonanceInputAt = timing.resonance ?? this.resonanceInputAt;
    this.resumeAfterSpecial = timing.resumeAt;
    const traced =
      begun === undefined ? undefined : this.trace?.actions[begun]?.timing;
    if (traced) {
      traced.skillInputAt = timing.skill;
      traced.attackInputAt = timing.attack;
      traced.resonanceInputAt = timing.resonance;
      traced.resumeAt = timing.resumeAt;
    }
    this.advanceUntil(this.time);
    return timing.resumeAt;
  }

  perform(
    member: Member,
    actor: Actor,
    actions: Action | readonly Action[],
    nextInput?: PlannedAction,
  ): void {
    if (
      this.time >= this.actionDeadline ||
      (member.disabledKibo && actor === member.kibo.actor)
    )
      return;
    const isCharacter = actor === member.character.actor;
    for (const action of Array.isArray(actions) ? actions : [actions]) {
      if (this.time >= this.actionDeadline) return;
      if (!this.ready(actor, action)) continue;
      if (action === member.kibo.special) {
        this.advanceUntil(this.startKiboSpecial(member, nextInput));
        continue;
      }
      const durationMs = this.cast(member, actor, action, isCharacter, "input");
      this.advanceUntil(this.time + (isCharacter ? durationMs : 0));
    }
  }

  wait(until = this.actionDeadline): void {
    let nextCooldown = Infinity;
    for (const at of this.cooldowns.action.values())
      if (at > this.time) nextCooldown = Math.min(nextCooldown, at);
    const elapsed = this.battleTime;
    let nextExpiry = Infinity;
    for (const { expiresAt } of this.buffs.values())
      if (expiresAt > elapsed) nextExpiry = Math.min(nextExpiry, expiresAt);
    const nextBuffExpiry = this.battleClock.actionAt(nextExpiry);
    const jointReadyAt =
      this.pendingJoint && this.active
        ? this.jointCooldownEnd(this.active.kibo.actor)
        : 0;
    this.advanceUntil(
      Math.ceil(
        Math.min(
          this.events[0]?.at ?? Infinity,
          nextCooldown,
          nextBuffExpiry,
          jointReadyAt > this.time ? jointReadyAt : Infinity,
          this.skillInputAt > this.time ? this.skillInputAt : Infinity,
          this.attackInputAt > this.time ? this.attackInputAt : Infinity,
          until,
          this.actionDeadline,
        ),
      ),
    );
  }

  get totalDamage(): number {
    return this.timeline.reduce((total, entry) => total + entry.damage, 0);
  }

  private *allDamageEvents(): Iterable<DamageEvent> {
    const history: DamageHistory[] = [];
    for (let segment = this.damageHistory; segment; segment = segment.previous)
      history.push(segment);
    for (const { events, length } of history.reverse())
      for (let index = 0; index < length; index++) yield events[index];
    yield* this.damageEvents;
  }

  result(): Result {
    const totalDamage = this.totalDamage;
    const elapsedDamage = (event: DamageEvent): DamageEvent => ({
      ...event,
      at: this.battleClock.elapsedAt(event.at),
    });
    const trace = this.trace;
    if (trace) trace.endedAt = { at: this.time, battleAt: this.battleTime };
    if (trace && this.unreferencedCooldowns)
      trace.unreferencedCooldowns = [...this.unreferencedCooldowns.values()];
    if (trace && this.overrides) {
      trace.unusedOverrides = [...this.overrides.values()]
        .filter((override) => !this.usedOverrides?.has(override))
        .map(({ actorId, actionId }) => ({ actorId, actionId }));
    }
    return {
      ...(trace ? { trace } : {}),
      totalDamage,
      damagePerSecond: totalDamage / (this.scenario.duration / second),
      timeline: this.timeline.map((entry) => ({
        ...entry,
        at: this.battleClock.elapsedAt(entry.at),
        damageEvents: entry.damageEvents.map(elapsedDamage),
      })),
      damageEvents: this.damageHistory
        ? Array.from(this.allDamageEvents(), elapsedDamage)
        : this.damageEvents.map(elapsedDamage),
      breakWindows: this.breakWindows.map(({ start, end }) => ({
        start,
        end: Math.min(end, this.scenario.duration),
      })),
      stanceDamageByActor: this.stanceDamageByActor,
      jointAttackStanceDamageByKibo: this.jointAttackStanceDamageByKibo,
    };
  }

  private cooldownReady(
    scope: CooldownScope,
    cooldown: Cooldown,
    at = this.time,
  ): boolean {
    return this.cooldownAvailableAt(scope, cooldown) <= at;
  }

  private cooldownAvailableAt(
    scope: CooldownScope,
    cooldown: Cooldown,
  ): number {
    const readyAt = this.cooldowns[scope].get(cooldown.id) ?? 0;
    if (scope === "effect") return readyAt;
    this.unreferencedCooldowns?.delete(cooldown.id);
    const available = this.initialCooldownCharges?.get(cooldown.id);
    if (available === undefined) return readyAt;
    if (available > (cooldown.maxCharges ?? 0))
      throw new RangeError(
        `Starting charges exceed the maximum for ${cooldown.id}`,
      );
    if (available === cooldown.maxCharges) return 0;
    return readyAt - available * Math.round(cooldown.duration * second);
  }

  private applyInitialCooldownCharges(cooldown: Cooldown): void {
    const { id, maxCharges } = cooldown;
    const charges = this.initialCooldownCharges?.get(id);
    if (charges === undefined) return;
    const readyAt = this.cooldownAvailableAt("action", cooldown);
    const full = this.startedCooldownFullAt(cooldown);
    this.initialCooldownCharges?.delete(id);
    if (!maxCharges) return;
    if (charges === maxCharges) {
      this.cooldowns.action.delete(id);
      return;
    }
    if (full !== undefined) this.fullRechargeAt.set(id, full);
    this.cooldowns.action.set(id, readyAt);
  }

  private startedCooldownFullAt(cooldown: Cooldown): number | undefined {
    const { id, maxCharges, duration } = cooldown;
    const charges = this.initialCooldownCharges?.get(id);
    if (maxCharges && charges !== undefined && charges < maxCharges)
      return (
        (this.cooldowns.action.get(id) ?? 0) +
        (maxCharges - charges - 1) * Math.round(duration * second)
      );
    return this.fullRechargeAt.get(id);
  }

  private startCooldown(scope: CooldownScope, cooldown: Cooldown): void {
    if (scope === "action") this.applyInitialCooldownCharges(cooldown);
    const { ready, full } = usedCooldown(
      cooldown,
      this.time,
      this.fullRechargeAt.get(cooldown.id),
    );
    if (full !== undefined) this.fullRechargeAt.set(cooldown.id, full);
    this.cooldowns[scope].set(cooldown.id, ready);
  }

  pendingMarkRepeats(through: number): ObservedEvent[] {
    return this.events
      .filter(
        ({ at, repeatsMark }) => repeatsMark && at > this.time && at <= through,
      )
      .map(({ at, order }) => ({ at, order }));
  }

  firstPendingHitAt(cast: number): number | undefined {
    return this.events.find((event) => event.cast === cast && event.hit)?.at;
  }

  lastPendingHitAt(cast: number): number | undefined {
    return this.events.findLast((event) => event.cast === cast && event.hit)
      ?.at;
  }

  lastPendingEffectAt(
    fromCast: number,
    before = this.actionDeadline,
  ): number | undefined {
    return this.events.findLast(
      ({ cast, at }) => cast !== undefined && cast >= fromCast && at < before,
    )?.at;
  }

  lastHitAtThrough(through: number): number | undefined {
    return this.events.findLast((event) => event.hit && event.at <= through)
      ?.at;
  }

  hasPendingEventsAt(at: number): boolean {
    return (this.events[0]?.at ?? Infinity) <= at;
  }

  schedule(
    times: number | readonly number[],
    effect: (combat: Combat) => void,
    metadata?: Pick<ScheduledEvent, "hit" | "repeatsMark" | "mayAffectStance">,
  ): void {
    const order = this.nextEventOrder++;
    const cast = this.entryIndex;
    const run =
      cast === undefined
        ? effect
        : (combat: Combat) => combat.attribute(cast, () => effect(combat));
    for (const offset of typeof times === "number" ? [times] : times) {
      const at = this.time + Math.round(offset * second);
      this.queueEvent({
        at,
        order,
        run,
        cast,
        ...metadata,
        repeatsMark: metadata?.repeatsMark ?? false,
      });
    }
  }

  scheduleEvery(
    interval: number,
    effect: (combat: Combat) => void,
    metadata?: Pick<ScheduledEvent, "mayAffectStance">,
  ): void {
    const order = this.nextEventOrder++;
    const step = Math.round(interval * second);
    const cast = this.entryIndex;
    const scheduleNext = (combat: Combat) =>
      combat.queueEvent({
        at: combat.time + step,
        order,
        run,
        cast,
        ...metadata,
      });
    const run = (combat: Combat) => {
      if (cast === undefined) effect(combat);
      else combat.attribute(cast, () => effect(combat));
      scheduleNext(combat);
    };
    scheduleNext(this);
  }

  private queueEvent(event: ScheduledEvent): void {
    const next = this.events.findIndex(
      (pending) =>
        pending.at > event.at ||
        (pending.at === event.at && pending.order > event.order),
    );
    this.events.splice(next === -1 ? this.events.length : next, 0, event);
  }

  advanceUntil(time: number, stopWhen?: CombatStop): void {
    if (this.stopped || stopWhen?.(this)) return;
    const end = Math.min(
      Math.max(Math.round(time), this.time),
      this.actionDeadline,
    );
    while (this.events[0] && this.events[0].at <= end) {
      const event = this.events.shift();
      if (!event) break;
      this.time = event.at;
      const previous = this.currentEventOrder;
      this.currentEventOrder = event.order;
      try {
        this.observer?.event?.(this, event);
        event.run(this);
      } finally {
        this.currentEventOrder = previous;
      }
      if (this.stopped || stopWhen?.(this)) return;
    }
    this.time = end;
    if (this.time >= this.resumeAfterSpecial) this.resumeAfterSpecial = 0;
  }

  private cast(
    member: Member,
    actor: Actor,
    action: Action,
    triggerKibo = false,
    source: TraceAction["source"] = "automatic",
    causedBy?: number,
    triggeredBy?: number,
  ): number {
    const clockAction = this.clockAction(actor, action);
    this.battleClock.applyAction(this.time, clockAction);
    const entryIndex = this.timeline.length;
    const entry = this.log(
      actor,
      member.character.actor.id,
      action.name,
      action.category,
    );
    const trace = this.traceAction(entry, action.id, source, causedBy);
    if (
      triggeredBy !== undefined &&
      (this.observer?.hit || this.observer?.buff)
    )
      this.triggers.set(entryIndex, triggeredBy);
    this.observer?.cast?.(this, {
      actor,
      action,
      cast: entryIndex,
      at: this.time,
    });
    const override = this.timingOverride(actor, action);
    if (override) {
      if (
        override.battleClockPause !== undefined &&
        action.category !== "星極スキル"
      )
        throw new RangeError(
          `${actor.id}/${action.id} does not pause the battle clock`,
        );
      this.usedOverrides?.add(override);
    }
    for (const cooldown of actionCooldowns(actor, action)) {
      this.startCooldown("action", cooldown);
      if (actor === member.character.actor && action.category === "星響スキル")
        this.resonanceCooldowns.add(cooldown.id);
    }
    if (action.chargeCost) {
      this.charges.set(
        actor.id,
        (this.charges.get(actor.id) ?? 0) - action.chargeCost,
      );
    }
    const hits = actionHits(this, actor, action);
    const { onEnd, grantsMarksOnEnd, partyBuffOnEnd } = action;
    const hitsAfterEnd = actionHitsAfterEnd(this, actor, action);
    const duration = this.motionDuration(actor, action, hits);
    const durationMs = Math.round(duration * second);
    const starflash =
      action === member.character.onEntry
        ? "entry"
        : action === member.character.onExit
          ? "exit"
          : undefined;
    const setsInput = actor === this.active?.character.actor;
    if (setsInput || trace) {
      const delays = this.motionInputs(actor, action, hits, duration);
      if (setsInput) {
        this.resonanceInputAt = undefined;
        this.skillInputAt = this.time + delays.skill;
        this.attackInputAt = this.time + delays.attack;
      }
      if (trace) {
        trace.timing = {
          endAt: this.time + durationMs,
          transitionReferenceAt: this.time + delays.reference,
          skillInputAt: setsInput ? this.skillInputAt : undefined,
          attackInputAt: setsInput ? this.attackInputAt : undefined,
          battleClockPause: Math.round(
            (clockAction.battleClockPause ?? 0) * second,
          ),
        };
      }
    }
    this.attribute(entryIndex, () => {
      actor.onCast?.(this, actor, action);
      if (actor === member.character.actor) {
        castEquipment(this, actor, action.category);
      }
      this.grantMarks(this.marksGrantedBy(actor, action));
      if (actor === member.character.actor) {
        castAnima(this, actor, action, starflash);
      }
      for (const buff of action.partyBuffsOnStart?.(this, actor) ?? [])
        this.buff({ ...buff, target: partyTarget });
      action.onStart?.(this, actor);

      for (const [index, hit] of hits.entries()) {
        const triggersKibo = index === 0 && triggerKibo;
        this.schedule(
          hit.at,
          (combat) => {
            combat.hit(hit, "action", index, action);
            if (triggersKibo && combat.active === member)
              combat.triggerKiboSkills(member, entryIndex);
          },
          {
            hit: true,
            repeatsMark: hit.grantsMarks === "repeatLast",
          },
        );
      }
      if (onEnd || grantsMarksOnEnd || partyBuffOnEnd) {
        this.schedule(
          duration,
          (combat) => {
            combat.grantMarks(grantsMarksOnEnd);
            onEnd?.(combat, actor);
            if (partyBuffOnEnd)
              combat.buff({ ...partyBuffOnEnd, target: partyTarget });
          },
          {
            repeatsMark: grantsMarksOnEnd === "repeatLast",
            mayAffectStance: onEnd ? undefined : false,
          },
        );
      }
      for (const [index, hit] of hitsAfterEnd.entries()) {
        const at = (durationMs + Math.round(hit.at * second)) / second;
        this.schedule(
          at,
          (combat) => combat.hit(hit, "afterEnd", index, action),
          {
            hit: true,
            repeatsMark: hit.grantsMarks === "repeatLast",
          },
        );
      }
    });
    return durationMs;
  }

  private log(
    actor: Actor,
    memberId: string,
    action: string,
    category?: Action["category"],
  ): TimelineEntry {
    const entry: TimelineEntry = {
      at: this.time,
      actor,
      memberId,
      action,
      category,
      damage: 0,
      damageEvents: [],
      marks: {},
    };
    this.timeline.push(entry);
    return entry;
  }

  private traceAction(
    entry: TimelineEntry,
    actionId: string,
    source: TraceAction["source"],
    causedBy?: number,
  ): TraceAction | undefined {
    if (!this.trace) return;
    const cause = this.entry && this.actionTrace?.get(this.entry);
    const action: TraceAction = {
      id: this.trace.actions.length + 1,
      actorId: entry.actor.id,
      memberId: entry.memberId,
      actionId,
      name: entry.action,
      category: entry.category,
      source,
      decision: this.currentDecision,
      causedBy: causedBy ?? cause?.id,
      at: this.time,
      battleAt: this.battleTime,
      state: this.traceState(),
      hits: [],
      damageEvents: [],
      markChanges: [],
    };
    this.trace.actions.push(action);
    this.actionTrace?.set(entry, action);
    return action;
  }

  private attribute<T>(entryIndex: number, run: () => T): T {
    const previous = this.entryIndex;
    this.entryIndex = entryIndex;
    try {
      return run();
    } finally {
      this.entryIndex = previous;
    }
  }

  hit(
    hit: Omit<Hit, "at">,
    phase: TraceHit["phase"] = "effect",
    index?: number,
    action?: Action,
  ): void {
    const entry = this.entry;
    if (!entry) return;
    const begin = this.beginTraceHit(entry, hit, phase, index);
    const observed = this.observeHit(entry.actor, hit, phase, index, action);
    const damage = this.applyHit(entry, hit, observed);
    const stance = this.damageStance(entry, damage);
    begin?.(damage, stance);
    if (action && this.entryIndex !== undefined)
      this.observer?.hitAt?.(entry.actor, action, this.entryIndex, this.time);
    if (observed) {
      observed.canDamageStance = this.hasBreakBonus && stance !== undefined;
      observed.pursuitAfter = this.pursuitStacks;
      this.observer?.hit?.(this, observed);
    }
  }

  private observeHit(
    actor: Actor,
    hit: ObservedHit["hit"],
    phase: ObservedHit["phase"],
    index?: number,
    action?: Action,
  ): ObservedHit | undefined {
    if (
      !this.observer?.hit ||
      this.entryIndex === undefined ||
      this.observer.observesHit?.(actor, hit) === false
    )
      return;
    const buffs: ObservedBuff[] = [];
    const elapsed = this.battleTime;
    if (this.observer.observesHitBuffs?.(actor) !== false)
      for (const buff of this.buffs.values())
        if (
          buff.expiresAt > elapsed &&
          (buff.target === partyTarget || buff.target === actor.id)
        )
          buffs.push(buff);
    return {
      actor,
      action,
      category: this.entry?.category,
      cast: this.entryIndex,
      at: this.time,
      battleAt: elapsed,
      order: this.currentEventOrder,
      phase,
      index,
      hit,
      before: { ...this.marks },
      consumed: {},
      pursuitAfter: 0,
      duringBreak: this.isEnemyBroken,
      canDamageStance: false,
      buffs,
    };
  }

  private beginTraceHit(
    entry: TimelineEntry,
    hit: Omit<Hit, "at">,
    phase: TraceHit["phase"],
    index?: number,
  ): ((breakDamage: number, stance?: number) => void) | undefined {
    const trace = this.actionTrace?.get(entry);
    if (!trace) return;
    const before = this.traceState();
    const previous = this.currentHit;
    const recorded: TraceHit = {
      id: trace.hits.length + 1,
      at: this.time,
      battleAt: this.battleTime,
      phase,
      index,
      element: hit.element,
      multiplier: hit.multiplier,
      stanceBefore: before.stance,
      marksBefore: before.marks,
      marksAfter: {},
      damage: 0,
      breakDamage: 0,
      duringBreak: before.duringBreak,
    };
    trace.hits.push(recorded);
    this.currentHit = { entry, hit: recorded };
    return (breakDamage, stance) => {
      this.currentHit = previous;
      const after = this.traceState();
      this.finishTraceStance(recorded, stance ?? after.stance);
      recorded.marksAfter = after.marks;
      recorded.breakDamage = breakDamage;
    };
  }

  private finishTraceStance(hit: TraceHit, stance: number | undefined): void {
    hit.stanceAfter = stance;
    if (hit.stanceBefore !== undefined && stance !== undefined)
      hit.stanceDamage = Math.max(0, hit.stanceBefore - stance);
  }

  private applyHit(
    entry: TimelineEntry,
    hit: Omit<Hit, "at">,
    observed?: ObservedHit,
  ): number {
    const { actor } = entry;
    const enemy = this.scenario.enemy;
    this.breakPursuit = this.pursuitStacks;
    if (
      this.stanceRecoveryAt !== undefined &&
      this.battleTime >= this.stanceRecoveryAt
    )
      this.stanceRecoveryAt = undefined;
    const bonuses = this.bonuses(actor, {
      element: hit.element,
      category: entry.category,
    });
    if (entry.category === "チャージ攻撃")
      addBonuses(bonuses, chargedAnimaBonuses(this, actor));
    const actionBonus =
      actor.actionBonuses?.[entry.category ?? "通常攻撃"] ?? 0;
    bonuses.damageBonus = (bonuses.damageBonus ?? 0) + actionBonus;
    let breakDamage = this.breakDamage(actor, hit, bonuses);
    const category =
      entry.category === "チャージ攻撃"
        ? entry.action
        : (entry.category ?? entry.action);
    this.recordDamage(
      entry,
      category,
      {
        kind: "normal",
        actor,
        enemy,
        bonuses,
        element: hit.element,
        multiplier: hit.multiplier,
        defense: hit.scalesWithDefense ? this.defenseStats(actor) : undefined,
      },
      entry.category,
    );

    if (
      this.active?.character.actor === actor &&
      this.marks.light > 0 &&
      this.tryEffectCooldown(lightOverlimitCooldown)
    ) {
      this.dealOverlimit(entry, "light", 0.01 * this.marks.light, true);
    }

    const consumes = this.marksConsumedBy(hit);
    if (consumes) {
      if (observed) {
        observed.before = { ...this.marks };
        observed.wanted = consumes;
      }
      let breakMultiplierOnConsume = hit.breakMultiplierOnConsume ?? 0;
      const buildsPursuit = buildsBreakPursuit(hit);
      let consumed = false;
      for (const element of elements) {
        const count = consumedMarks(
          this.marks[element],
          consumes[element] ?? 0,
          hit.minimumMarks,
        );
        if (count === undefined) continue;
        if (observed) observed.consumed[element] = count;
        consumed = true;
        if (buildsPursuit) {
          this.breakPursuit = Math.min(
            breakPursuitLimit,
            this.breakPursuit + count,
          );
          breakDamage += this.breakDamage(
            actor,
            {
              breakMultiplier:
                (hit.breakMultiplierPerMark ?? 0) * count +
                breakMultiplierOnConsume,
            },
            bonuses,
          );
          breakMultiplierOnConsume = 0;
        }
        this.changeMarks(element, -count);
        if (hit.overlimitHitsPerMark) {
          for (let mark = 0; mark < count; mark++)
            this.dealOverlimit(entry, element, 0.4);
        } else {
          this.dealOverlimit(entry, element, 0.4 * count);
        }
        if (element === "fire") {
          const snapshot = this.bonuses(actor, { element, periodic: true });
          this.schedule(intervalTimes(1, 1, 6), (combat) => {
            if (combat.entry)
              combat.recordOverlimitDamage(
                combat.entry,
                element,
                0.1 * count,
                snapshot,
              );
          });
        }
        const effect = markConsumptionBuff(this, actor, element, count);
        if (element === "water" || element === "dark") {
          const resource = element === "water" ? "浸没" : "崩壊";
          this.setResource(resource, (this.resource(resource) + 1) % 5);
        }
        if (element === "wind") {
          this.gainCharge(actor, count * this.scenario.windCharge.consumed);
        }
        if (element === "light") {
          this.fixedDamage(actor, 0.3 * count, "真ダメージ");
          this.gainCharge(actor, 0.3799);
        }
        if (effect) this.buff(effect);
        actor.onConsumeMarks?.(this, actor);
        consumeAnimaMark(this, actor, element, entry.category);
        consumeMarkWithEquipment(this, actor);
        hit.onConsumeMarks?.(this, actor);
        const refund = refundedMarks(hit, element, consumes, count);
        if (refund) this.gainMarks(element, refund, true);
      }
      if (consumed) this.grantMarks(hit.grantsMarksOnConsume);
    }
    if (hit.charge) this.gainHitCharge(actor, hit.charge);
    this.grantMarks(hit.grantsMarks);
    hit.onHit?.(this, actor);
    if (hit.selfBuff) this.buff({ ...hit.selfBuff, target: actor.id });
    if (hit.partyBuff) this.buff({ ...hit.partyBuff, target: partyTarget });
    actor.onDamage?.(this, actor);
    this.criticalHit(actor, bonuses.criticalRate ?? 0);
    hitWithEquipment(this, actor, entry.category);
    const elapsed = this.battleTime;
    for (const buff of this.buffs.values()) {
      if (buff.target === actor.id && buff.expiresAt > elapsed)
        buff.onDamage?.(this, actor);
    }
    hitAnima(this, actor, hit.element, entry.category);
    return breakDamage;
  }

  private breakDamage(
    actor: Actor,
    { breakMultiplier = 0 }: Pick<Hit, "breakMultiplier">,
    bonuses: DamageBonuses,
  ): number {
    const { enemy } = this.scenario;
    const markBonus = this.characterMembers.has(actor)
      ? this.marks.earth * 0.006
      : 0;
    return (
      breakMultiplier *
      (actor.breakValue ?? 0) *
      (1 + (bonuses.breakEfficiency ?? 0) + markBonus) *
      (1 + (bonuses.breakTaken ?? 0)) *
      (enemy.stance?.breakToughness ?? 1) *
      levelReduction(actor, enemy)
    );
  }

  private damageStance(
    entry: TimelineEntry,
    damage: number,
  ): number | undefined {
    const { stance } = this.scenario.enemy;
    if (
      !stance ||
      damage <= 0 ||
      this.battleTime < (this.stanceRecoveryAt ?? 0)
    )
      return;

    this.stanceRemaining = this.stanceAtHit(stance);
    const jointPoint = stance.jointAttackPoints?.[this.nextJointAttackPoint];
    if (
      jointPoint !== undefined &&
      this.stanceRemaining > jointPoint * stance.max
    ) {
      this.pendingJoint = undefined;
      this.heldFinalJoint = undefined;
    }
    if (this.stanceRemaining === stance.max) {
      this.nextJointAttackPoint = 0;
    }
    this.lastStanceHitAt = this.time;
    this.removeStance(entry.actor, damage);
    this.resolveStance(entry, stance);
    return this.stanceRemaining;
  }

  private removeStance(
    actor: Actor,
    damage: number,
    totals = this.stanceDamageByActor,
  ): void {
    const removed = Math.min(this.stanceRemaining, damage);
    if (removed <= 0) return;
    this.stanceRemaining -= removed;
    totals.set(actor, (totals.get(actor) ?? 0) + removed);
  }

  private stanceAtHit(stance: Stance): number {
    if (this.battleTime < (this.stanceRecoveryAt ?? 0))
      return this.stanceRemaining;
    return this.stanceRemaining === 0
      ? stance.max
      : this.recoveredStance(stance);
  }

  private recoveredStance(stance: Stance, at = this.time): number {
    const elapsed = at - this.lastStanceHitAt;
    const recoveryTime = Math.max(0, elapsed - (stance.recoveryDelay ?? 0));
    return Math.min(
      stance.max,
      this.stanceRemaining +
        (recoveryTime / second) * (stance.recoveryPerSecond ?? 0),
    );
  }

  get mainHasFinalJointRotation(): boolean {
    return Boolean(this.finalJointRotation);
  }

  takeFinalJointRotation(): FinalJointRotation | null | undefined {
    const rotation = this.finalJointRotation;
    this.finalJointRotation = undefined;
    return rotation;
  }

  get mainFollowUpInputs() {
    return this.mainFollowUps;
  }

  get finalJointTiming() {
    if (!this.pendingJoint || !this.isFinalJoint) return undefined;
    return {
      reachedAt: this.pendingJoint.reachedAt,
      held: this.heldFinalJoint,
    };
  }

  private get isFinalJoint(): boolean {
    return (
      this.nextJointAttackPoint + 1 ===
      this.scenario.enemy.stance?.jointAttackPoints?.length
    );
  }

  jointCooldownEnd(actor: Actor): number {
    return this.cooldowns.effect.get(`${actor.id}/${jointAttackCategory}`) ?? 0;
  }

  private resolveStance(entry: TimelineEntry, stance: Stance): void {
    if (this.stanceRemaining === 0) {
      this.pendingJoint = undefined;
      this.heldFinalJoint = undefined;
      const start = this.battleTime;
      this.brokenUntil = start + stance.breakDuration;
      this.stanceRecoveryAt = this.brokenUntil + (stance.breakEndDuration ?? 0);
      this.breakWindows.push({
        start,
        end: this.brokenUntil,
      });
      const broken = this.log(entry.actor, entry.memberId, "ブレイク");
      const traced = this.traceAction(broken, "break", "automatic");
      if (traced) {
        traced.causedBy = this.actionTrace?.get(entry)?.id;
        traced.state.stance = 0;
      }
      breakAnima(this, entry.actor);
      for (const {
        character: { actor },
      } of this.members)
        actor.onBreak?.(this, actor);
      return;
    }
    const points = stance.jointAttackPoints ?? [];
    const point = points[this.nextJointAttackPoint];
    const remaining = this.recoveredStance(stance);
    if (point === undefined || remaining > point * stance.max) {
      this.pendingJoint = undefined;
      this.heldFinalJoint = undefined;
      return;
    }

    this.pendingJoint ??= { reachedAt: this.time };
  }

  availableJointAttack(): JointAttackInput | undefined {
    const stance = this.scenario.enemy.stance;
    if (!this.pendingJoint || !stance) return;
    const point = stance.jointAttackPoints?.[this.nextJointAttackPoint];
    if (
      point === undefined ||
      this.recoveredStance(stance) > point * stance.max
    )
      return;

    const member = this.active ?? this.main;
    if (member.disabledKibo || !member.kibo.jointAttack) return;
    return { member, readyAt: this.jointCooldownEnd(member.kibo.actor) };
  }

  holdJointAttack(handoff: FinalJointHandoff): void {
    this.heldFinalJoint = handoff;
  }

  clearJointHandoff(): void {
    this.heldFinalJoint = undefined;
  }

  canStartJointAttack({ member, readyAt }: JointAttackInput): boolean {
    return Boolean(
      this.pendingJoint &&
        this.scenario.enemy.stance &&
        member.kibo.jointAttack &&
        !member.disabledKibo &&
        this.active === member &&
        readyAt <= this.time,
    );
  }

  startJointAttack(
    input: JointAttackInput,
    protectedRotation?: FinalJointRotation,
  ): void {
    const { member } = input;
    const stance = this.scenario.enemy.stance;
    const { actor, jointAttack } = member.kibo;
    if (!stance || !jointAttack || !this.canStartJointAttack(input)) return;
    const final = this.isFinalJoint;
    const resumeMain = final && member === this.main;
    this.pendingJoint = undefined;
    this.heldFinalJoint = undefined;
    this.startCooldown("effect", {
      id: `${actor.id}/${jointAttackCategory}`,
      duration: 5,
    });
    this.stanceRemaining = this.recoveredStance(stance);
    this.lastStanceHitAt = this.time;
    const joint = this.performJointAttack(member, jointAttack);
    this.nextJointAttackPoint += 1;
    if (final)
      this.removeStance(
        actor,
        this.stanceRemaining,
        this.jointAttackStanceDamageByKibo,
      );
    this.resolveStance(joint, stance);
    const tracedHit = this.actionTrace?.get(joint)?.hits.at(-1);
    if (tracedHit) {
      this.finishTraceStance(tracedHit, this.stanceRemaining);
      tracedHit.marksAfter = { ...this.marks };
    }
    this.advanceUntil(this.time);
    if (resumeMain) this.finalJointRotation = protectedRotation ?? null;
  }

  private performJointAttack(
    member: Member,
    jointAttack: NonNullable<Member["kibo"]["jointAttack"]>,
  ): TimelineEntry {
    const character = member.character;
    if (character.jointAttack)
      this.jointHit(
        member,
        character.actor,
        jointAttackCategory,
        character.jointAttack,
      );
    return this.jointHit(
      member,
      member.kibo.actor,
      jointAttack.name,
      jointAttack.hit,
    );
  }

  private jointHit(
    member: Member,
    actor: Actor,
    name: string,
    hit: Pick<Hit, "element" | "multiplier" | "breakMultiplier">,
  ): TimelineEntry {
    const entryIndex = this.timeline.length;
    const entry = this.log(
      actor,
      member.character.actor.id,
      name,
      jointAttackCategory,
    );
    this.traceAction(entry, "joint", "input");
    const finish = this.beginTraceHit(entry, hit, "joint");
    const breakDamage = this.attribute(entryIndex, () => {
      const observed = this.observeHit(actor, hit, "joint");
      const damage = this.applyHit(entry, hit, observed);
      if (observed) {
        observed.canDamageStance = this.hasBreakBonus && damage > 0;
        observed.pursuitAfter = this.pursuitStacks;
        this.observer?.hit?.(this, observed);
      }
      return damage;
    });
    this.removeStance(
      member.kibo.actor,
      breakDamage,
      this.jointAttackStanceDamageByKibo,
    );
    finish?.(breakDamage, this.stanceRemaining);
    return entry;
  }

  private recordOverlimitDamage(
    entry: TimelineEntry,
    element: Element,
    multiplier: number,
    snapshot?: DamageBonuses,
  ): void {
    const { actor } = entry;
    const currentBonuses = this.bonuses(actor, { element });
    const bonuses = snapshot
      ? {
          ...snapshot,
          damageTaken: currentBonuses.damageTaken,
          elementDamageTaken: currentBonuses.elementDamageTaken,
          defenseReduction: currentBonuses.defenseReduction,
        }
      : currentBonuses;
    this.recordDamage(entry, `${elementNames[element]}属性EXダメージ`, {
      kind: "ex",
      actor,
      enemy: this.scenario.enemy,
      bonuses,
      element,
      multiplier,
    });
    if (!snapshot) this.criticalHit(actor, bonuses.exCriticalRate ?? 0);
    hitAnima(this, actor, element, undefined);
    actor.onOverlimitDamage?.(this, actor, element);
  }

  private criticalHit(actor: Actor, criticalRate: number): void {
    criticalHitWithEquipment(this, actor, criticalRate);
    criticalHitAnima(this, actor, criticalRate);
  }

  private dealOverlimit(
    entry: TimelineEntry,
    element: Element,
    multiplier: number,
    periodic = false,
  ): void {
    const { actor } = entry;
    const bonuses = periodic
      ? this.bonuses(actor, { element, periodic })
      : undefined;
    this.recordOverlimitDamage(entry, element, multiplier, bonuses);
    overlimitWithEquipment(this, actor);
    overlimitAnima(this, actor, element);
  }

  fixedDamage(actor: Actor, multiplier: number, category: string): void {
    if (!this.entry) return;
    this.recordDamage(this.entry, category, {
      kind: "true",
      actor,
      bonuses: this.bonuses(actor),
      multiplier,
    });
  }

  private recordDamage(
    entry: TimelineEntry,
    category: string,
    input: DamageInput,
    actionCategory?: Action["category"],
  ): void {
    const duringBreak = this.battleTime < (this.stanceRecoveryAt ?? 0);
    const breakMultiplier = duringBreak
      ? (this.scenario.enemy.stance?.damageMultiplier ?? 1)
      : 1;
    const pursuitStacks =
      duringBreak && input.kind !== "ex" ? this.breakPursuit : 0;
    const calculation = { ...input, breakMultiplier, pursuitStacks };
    const dealt = calculateDamage(calculation);
    entry.damage += dealt;
    if (dealt !== 0) {
      const event = {
        at: this.time,
        actor: input.actor,
        category,
        actionCategory,
        damage: dealt,
        duringBreak,
        calculation,
      };
      entry.damageEvents.push(event);
      this.damageEvents.push(event);
      const traced = this.actionTrace?.get(entry);
      if (traced) {
        const hit =
          this.currentHit?.entry === entry ? this.currentHit.hit : undefined;
        if (hit) hit.damage += dealt;
        traced.damageEvents.push({
          at: this.time,
          battleAt: this.battleTime,
          actorId: input.actor.id,
          hitId: hit?.id,
          category,
          damage: dealt,
          duringBreak,
        });
      }
    }
  }

  attackPower(actor: Actor, excludeBuff?: string): number {
    return attackPower(actor, this.bonuses(actor, { excludeBuff }));
  }

  defensePower(actor: Actor): number {
    return defensePower(this.defenseStats(actor));
  }

  private defenseStats(actor: Actor): { base: number; rate: number } {
    return {
      base: actor.defense ?? actor.baseDefense ?? 0,
      rate: this.bonuses(actor).defenseRate ?? 0,
    };
  }

  private changeMarks(element: Element, amount: number): void {
    const previous = this.marks[element];
    this.marks[element] += amount;
    if (element === "light" && previous === 0 && amount > 0)
      this.startCooldown("effect", lightOverlimitCooldown);
    if (this.entry && amount !== 0) {
      this.entry.marks[element] = (this.entry.marks[element] ?? 0) + amount;
      this.actionTrace?.get(this.entry)?.markChanges.push({
        at: this.time,
        battleAt: this.battleTime,
        element,
        before: previous,
        after: this.marks[element],
      });
    }
  }

  private triggerKiboSkills(member: Member, triggeredBy: number): void {
    if (member.disabledKibo) return;
    const { actor, skills } = member.kibo;
    for (const skill of skills) {
      if (this.ready(actor, skill))
        this.cast(
          member,
          actor,
          skill,
          false,
          "automatic",
          undefined,
          triggeredBy,
        );
    }
  }

  private bonuses(
    actor: Actor,
    {
      element,
      excludeBuff,
      category,
      periodic,
    }: {
      element?: DamageElement;
      excludeBuff?: string;
      category?: Action["category"];
      periodic?: boolean;
    } = {},
    chargeOnly = false,
  ): DamageBonuses {
    const bonuses: DamageBonuses = chargeOnly
      ? { chargeRecovery: actor.bonuses?.chargeRecovery ?? 0 }
      : { ...actor.bonuses };
    if (!chargeOnly) {
      const { fire, water, dark, ice, lightning, wood } = this.marks;
      bonuses.temporaryAttackRate =
        (bonuses.temporaryAttackRate ?? 0) + 0.005 * fire;
      bonuses.damageBonus = (bonuses.damageBonus ?? 0) + 0.004 * water;
      bonuses.elementDamageBonus =
        (bonuses.elementDamageBonus ?? 0) + 0.004 * dark;
      bonuses.defensePenetration =
        (bonuses.defensePenetration ?? 0) + 0.003 * ice;
      bonuses.criticalRate = (bonuses.criticalRate ?? 0) + 0.002 * lightning;
      bonuses.criticalDamageBonus =
        (bonuses.criticalDamageBonus ?? 0) + 0.004 * lightning;
      bonuses.exCriticalRate = (bonuses.exCriticalRate ?? 0) + 0.002 * wood;
      if (element)
        bonuses.elementDamageBonus += actor.elementBonuses?.[element] ?? 0;
    }
    const elapsed = this.battleTime;
    const duringBreak = elapsed < this.brokenUntil;
    for (const buff of this.buffs.values()) {
      const { bonuses: effects, stacks } = buff;
      if (
        chargeOnly &&
        effects?.chargeRecovery === undefined &&
        Number.isFinite(stacks)
      )
        continue;
      const forActor = buff.target === partyTarget || buff.target === actor.id;
      if (!forActor || buff.expiresAt <= elapsed || buff.id === excludeBuff)
        continue;
      if (buff.duringBreak && !duringBreak) continue;
      if (periodic && buff.directOnly) continue;
      if (buff.elements && (!element || !buff.elements.includes(element)))
        continue;
      if (buff.category && buff.category !== category) continue;
      if (chargeOnly) {
        bonuses.chargeRecovery =
          (bonuses.chargeRecovery ?? 0) +
          (effects?.chargeRecovery ?? 0) * stacks;
        continue;
      }
      if (effects)
        for (const key of Object.keys(effects) as (keyof NonNullable<
          Buff["bonuses"]
        >)[]) {
          if (
            key === "attackRate" ||
            key === "flatAttack" ||
            key === "exStrength"
          )
            continue;
          bonuses[key] = (bonuses[key] ?? 0) + (effects[key] ?? 0) * stacks;
        }
      bonuses.temporaryAttackRate =
        (bonuses.temporaryAttackRate ?? 0) +
        (effects?.attackRate ?? 0) * stacks;
      bonuses.temporaryFlatAttack =
        (bonuses.temporaryFlatAttack ?? 0) +
        (effects?.flatAttack ?? 0) * stacks;
      bonuses.temporaryExStrength =
        (bonuses.temporaryExStrength ?? 0) +
        (effects?.exStrength ?? 0) * stacks;
    }
    return bonuses;
  }
}
