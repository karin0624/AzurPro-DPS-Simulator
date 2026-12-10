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
import { enterLookaheadMember, startLookaheadAction } from "./lookahead.ts";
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
  type Bonuses,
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

type MarkHit = Pick<
  Hit,
  "consumes" | "minimumMarks" | "refundsMarks" | "grantsMarksOnConsume"
>;

export type MarkEvent = {
  at: number;
  phase?: MarkRequest["phase"];
  grantsMarks?: MarkGrant;
  hit?: MarkHit;
};

export type MarkStockRequest = Pick<MarkRequest, "at" | "pendingOrder"> & {
  before?: MarkEvent;
};

type ScheduledEvent = {
  at: number;
  order: number;
  run: (combat: Combat) => void;
  cast?: number;
  hit?: boolean;
  repeatsMark?: boolean;
  grantsMarks?: MarkGrant;
  markHit?: MarkHit;
  selfBuff?: Hit["selfBuff"];
};
type Stance = NonNullable<Scenario["enemy"]["stance"]>;
type FinalJointHandoff = {
  pressAt: number;
  immediateAt: number;
  action: Action;
};
type FinalJointRotation = {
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
type CombatObserver = {
  buff?: (combat: Combat, buff: AppliedBuff) => void;
  cast?: (combat: Combat, cast: ObservedCast) => void;
  hit?: (combat: Combat, hit: ObservedHit) => void;
  request?: (combat: Combat, requests: readonly MarkRequest[]) => void;
};
export type CombatStop = (combat: Readonly<Combat>) => boolean;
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

export function kiboSpecialInput(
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

export function grantedMarks(current: number, amount: number): number {
  return Math.min(amount, markLimit - current);
}

export function consumedMarks(
  current: number,
  wanted: number,
  minimum = 1,
): number | undefined {
  const count = Math.min(current, wanted);
  return count < minimum ? undefined : count;
}

export function wantedMarks(
  hit: Pick<Hit, "consumes">,
  stock: Readonly<Marks>,
): Marks | undefined {
  return typeof hit.consumes === "function"
    ? hit.consumes(stock)
    : hit.consumes;
}

function refundedMarks(
  hit: MarkHit,
  element: Element,
  wanted: Marks,
  count: number,
): number | undefined {
  return count === wanted[element] ? hit.refundsMarks?.[element] : undefined;
}

const hitStateBonuses = [
  "criticalRate",
  "breakEfficiency",
  "breakTaken",
] as const;
const chargeBonuses = ["chargeRecovery"] as const;
const overlimitStateBonuses = ["exCriticalRate"] as const;
type BonusKey =
  | (typeof hitStateBonuses)[number]
  | (typeof chargeBonuses)[number]
  | (typeof overlimitStateBonuses)[number];

function addBattleBonuses(
  bonuses: DamageBonuses,
  effect: Bonuses,
  stacks: number,
  keys?: readonly BonusKey[],
) {
  if (keys) {
    for (const key of keys)
      bonuses[key] = (bonuses[key] ?? 0) + (effect[key] ?? 0) * stacks;
    return;
  }
  const { attackRate, flatAttack, exStrength, ...effects } = effect;
  addBonuses(
    bonuses,
    {
      ...effects,
      temporaryAttackRate: attackRate,
      temporaryFlatAttack: flatAttack,
      temporaryExStrength: exStrength,
    },
    stacks,
  );
}

const maxBreakWait = 4 * second;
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

export function usesSkillInput(action?: Pick<Action, "category">): boolean {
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
  private lookahead = false;
  private evaluatingBreak = false;
  private currentEventOrder?: number;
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
  private damageOverTimeUntil = -1;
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
      this.scheduleEvery(1, (combat) => {
        for (const member of combat.members) {
          const { actor } = member.character;
          const recovery =
            combat.active === member
              ? actor.chargePerSecond?.active
              : actor.chargePerSecond?.reserve;
          if (recovery) combat.gainCharge(actor, recovery);
        }
      });
    }
    if (this.trace) this.trace.initial = this.traceDecisionState();
  }

  fork(options?: { observe?: CombatObserver }): Combat {
    const lookahead = options !== undefined || this.lookahead;
    const trace =
      !lookahead && this.trace ? structuredClone(this.trace) : undefined;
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
    const timeline = lookahead
      ? this.timeline.slice()
      : this.timeline.map(copyEntry);
    if (lookahead) {
      const pending = new Set(this.events.map(({ cast }) => cast));
      pending.add(this.entryIndex);
      for (const cast of pending)
        if (cast !== undefined) timeline[cast] = copyEntry(timeline[cast]);
    }
    return Object.assign(Object.create(Combat.prototype) as Combat, this, {
      timeline,
      trace,
      actionTrace,
      lookahead,
      observer: options?.observe,
      stopWhen: undefined,
      currentHit: undefined,
      currentEventOrder: undefined,
      triggers: new Map(this.triggers),
      castFlags: new Set(this.castFlags),
      battleClock: this.battleClock.fork(),
      usedOverrides: this.usedOverrides && new Set(this.usedOverrides),
      initialCooldownCharges:
        this.initialCooldownCharges && new Map(this.initialCooldownCharges),
      unreferencedCooldowns:
        this.unreferencedCooldowns && new Map(this.unreferencedCooldowns),
      events: [...this.events],
      damageEvents: lookahead ? [] : [...this.damageEvents],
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
    });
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

  collectMarkRequests<T>(plan: () => T) {
    const observer = this.observer;
    const requests: MarkRequest[] = [];
    this.observer = {
      ...observer,
      request: (_state, requested) => requests.push(...requested),
    };
    try {
      return { plan: plan(), requests };
    } finally {
      this.observer = observer;
    }
  }

  get stopped(): boolean {
    return this.stopWhen?.(this) ?? false;
  }

  runUntil(stopWhen: CombatStop | undefined, run: () => void): void {
    const previous = this.stopWhen;
    this.stopWhen = stopWhen;
    try {
      if (!this.stopped) run();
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
        damageEventCount: this.damageEvents.length,
        lastDamage: this.damageEvents.at(-1)?.damage,
        cooldowns: [...this.cooldowns.action],
        effectCooldowns: [...this.cooldowns.effect],
        fullRechargeAt: [...this.fullRechargeAt],
        initialCooldownCharges: [...(this.initialCooldownCharges ?? [])],
        resonanceCooldowns: [...this.resonanceCooldowns],
        buffs: [...this.buffs],
        fieldBuffs: [...this.fieldBuffs],
        damageOverTimeUntil: this.damageOverTimeUntil,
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

  withInput<T>(decision: number, run: () => T): T {
    const previous = this.currentDecision;
    this.currentDecision = decision;
    try {
      return run();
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

  battleTimeForAction(actor: Actor, action: Action, inputAt: number) {
    if (action.category !== "星極スキル")
      return (at: number) => this.battleTimeAt(at);
    const clock = this.battleClock.fork();
    clock.applyAction(inputAt, this.clockAction(actor, action));
    return (at: number) => clock.elapsedAt(at);
  }

  buff(effect: Buff, count = 1, source = this.buffSource()): number {
    const key = `${effect.target}:${effect.id}`;
    const stacks = this.buffStacks(effect.id, effect.target);
    if (count === 0) return stacks;
    const activeStacks = Math.min(stacks + count, effect.maxStacks ?? 1);
    const applied = {
      ...effect,
      ...source,
      stacks: activeStacks,
      expiresAt: this.battleTime + effect.duration * second,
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
    return buff && buff.expiresAt > this.battleTime ? buff.stacks : 0;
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

  hasBuffAfterPendingHits(id: string, target: string, at: number): boolean {
    const through = Math.min(
      Math.max(Math.round(at), this.time),
      this.actionDeadline,
    );
    const pending = this.events.findLast(
      (event) =>
        event.at <= through &&
        event.selfBuff?.id === id &&
        event.cast !== undefined &&
        this.timeline[event.cast]?.actor.id === target,
    );
    if (!pending?.selfBuff) return this.hasBuff(id, target, through);
    return (
      this.battleTimeAt(pending.at) + pending.selfBuff.duration * second >
      this.battleTimeAt(through)
    );
  }

  buffOnField(effect: Omit<Buff, "target">, linger = 0, count = 1): number {
    const previous = this.fieldBuffs.get(effect.id);
    const elapsed = this.battleTime;
    const current =
      previous && previous.expiresAt > elapsed ? previous.stacks : 0;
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

  marksConsumedBy(
    hit: Pick<Hit, "consumes">,
    stock: Readonly<Marks> = this.marks,
  ): Marks | undefined {
    return wantedMarks(hit, stock);
  }

  marksGrantedBy(actor: Actor, action: Action): Marks | undefined {
    const { grantsMarks } = action;
    return typeof grantsMarks === "function"
      ? grantsMarks(this, actor)
      : grantsMarks;
  }

  characterStageFor(actor: Actor): number {
    return this.characterMembers.get(actor)?.characterStage ?? 0;
  }

  applyDamageOverTime(duration: number): void {
    this.damageOverTimeUntil = Math.max(
      this.damageOverTimeUntil,
      this.time + duration * second,
    );
  }

  gainMarks(element: Element, amount: number): number {
    const granted = grantedMarks(this.marks[element], amount);
    this.changeMarks(element, granted);
    if (granted > 0) {
      this.lastObtainedMark = element;
      for (const { kibo, disabledKibo } of this.members) {
        if (!disabledKibo) kibo.onMarkGained?.(this, kibo.actor, element);
      }
    }
    if (granted && this.entry) trackAnimaMarks(this, this.entry.actor, element);
    if (granted && this.active)
      gainAnimaCharge(this, this.active.character.actor);
    return granted;
  }

  private grantMarks(grant: MarkGrant | undefined): void {
    const marks = resolveMarkGrant(
      grant,
      this.marks,
      this.lastObtainedMark,
      this.time,
    );
    if (!marks) return;
    for (const element of elements) {
      const amount = marks[element];
      if (amount) this.gainMarks(element, amount);
    }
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
        (this.bonuses(actor, undefined, chargeBonuses).chargeRecovery ?? 0) +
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

  plannedActionInputs() {
    const cooldowns = new Map<string, ReturnType<typeof usedCooldown>>();
    const spentCharge = new Map<string, number>();
    return (actor: Actor, action: Action, at: number): boolean => {
      const effects = actionCooldowns(actor, action);
      const spent = spentCharge.get(actor.id) ?? 0;
      const cost = action.chargeCost ?? 0;
      if (
        effects.some(
          (effect) =>
            (cooldowns.get(effect.id)?.ready ??
              this.cooldownAvailableAt("action", effect)) > at,
        ) ||
        (this.charges.get(actor.id) ?? 0) < spent + cost
      )
        return false;
      if (cost) spentCharge.set(actor.id, spent + cost);
      for (const effect of effects) {
        const full =
          cooldowns.get(effect.id)?.full ?? this.startedCooldownFullAt(effect);
        cooldowns.set(effect.id, usedCooldown(effect, at, full));
      }
      return true;
    };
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

  readyDuringBreak(
    actor: Actor,
    action: Action,
    preceding: readonly Action[] = [],
  ): boolean {
    if (!this.breakTimeRemaining || !this.ready(actor, action)) return false;
    return this.finishesAction(actor, action, preceding, this.brokenUntil);
  }

  canUseMainSpecial(): boolean {
    const {
      character: { actor, ultimate },
    } = this.main;
    if (!this.canStartKiboSpecial(this.main)) return false;
    if (
      !ultimate ||
      !this.hasBreakBonus ||
      this.stanceRecoveryAt === undefined ||
      this.battleTime >= this.stanceRecoveryAt ||
      !this.ready(actor, ultimate) ||
      !this.finishesAction(actor, ultimate, [], this.stanceRecoveryAt)
    )
      return true;

    const branch = this.fork({});
    branch.useMainSpecial();
    return branch.finishesAction(actor, ultimate, [], this.stanceRecoveryAt);
  }

  private useMainSpecial(): void {
    const { character, kibo } = this.main;
    const next =
      kibo.resonanceInputAfterSpecial?.[character.actor.id] !== undefined
        ? character.rotation(this, this.main)[0]
        : undefined;
    this.startKiboSpecial(this.main, next);
  }

  canFinishAction(
    actor: Actor,
    action: Action,
    preceding: readonly Action[] = [],
    end = Infinity,
  ): boolean {
    return this.finishesAction(
      actor,
      action,
      preceding,
      this.battleTimeAt(end),
    );
  }

  private finishesAction(
    actor: Actor,
    action: Action,
    preceding: readonly Action[],
    battleEnd: number,
    startAt = this.time,
  ): boolean {
    const impact = this.scheduledImpacts(actor, action, preceding, startAt);
    return (
      impact !== undefined &&
      impact.last <= impact.deadline &&
      impact.lastBattleAt < battleEnd
    );
  }

  private scheduledImpacts(
    actor: Actor,
    action: Action,
    preceding: readonly Action[] = [],
    startAt = this.time,
  ) {
    const member = this.characterMembers.get(actor);
    if (!member) return;
    let firstCast = Infinity;
    let firstResolvedHit: number | undefined;
    const branch = this.fork({
      observe: {
        hit(_state, event) {
          if (
            event.cast >= firstCast &&
            event.actor === actor &&
            event.action === action
          )
            firstResolvedHit ??= event.at;
        },
      },
    });
    branch.advanceUntil(startAt);
    for (const before of preceding)
      if (startLookaheadAction(branch, member, before) === undefined) return;
    firstCast = branch.timeline.length;
    const cast = startLookaheadAction(branch, member, action);
    if (cast === undefined) return;
    const first =
      firstResolvedHit ??
      branch.events.find((event) => event.cast === cast && event.hit)?.at;
    const last = branch.lastPendingHitAt(cast) ?? firstResolvedHit;
    if (first === undefined || last === undefined) return;
    return {
      first,
      last,
      lastBattleAt: branch.battleTimeAt(last),
      deadline: branch.actionDeadline,
    };
  }

  shouldHoldForBreak(
    actor: Actor,
    action: Action,
    maxWait = maxBreakWait,
  ): boolean {
    if (
      !this.hasBreakBonus ||
      this.breakTimeRemaining ||
      this.stanceRemaining === 0 ||
      this.evaluatingBreak ||
      maxWait <= 0
    )
      return false;
    const until = Math.min(this.time + maxWait, this.actionDeadline);
    if (
      (this.events[0]?.at ?? Infinity) > until &&
      !this.availableJointAttack()
    )
      return false;

    const branch = this.fork({});
    branch.evaluatingBreak = true;
    const readyJoint = (state: Readonly<Combat>) => {
      const joint = state.availableJointAttack();
      return (
        joint?.member === state.active &&
        joint !== undefined &&
        joint.readyAt <= state.time &&
        state.specialResumeAt <= state.time
      );
    };
    while (!branch.isEnemyBroken && branch.time <= until) {
      const joint = branch.availableJointAttack();
      if (joint && readyJoint(branch)) {
        branch.startJointAttack(joint);
        continue;
      }
      if (branch.time === until) break;
      const next = Math.min(
        until,
        joint && joint.readyAt > branch.time ? joint.readyAt : Infinity,
        branch.specialResumeAt > branch.time
          ? branch.specialResumeAt
          : Infinity,
      );
      branch.advanceUntil(
        next,
        (state) => state.isEnemyBroken || readyJoint(state),
      );
    }
    if (!branch.isEnemyBroken) return false;
    const immediate = this.scheduledImpacts(actor, action);
    return (
      immediate !== undefined &&
      immediate.first < branch.time &&
      branch.finishesAction(actor, action, [], branch.brokenUntil)
    );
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
    plannedAction: PlannedAction,
    nextInput?: PlannedAction,
  ): void {
    if (
      this.time >= this.actionDeadline ||
      (member.disabledKibo && actor === member.kibo.actor)
    )
      return;
    const planned =
      typeof plannedAction === "function" ? plannedAction(this) : plannedAction;
    const isCharacter = actor === member.character.actor;
    for (const action of Array.isArray(planned) ? planned : [planned]) {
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
      damageEvents: this.damageEvents.map(elapsedDamage),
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

  pendingMarkRepeats(through: number): number[] {
    return this.events
      .filter(
        ({ at, repeatsMark }) => repeatsMark && at > this.time && at <= through,
      )
      .map(({ at }) => at);
  }

  pendingMarkHit(order: number): MarkHit | undefined {
    return this.events.find((event) => event.order === order)?.markHit;
  }

  pendingMarkGrants(cast: number) {
    return this.events.flatMap(({ at, order, cast: source, grantsMarks }) =>
      source === cast && grantsMarks
        ? [{ at, pendingOrder: order, grantsMarks }]
        : [],
    );
  }

  actionMarkEvents(
    actor: Actor,
    action: Action,
    startAt: number,
    hits = actionHits(this, actor, action, startAt),
  ): MarkEvent[] {
    const events: MarkEvent[] = [];
    const grants = this.marksGrantedBy(actor, action);
    if (grants || action.heldMarkAlternatives)
      events.push({ at: startAt, phase: "start", grantsMarks: grants });
    for (const [phase, hit] of hits.entries()) {
      if (!hit.consumes && !hit.grantsMarks) continue;
      events.push({
        at: startAt + Math.round(hit.at * second),
        phase,
        grantsMarks: hit.grantsMarks,
        hit,
      });
    }
    const afterEnd = actionHitsAfterEnd(this, actor, action);
    if (action.grantsMarksOnEnd || afterEnd.length) {
      const endAt =
        startAt + Math.round(this.motionDuration(actor, action, hits) * second);
      if (action.grantsMarksOnEnd)
        events.push({ at: endAt, grantsMarks: action.grantsMarksOnEnd });
      for (const [index, hit] of afterEnd.entries()) {
        if (!hit.consumes && !hit.grantsMarks) continue;
        events.push({
          at: endAt + Math.round(hit.at * second),
          phase: `afterEnd/${index}`,
          grantsMarks: hit.grantsMarks,
          hit,
        });
      }
    }
    return events;
  }

  markStocksAt(
    requests: readonly MarkStockRequest[],
    additions: readonly MarkEvent[] = [],
    omitReservedGrants = false,
    observeRepeat?: (order: number, at: number, element?: Element) => void,
  ): readonly Readonly<Required<Marks>>[] {
    const stock = { ...this.marks };
    let lastMark = this.lastObtainedMark;
    let omitGrants = false;
    const gain = (element: Element, amount: number): boolean => {
      if (omitGrants) return false;
      const granted = grantedMarks(stock[element], amount);
      stock[element] += granted;
      if (granted > 0) lastMark = element;
      return granted > 0;
    };
    const grant = (value: MarkGrant | undefined, at: number) => {
      if (!value || omitGrants) return;
      const amounts = resolveMarkGrant(value, stock, lastMark, at);
      if (!amounts) return;
      let obtained: Element | undefined;
      for (const element of elements) {
        const amount = amounts[element];
        if (amount && gain(element, amount)) obtained = element;
      }
      return obtained;
    };
    const apply = (
      at: number,
      grants: MarkGrant | undefined,
      hit?: MarkHit,
    ) => {
      const wanted = hit && wantedMarks(hit, stock);
      if (hit && wanted) {
        let consumed = false;
        for (const element of elements) {
          const count = consumedMarks(
            stock[element],
            wanted[element] ?? 0,
            hit.minimumMarks,
          );
          if (count === undefined) continue;
          stock[element] -= count;
          const refund = refundedMarks(hit, element, wanted, count);
          if (refund) gain(element, refund);
          consumed = true;
        }
        if (consumed) grant(hit.grantsMarksOnConsume, at);
      }
      return grant(grants, at);
    };
    const atPendingOrder = new Map<
      number,
      Readonly<Required<Marks>> | undefined
    >();
    const atCandidate = new Map<
      MarkEvent,
      Readonly<Required<Marks>> | undefined
    >();
    for (const { before, pendingOrder } of requests) {
      if (before) atCandidate.set(before, undefined);
      if (pendingOrder !== undefined)
        atPendingOrder.set(pendingOrder, undefined);
    }
    const added = additions.toSorted((left, right) => left.at - right.at);
    const result: Readonly<Required<Marks>>[] = [];
    let pendingIndex = 0;
    let addedIndex = 0;
    const orderedRequests = requests
      .map((request, index) => ({ request, index }))
      .sort((left, right) => left.request.at - right.request.at);
    for (const { request, index } of orderedRequests) {
      const through = Math.max(Math.round(request.at), this.time);
      for (;;) {
        const pending = this.events[pendingIndex];
        const candidate = added[addedIndex];
        if (
          pending &&
          pending.at <= through &&
          (!candidate || pending.at <= candidate.at)
        ) {
          pendingIndex++;
          if (
            (pending.hit || pending.grantsMarks || pending.markHit) &&
            atPendingOrder.has(pending.order) &&
            atPendingOrder.get(pending.order) === undefined
          ) {
            atPendingOrder.set(pending.order, { ...stock });
          }
          if (pending.grantsMarks || pending.markHit) {
            omitGrants = omitReservedGrants;
            const obtained = apply(
              pending.at,
              pending.grantsMarks,
              pending.markHit,
            );
            if (pending.repeatsMark)
              observeRepeat?.(pending.order, pending.at, obtained);
          }
        } else if (candidate && candidate.at <= through) {
          addedIndex++;
          if (atCandidate.has(candidate))
            atCandidate.set(candidate, { ...stock });
          omitGrants = false;
          apply(candidate.at, candidate.grantsMarks, candidate.hit);
        } else {
          break;
        }
      }
      result[index] = (request.before && atCandidate.get(request.before)) ??
        (request.pendingOrder !== undefined
          ? atPendingOrder.get(request.pendingOrder)
          : undefined) ?? { ...stock };
    }
    return result;
  }

  lastPendingHitAt(cast: number): number | undefined {
    return this.events.findLast((event) => event.cast === cast && event.hit)
      ?.at;
  }

  lastPendingEffectAt(fromCast: number): number | undefined {
    return this.events.findLast(
      ({ cast, at }) =>
        cast !== undefined && cast >= fromCast && at < this.actionDeadline,
    )?.at;
  }

  lastHitAtThrough(through: number): number | undefined {
    return this.events.findLast((event) => event.hit && event.at <= through)
      ?.at;
  }

  schedule(
    times: number | readonly number[],
    effect: (combat: Combat) => void,
    metadata?: Pick<
      ScheduledEvent,
      "grantsMarks" | "hit" | "markHit" | "selfBuff"
    >,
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
        repeatsMark: metadata?.grantsMarks === "repeatLast",
      });
    }
  }

  scheduleEvery(interval: number, effect: (combat: Combat) => void): void {
    const order = this.nextEventOrder++;
    const step = Math.round(interval * second);
    const entryIndex = this.entryIndex;
    const run = (combat: Combat) => {
      if (entryIndex === undefined) effect(combat);
      else combat.attribute(entryIndex, () => effect(combat));
      combat.queueEvent({
        at: combat.time + step,
        order,
        run,
        cast: entryIndex,
      });
    };
    this.queueEvent({ at: this.time + step, order, run, cast: entryIndex });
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
            grantsMarks: hit.grantsMarks,
            markHit: hit.consumes ? hit : undefined,
            selfBuff: hit.selfBuff,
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
          { grantsMarks: grantsMarksOnEnd },
        );
      }
      for (const [index, hit] of hitsAfterEnd.entries()) {
        const at = (durationMs + Math.round(hit.at * second)) / second;
        this.schedule(
          at,
          (combat) => combat.hit(hit, "afterEnd", index, action),
          {
            hit: true,
            grantsMarks: hit.grantsMarks,
            markHit: hit.consumes ? hit : undefined,
            selfBuff: hit.selfBuff,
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
    if (!this.observer?.hit || this.entryIndex === undefined) return;
    const buffs: ObservedBuff[] = [];
    const elapsed = this.battleTime;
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
    const bonuses = this.bonuses(
      actor,
      { element: hit.element, category: entry.category },
      this.lookahead ? hitStateBonuses : undefined,
    );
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
          this.applyDamageOverTime(6);
          const snapshot = this.lookahead
            ? {}
            : this.bonuses(actor, { element, periodic: true });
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
        if (refund) this.gainMarks(element, refund);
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

  private nextMainAttack() {
    const main = this.main;
    const { actor, rotation } = main.character;
    const inputs = this.mainFollowUps?.inputs ?? rotation(this, main);
    for (const [index, input] of inputs.entries()) {
      const resolved = typeof input === "function" ? input(this) : input;
      const actions: readonly Action[] = Array.isArray(resolved)
        ? resolved
        : [resolved];
      const next = actions.findIndex((action) => this.ready(actor, action));
      if (next >= 0)
        return {
          action: actions[next],
          rotation: [...actions.slice(next), ...inputs.slice(index + 1)],
        };
    }
  }

  private finalJointPlan(reachedAt: number, immediateAt: number) {
    const main = this.main;
    if (!this.hasBreakBonus || main.disabledKibo || !main.kibo.jointAttack)
      return;
    const expires = reachedAt + second;
    if (this.time > expires) return;
    const delayed = this.fork({});
    delayed.evaluatingBreak = true;
    if (!enterLookaheadMember(delayed, main) || delayed.time > expires) return;
    const selected = delayed.nextMainAttack();
    if (
      !selected ||
      (this.heldFinalJoint && selected.action !== this.heldFinalJoint.action)
    )
      return;

    const { actor } = main.character;
    const { action } = selected;
    const nextPress = () =>
      Math.max(
        delayed.time,
        delayed.inputReadyAt(),
        delayed.specialResumeAt,
        delayed.jointCooldownEnd(main.kibo.actor),
      );
    if (
      nextPress() > delayed.time &&
      !delayed.mainFollowUps &&
      !delayed.specialResumeAt &&
      delayed.canUseMainSpecial()
    )
      delayed.useMainSpecial();
    const pressAt = nextPress();
    if (pressAt > expires || pressAt >= delayed.actionDeadline) return;
    delayed.advanceUntil(pressAt);
    const handedOff = delayed.availableJointAttack();
    if (!handedOff || handedOff.member !== main) return;
    delayed.startJointAttack(handedOff);
    if (
      !delayed.isEnemyBroken ||
      !delayed.finishesAction(actor, action, [], delayed.stanceRecoveryAt ?? 0)
    )
      return;

    if (immediateAt >= this.time && pressAt >= immediateAt) {
      const immediate = this.fork({});
      immediate.evaluatingBreak = true;
      immediate.advanceUntil(immediateAt);
      const ordinary = immediate.availableJointAttack();
      if (
        ordinary &&
        ordinary.readyAt <= immediate.time &&
        ordinary.member === immediate.active
      )
        immediate.startJointAttack(ordinary);
      if (!enterLookaheadMember(immediate, main)) return;
      if (immediate.canUseMainSpecial()) immediate.useMainSpecial();
      if (
        immediate.isEnemyBroken &&
        immediate.finishesAction(
          actor,
          action,
          [],
          immediate.stanceRecoveryAt ?? 0,
        )
      )
        return;
    }
    return { action, pressAt, immediateAt } satisfies FinalJointHandoff;
  }

  private jointCooldownEnd(actor: Actor): number {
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

  nextJointAttack(): JointAttackInput | undefined {
    const current = this.availableJointAttack();
    const stance = this.scenario.enemy.stance;
    const pending = this.pendingJoint;
    if (!current || !stance || !pending) return;
    const { member, readyAt } = current;
    const points = stance.jointAttackPoints ?? [];
    if (this.nextJointAttackPoint === points.length - 1) {
      const immediateAt =
        this.heldFinalJoint?.immediateAt ?? Math.max(this.time, readyAt);
      const plan = this.finalJointPlan(pending.reachedAt, immediateAt);
      if (plan && (plan.pressAt > this.time || member !== this.main)) {
        return {
          member: this.main,
          readyAt: plan.pressAt,
          handoff: plan,
        };
      }
    }
    return current;
  }

  holdJointAttack(handoff: FinalJointHandoff): void {
    this.heldFinalJoint = handoff;
  }

  clearJointHandoff(): void {
    this.heldFinalJoint = undefined;
  }

  startJointAttack({ member, readyAt }: JointAttackInput): void {
    const stance = this.scenario.enemy.stance;
    const { actor, jointAttack } = member.kibo;
    if (
      !this.pendingJoint ||
      !stance ||
      !jointAttack ||
      member.disabledKibo ||
      this.active !== member ||
      readyAt > this.time
    )
      return;
    const final =
      this.nextJointAttackPoint + 1 === stance.jointAttackPoints?.length;
    const resumeMain = final && member === this.main;
    const protectedRotation = resumeMain
      ? this.protectedMainFollowUps()
      : undefined;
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

  private protectedMainFollowUps(): FinalJointRotation | undefined {
    const { protectsFollowUp } = this.main.character;
    if (!protectsFollowUp || !this.mainFollowUps) return;
    const next = this.nextMainAttack();
    if (next && protectsFollowUp(this.mainFollowUps.previous, next.action))
      return {
        inputs: next.rotation,
        protectedAfter: this.mainFollowUps.previous,
      };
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
    const currentBonuses =
      this.lookahead && snapshot
        ? snapshot
        : this.bonuses(
            actor,
            { element },
            this.lookahead ? overlimitStateBonuses : undefined,
          );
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
    if (this.lookahead || !this.entry) return;
    this.recordDamage(this.entry, category, {
      kind: "true",
      actor,
      bonuses: this.bonuses(actor),
      multiplier,
    });
  }

  additionalDamage(
    actor: Actor,
    element: DamageElement,
    multiplier: number,
    category: string,
  ): void {
    if (this.lookahead || !this.entry) return;
    this.recordDamage(this.entry, category, {
      kind: "normal",
      actor,
      enemy: this.scenario.enemy,
      bonuses: this.bonuses(actor, { element }),
      element,
      multiplier,
    });
  }

  private recordDamage(
    entry: TimelineEntry,
    category: string,
    input: DamageInput,
    actionCategory?: Action["category"],
  ): void {
    if (this.lookahead) return;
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
    keys?: readonly BonusKey[],
  ): DamageBonuses {
    const bonuses: DamageBonuses = keys ? {} : { ...actor.bonuses };
    if (keys) {
      for (const key of keys) bonuses[key] = actor.bonuses?.[key] ?? 0;
      if (bonuses.criticalRate !== undefined)
        bonuses.criticalRate += 0.002 * this.marks.lightning;
      if (bonuses.exCriticalRate !== undefined)
        bonuses.exCriticalRate += 0.002 * this.marks.wood;
    } else {
      addBonuses(bonuses, {
        temporaryAttackRate: 0.005 * this.marks.fire,
        damageBonus: 0.004 * this.marks.water,
        elementDamageBonus: 0.004 * this.marks.dark,
        defensePenetration: 0.003 * this.marks.ice,
        criticalRate: 0.002 * this.marks.lightning,
        criticalDamageBonus: 0.004 * this.marks.lightning,
        exCriticalRate: 0.002 * this.marks.wood,
      });
    }
    if (element && !keys) {
      bonuses.elementDamageBonus =
        (bonuses.elementDamageBonus ?? 0) +
        (actor.elementBonuses?.[element] ?? 0);
    }
    const intrinsic = actor.combatBonuses?.(this, actor);
    if (intrinsic) addBattleBonuses(bonuses, intrinsic, 1, keys);
    const elapsed = this.battleTime;
    for (const buff of this.buffs.values()) {
      const forActor = buff.target === partyTarget || buff.target === actor.id;
      if (!forActor || buff.expiresAt <= elapsed || buff.id === excludeBuff)
        continue;
      if (buff.duringBreak && !this.isEnemyBroken) continue;
      if (buff.duringDamageOverTime && this.time > this.damageOverTimeUntil)
        continue;
      if (periodic && buff.directOnly) continue;
      if (buff.elements && (!element || !buff.elements.includes(element)))
        continue;
      if (buff.category && buff.category !== category) continue;
      addBattleBonuses(bonuses, buff.bonuses ?? {}, buff.stacks, keys);
    }
    return bonuses;
  }
}
