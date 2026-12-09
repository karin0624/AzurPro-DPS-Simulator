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
import { addBonuses } from "./stats.ts";
import {
  type ActionEffect,
  actionSupportEffects,
  markConsumptionBuff,
  supportTargets,
} from "./support-effects.ts";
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

export type MarkEffect = Pick<
  Hit,
  | "grantsMarks"
  | "consumes"
  | "grantsMarksOnConsume"
  | "refundsMarks"
  | "minimumMarks"
  | "breakMultiplierPerMark"
  | "breakMultiplierOnConsume"
> & { actor?: Actor; action?: Action };

type ScheduledEvent = {
  at: number;
  order: number;
  run: (combat: Combat) => void;
  marks?: MarkEffect;
  hit?: {
    member: Member;
    actor: Actor;
    action: Action;
    hit: Hit;
    conditionalEffects?: readonly ActionEffect[];
    triggersKibo?: boolean;
  };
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
type ActiveBuff = Buff & { expiresAt: number; stacks: number };
type PendingBuff = {
  at: number;
  buff: PartyBuff;
  target: string;
  stacks: number;
};
type FieldBuff = {
  effect: Omit<Buff, "target">;
  expiresAt: number;
  linger: number;
  stacks: number;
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

export function resolveMarkGrant(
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

const stanceLookback = 3 * second;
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

function actionHitWindow(combat: Combat, actor: Actor, action: Action) {
  const hits = actionHits(combat, actor, action);
  const first = Math.round(firstHitTime(hits) * second);
  const last = Math.round(lastHitTime(hits) * second);
  const afterEnd = actionHitsAfterEnd(combat, actor, action);
  if (!afterEnd.length) return { first, last };
  const end = Math.round(combat.motionDuration(actor, action, hits) * second);
  return {
    first: Math.min(first, end + Math.round(firstHitTime(afterEnd) * second)),
    last: Math.max(last, end + Math.round(lastHitTime(afterEnd) * second)),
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
  private readonly recentStanceHits: { at: number; damage: number }[] = [];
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
  private pendingBuffs: PendingBuff[] = [];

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

  fork(): Combat {
    const trace = this.trace && structuredClone(this.trace);
    const actionTrace = trace && new Map<TimelineEntry, TraceAction>();
    const timeline = this.timeline.map((entry) => {
      const copy = {
        ...entry,
        damageEvents: [...entry.damageEvents],
        marks: { ...entry.marks },
      };
      const action = this.actionTrace?.get(entry);
      if (trace && action) actionTrace?.set(copy, trace.actions[action.id - 1]);
      return copy;
    });
    return Object.assign(Object.create(Combat.prototype) as Combat, this, {
      timeline,
      trace,
      actionTrace,
      battleClock: this.battleClock.projectPauses(),
      usedOverrides: this.usedOverrides && new Set(this.usedOverrides),
      initialCooldownCharges:
        this.initialCooldownCharges && new Map(this.initialCooldownCharges),
      unreferencedCooldowns:
        this.unreferencedCooldowns && new Map(this.unreferencedCooldowns),
      events: [...this.events],
      damageEvents: [...this.damageEvents],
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
      recentStanceHits: [...this.recentStanceHits],
      pendingBuffs: [...this.pendingBuffs],
    });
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
        pendingBuffs: this.pendingBuffs,
        pendingEvents: this.events.map(({ at, order, hit, marks }) => [
          at,
          order,
          hit?.actor.id,
          hit?.action.id,
          hit?.hit.at,
          marks?.grantsMarks,
        ]),
        deadline: this.actionDeadline,
        stanceRemaining: this.stanceRemaining,
        recentStanceHits: this.recentStanceHits,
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

  buff(effect: Buff, count = 1): number {
    const key = `${effect.target}:${effect.id}`;
    const stacks = this.buffStacks(effect.id, effect.target);
    if (count === 0) return stacks;
    const activeStacks = Math.min(stacks + count, effect.maxStacks ?? 1);
    this.buffs.set(key, {
      ...effect,
      stacks: activeStacks,
      expiresAt: this.battleTime + effect.duration * second,
    });
    return activeStacks;
  }

  buffStacks(id: string, target: string): number {
    const buff = this.buffs.get(`${target}:${id}`);
    return buff && buff.expiresAt > this.battleTime ? buff.stacks : 0;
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

  supportBuffStacksAt(
    id: string,
    target: string,
    at: number,
    includeSameTime = true,
    clock: BattleClock = this.battleClock,
  ): number {
    const active =
      target === "field"
        ? this.fieldBuffs.get(id)
        : this.buffs.get(`${target}:${id}`);
    let expires = active?.expiresAt ?? 0;
    let stacks = active?.stacks ?? 0;
    for (const event of this.pendingBuffs) {
      if (event.at > at || (!includeSameTime && event.at === at)) break;
      const { buff } = event;
      if (event.at <= this.time || event.target !== target || buff.id !== id)
        continue;
      const elapsed = clock.elapsedAt(event.at);
      stacks = Math.min(
        (elapsed < expires ? stacks : 0) + event.stacks,
        buff.maxStacks ?? 1,
      );
      expires = elapsed + buff.duration * second;
    }
    return clock.elapsedAt(at) < expires ? stacks : 0;
  }

  *supportBuffs(): Iterable<Buff> {
    yield* this.buffs.values();
    for (const { effect } of this.fieldBuffs.values())
      yield { ...effect, target: "field" };
    for (const { buff, target } of this.pendingBuffs) yield { ...buff, target };
  }

  buffOnField(effect: Omit<Buff, "target">, linger = 0, count = 1): number {
    const previous = this.fieldBuffs.get(effect.id);
    const elapsed = this.battleTime;
    const current =
      previous && previous.expiresAt > elapsed ? previous.stacks : 0;
    if (count === 0) return current;
    const stacks = Math.min(current + count, effect.maxStacks ?? 1);
    const expiresAt = elapsed + effect.duration * second;
    this.fieldBuffs.set(effect.id, { effect, expiresAt, linger, stacks });
    if (this.active)
      this.applyFieldBuff(
        effect,
        this.active,
        effect.duration + linger,
        stacks,
      );
    return stacks;
  }

  private applyFieldBuff(
    effect: PartyBuff,
    member: Member,
    duration: number,
    stacks: number,
  ): void {
    const target = member.character.actor.id;
    this.removeBuff(effect.id, target);
    if (duration > 0) this.buff({ ...effect, target, duration }, stacks);
  }

  countMarks(element: Element): number {
    return this.marks[element];
  }

  marksConsumedBy(hit: Pick<Hit, "consumes">): Marks | undefined {
    return typeof hit.consumes === "function"
      ? hit.consumes(this.marks)
      : hit.consumes;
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

  gainMarks(element: Element, amount: number): number {
    const granted = Math.min(amount, markLimit - this.marks[element]);
    this.changeMarks(element, granted);
    if (granted > 0) this.lastObtainedMark = element;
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
        (this.bonuses(actor).chargeRecovery ?? 0) +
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
    return this.isBrokenAt(this.time);
  }

  isBrokenAt(at: number, clock = this.battleClock): boolean {
    return clock.elapsedAt(at) < this.brokenUntil;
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
    return this.breakDamageEndAt();
  }

  breakDamageEndAt(clock = this.battleClock): number {
    return this.hasBreakBonus && this.stanceRecoveryAt !== undefined
      ? clock.actionAt(this.stanceRecoveryAt)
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

  readyDuringBreak(actor: Actor, action: Action, delay = 0): boolean {
    if (!this.breakTimeRemaining || !this.ready(actor, action)) return false;
    const inputDelay =
      this.active?.character.actor === actor
        ? this.inputReadyAt(action) - this.time
        : 0;
    const at = this.time + Math.max(delay, inputDelay);
    return this.actionFitsDuringBreak(actor, action, at);
  }

  actionFitsDuringBreak(
    actor: Actor,
    action: Action,
    at: number,
    end?: number,
    deadline?: number,
    clock?: BattleClock,
  ): boolean {
    const { first, last } = actionHitWindow(this, actor, action);
    const impact = at + last;
    const elapsed = clock
      ? clock.elapsedAt(impact)
      : this.battleClock.elapsedAfterAction(
          at,
          this.clockAction(actor, action),
          impact,
        );
    return (
      Number.isFinite(first) &&
      elapsed <
        (end === undefined
          ? this.brokenUntil
          : (clock ?? this.battleClock).elapsedAt(end)) &&
      impact <=
        (deadline ??
          clock?.deadline ??
          this.battleClock.deadlineAfterAction(
            at,
            this.clockAction(actor, action),
          ))
    );
  }

  canUseMainSpecial(
    at = this.time,
    skillInput = this.inputReadyAt(),
    breakEnd?: number,
    clock = this.battleClock,
  ): boolean {
    const {
      character: { actor, ultimate },
      kibo,
    } = this.main;
    const end =
      breakEnd === undefined
        ? (this.stanceRecoveryAt ?? this.battleTime)
        : clock.elapsedAt(breakEnd);
    if (this.main.disabledKibo || !this.ready(kibo.actor, kibo.special))
      return false;
    if (
      !ultimate ||
      !this.hasBreakBonus ||
      clock.elapsedAt(at) >= end ||
      !this.ready(actor, ultimate)
    )
      return true;
    const { first, last } = actionHitWindow(this, actor, ultimate);
    const clockedUltimate = this.clockAction(actor, ultimate);
    const fitsAt = (start: number) => {
      const impact = start + last;
      return (
        Number.isFinite(first) &&
        clock.elapsedAfterAction(start, clockedUltimate, impact) < end &&
        impact <= clock.deadlineAfterAction(start, clockedUltimate)
      );
    };
    if (!fitsAt(Math.max(at, skillInput))) return true;
    const timing = kiboSpecialInput(
      this.main,
      undefined,
      at,
      skillInput,
      skillInput,
      this.timingOverride(kibo.actor, kibo.special),
    );
    return fitsAt(Math.max(timing.resumeAt, timing.skill));
  }

  projectBattleClock() {
    return this.battleClock.projectPauses();
  }

  canFinishAction(
    actor: Actor,
    action: Action,
    preceding: readonly Action[] = [],
    end = Infinity,
    projection?: {
      clock: BattleClock;
      inputReadyAt: (action: Action) => number;
    },
  ): boolean {
    let at = this.time;
    const currentClock = projection?.clock ?? this.battleClock;
    const clock = preceding.length
      ? currentClock.projectPauses()
      : currentClock;
    const firstAction = preceding[0] ?? action;
    if (projection) at = Math.max(at, projection.inputReadyAt(firstAction));
    else if (this.active?.character.actor === actor)
      at = Math.max(at, this.inputReadyAt(firstAction));
    for (const [index, before] of preceding.entries()) {
      if (at >= clock.deadline) return false;
      clock.applyAction(at, this.clockAction(actor, before));
      const hits = actionHits(this, actor, before);
      const delays = this.motionInputs(actor, before, hits);
      at += usesSkillInput(preceding[index + 1] ?? action)
        ? delays.skill
        : delays.attack;
    }
    const { first, last } = actionHitWindow(this, actor, action);
    return (
      at < clock.deadline &&
      Number.isFinite(first) &&
      clock.elapsedAfterAction(at, this.clockAction(actor, action), at + last) <
        this.battleClock.elapsedAt(end) &&
      at + last <=
        clock.deadlineAfterAction(at, this.clockAction(actor, action))
    );
  }

  shouldHoldForBreak(
    actor: Actor,
    action: Action,
    maxWait = maxBreakWait,
  ): boolean {
    const stance = this.scenario.enemy.stance;
    if (
      !stance ||
      this.breakTimeRemaining ||
      stance.damageMultiplier <= 1 ||
      this.stanceRemaining === 0
    )
      return false;

    const breakIn = this.estimateBreakTime(stance);
    if (breakIn > maxWait) return false;
    const { first, last } = actionHitWindow(this, actor, action);
    const at = this.time + breakIn;
    return (
      breakIn > first &&
      this.battleClock.elapsedAfterAction(
        at,
        this.clockAction(actor, action),
        at + last,
      ) <
        this.battleClock.elapsedAt(at) + stance.breakDuration &&
      at + last <=
        this.battleClock.deadlineAfterAction(
          at,
          this.clockAction(actor, action),
        )
    );
  }

  private estimateBreakTime(stance: Stance): number {
    const from = this.time - stanceLookback;
    const stancePerMs =
      this.recentStanceHits.reduce(
        (total, hit) => total + (hit.at > from ? hit.damage : 0),
        0,
      ) / stanceLookback;
    const remaining = this.recoveredStance(stance);
    const nextPoint = this.nextJointAttackPoint;
    const points = stance.jointAttackPoints ?? [];
    const kibo = this.active?.kibo;
    const timeToEmpty = remaining / stancePerMs;
    if (
      this.active?.disabledKibo ||
      !kibo?.jointAttack ||
      nextPoint !== points.length - 1
    )
      return timeToEmpty;
    const jointReadyAt = this.jointCooldownEnd(kibo.actor);
    const untilPoint = Math.max(0, remaining - points[nextPoint] * stance.max);
    const pointAt = this.time + (untilPoint ? untilPoint / stancePerMs : 0);
    const pressAt =
      this.heldFinalJoint?.pressAt ?? Math.max(pointAt, jointReadyAt);
    return Math.min(timeToEmpty, pressAt - this.time);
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
    } of this.fieldBuffs.values()) {
      if (expiresAt <= elapsed) continue;
      if (previous) this.applyFieldBuff(effect, previous, linger, stacks);
      this.applyFieldBuff(
        effect,
        member,
        (expiresAt - elapsed) / second + linger,
        stacks,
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
    if (!member.disabledKibo) member.kibo.onEntry?.(this, member.kibo.actor);
    enterWithEquipment(this, member.character.actor);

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
    this.advanceTo(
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
    this.advanceTo(this.time);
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
    this.advanceTo(this.time);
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
        this.advanceTo(this.startKiboSpecial(member, nextInput));
        continue;
      }
      const durationMs = this.cast(member, actor, action, isCharacter, "input");
      this.advanceTo(this.time + (isCharacter ? durationMs : 0));
    }
  }

  wait(until = this.actionDeadline): void {
    const nextCooldown = Math.min(
      ...[...this.cooldowns.action.values()].filter((time) => time > this.time),
    );
    const elapsed = this.battleTime;
    const nextBuffExpiry = this.battleClock.actionAt(
      Math.min(
        ...[...this.buffs.values()]
          .map((buff) => buff.expiresAt)
          .filter((time) => time > elapsed),
      ),
    );
    const jointReadyAt =
      this.pendingJoint && this.active
        ? this.jointCooldownEnd(this.active.kibo.actor)
        : 0;
    this.advanceTo(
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
    const { id, maxCharges, duration } = cooldown;
    const charges = this.initialCooldownCharges?.get(id);
    if (charges === undefined) return;
    const readyAt = this.cooldownAvailableAt("action", cooldown);
    this.initialCooldownCharges?.delete(id);
    if (!maxCharges) return;
    if (charges === maxCharges) {
      this.cooldowns.action.delete(id);
      return;
    }
    const recharge = Math.round(duration * second);
    const full =
      (this.cooldowns.action.get(id) ?? 0) +
      (maxCharges - charges - 1) * recharge;
    this.fullRechargeAt.set(id, full);
    this.cooldowns.action.set(id, readyAt);
  }

  private startCooldown(scope: CooldownScope, cooldown: Cooldown): void {
    if (scope === "action") this.applyInitialCooldownCharges(cooldown);
    const recharge = Math.round(cooldown.duration * second);
    let readyAt = this.time + recharge;
    if (cooldown.maxCharges) {
      const full =
        Math.max(this.time, this.fullRechargeAt.get(cooldown.id) ?? 0) +
        recharge;
      this.fullRechargeAt.set(cooldown.id, full);
      readyAt = full - (cooldown.maxCharges - 1) * recharge;
    }
    this.cooldowns[scope].set(cooldown.id, readyAt);
  }

  pendingMarkEffects(through: number) {
    const effects: (MarkEffect & { at: number; pendingOrder: number })[] = [];
    for (const { at, marks, order } of this.events) {
      if (at > through) break;
      if (marks) effects.push({ ...marks, at, pendingOrder: order });
    }
    return effects;
  }

  *pendingHits(through: number) {
    for (const { at, hit, order } of this.events) {
      if (at > through) break;
      if (hit) yield { ...hit, at, pendingOrder: order };
    }
  }

  schedule(
    times: number | readonly number[],
    effect: (combat: Combat) => void,
    marks?: MarkEffect,
    hit?: ScheduledEvent["hit"],
  ): void {
    const order = this.nextEventOrder++;
    const entryIndex = this.entryIndex;
    const run =
      entryIndex === undefined
        ? effect
        : (combat: Combat) =>
            combat.attribute(entryIndex, () => effect(combat));
    for (const offset of typeof times === "number" ? [times] : times) {
      const at = this.time + Math.round(offset * second);
      this.queueEvent({ at, order, run, marks, hit });
    }
  }

  scheduleEvery(interval: number, effect: (combat: Combat) => void): void {
    const order = this.nextEventOrder++;
    const step = Math.round(interval * second);
    const entryIndex = this.entryIndex;
    const run = (combat: Combat) => {
      if (entryIndex === undefined) effect(combat);
      else combat.attribute(entryIndex, () => effect(combat));
      combat.queueEvent({ at: combat.time + step, order, run });
    };
    this.queueEvent({ at: this.time + step, order, run });
  }

  private queueEvent(event: ScheduledEvent): void {
    const next = this.events.findIndex(
      (pending) =>
        pending.at > event.at ||
        (pending.at === event.at && pending.order > event.order),
    );
    this.events.splice(next === -1 ? this.events.length : next, 0, event);
  }

  private advanceTo(time: number): void {
    const end = Math.min(Math.round(time), this.actionDeadline);
    while (this.events[0] && this.events[0].at <= end) {
      const event = this.events.shift();
      if (!event) break;
      this.time = event.at;
      event.run(this);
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
    this.pendingBuffs = this.pendingBuffs.filter(({ at }) => at > this.time);
    const starflash =
      action === member.character.onEntry
        ? "entry"
        : action === member.character.onExit
          ? "exit"
          : undefined;
    let conditionalEffects: Map<Hit, ActionEffect[]> | undefined;
    for (const effect of actionSupportEffects(
      this,
      actor,
      action,
      starflash,
      hits,
      hitsAfterEnd,
    )) {
      if (effect.consumes && effect.hit?.consumes) {
        conditionalEffects ??= new Map();
        const effects = conditionalEffects.get(effect.hit);
        if (effects) effects.push(effect);
        else conditionalEffects.set(effect.hit, [effect]);
      }
      if (
        effect.delay <= 0 ||
        effect.at === "break" ||
        effect.criticalHit ||
        effect.cooldown ||
        effect.consumes ||
        effect.grants ||
        effect.requiresBuff ||
        effect.requiresField ||
        effect.marks ||
        effect.markAlternatives ||
        effect.requiresBreak
      )
        continue;
      const at = this.time + Math.round(effect.delay * second);
      for (const target of supportTargets(effect, actor, member))
        this.pendingBuffs.push({
          at,
          buff: effect.buff,
          target,
          stacks: effect.stacks ?? 1,
        });
    }
    this.pendingBuffs.sort((a, b) => a.at - b.at);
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
            combat.hit(hit, "action", index);
            if (triggersKibo && combat.active === member)
              combat.triggerKiboSkills(member);
          },
          hit.consumes || hit.grantsMarks
            ? { ...hit, actor, action }
            : undefined,
          {
            member,
            actor,
            action,
            hit,
            conditionalEffects: conditionalEffects?.get(hit),
            triggersKibo,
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
          grantsMarksOnEnd ? { grantsMarks: grantsMarksOnEnd } : undefined,
        );
      }
      for (const [index, hit] of hitsAfterEnd.entries()) {
        const at = (durationMs + Math.round(hit.at * second)) / second;
        this.schedule(
          at,
          (combat) => combat.hit(hit, "afterEnd", index),
          hit.consumes || hit.grantsMarks
            ? { ...hit, actor, action }
            : undefined,
          {
            member,
            actor,
            action,
            hit,
            conditionalEffects: conditionalEffects?.get(hit),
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
  ): void {
    const entry = this.entry;
    if (!entry) return;
    const begin = this.beginTraceHit(entry, hit, phase, index);
    const damage = this.applyHit(entry, hit);
    const stance = this.damageStance(entry, damage);
    begin?.(damage, stance);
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

  private applyHit(entry: TimelineEntry, hit: Omit<Hit, "at">): number {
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
      let breakMultiplierOnConsume = hit.breakMultiplierOnConsume ?? 0;
      const buildsPursuit = buildsBreakPursuit(hit);
      let consumed = false;
      for (const element of elements) {
        const count = Math.min(consumes[element] ?? 0, this.marks[element]);
        if (count < (hit.minimumMarks ?? 1)) continue;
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
        const refund = hit.refundsMarks?.[element];
        if (refund && count === consumes[element])
          this.gainMarks(element, refund);
      }
      if (consumed) this.grantMarks(hit.grantsMarksOnConsume);
    }
    if (hit.charge) this.gainHitCharge(actor, hit.charge);
    this.grantMarks(hit.grantsMarks);
    hit.onHit?.(this, actor);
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
      this.recentStanceHits.length = 0;
    }
    this.lastStanceHitAt = this.time;
    const from = this.time - stanceLookback;
    while (this.recentStanceHits[0]?.at <= from) this.recentStanceHits.shift();
    this.recentStanceHits.push({
      at: this.time,
      damage: Math.min(this.stanceRemaining, damage),
    });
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

  private finalJointPlan(
    stance: Stance,
    reachedAt: number,
    point: number,
    immediateAt: number,
  ) {
    const main = this.main;
    if (!this.hasBreakBonus || main.disabledKibo || !main.kibo.jointAttack)
      return;
    const { actor, onEntry } = main.character;
    const switching = this.active !== main;
    const fieldAt = switching
      ? Math.max(this.time, this.inputReadyAt(), this.resumeAfterSpecial)
      : this.time;
    const expires = reachedAt + second;
    let skill = switching ? fieldAt : this.inputReadyAt();
    let attack = switching
      ? fieldAt
      : this.inputReadyAt({ category: "通常攻撃" });
    let resonance = switching
      ? fieldAt
      : this.inputReadyAt({ category: "星響スキル" });
    if (fieldAt > expires) return;
    if (switching && onEntry && this.ready(actor, onEntry)) {
      const hits = actionHits(this, actor, onEntry);
      const delay = this.motionInputs(actor, onEntry, hits);
      skill = resonance = fieldAt + delay.skill;
      attack = fieldAt + delay.attack;
    }
    let pressAt = Math.max(
      this.time,
      skill,
      this.jointCooldownEnd(main.kibo.actor),
      this.resumeAfterSpecial,
    );
    if (pressAt > expires) return;
    const selected = this.nextMainAttack();
    if (
      !selected ||
      (this.heldFinalJoint && selected.action !== this.heldFinalJoint.action)
    )
      return;

    const { action } = selected;
    const actionInput = (
      resume: number,
      skill: number,
      attack: number,
      resonance: number,
    ) =>
      Math.max(
        resume,
        resonance,
        action.category === "星響スキル"
          ? resonance
          : usesSkillInput(action)
            ? skill
            : attack,
      );
    let at = actionInput(
      Math.max(fieldAt, this.resumeAfterSpecial),
      skill,
      attack,
      resonance,
    );
    let delayedAt = at;
    const duration = stance.breakDuration + (stance.breakEndDuration ?? 0);
    const breakEndAt = (start: number) =>
      this.battleClock.actionAt(this.battleClock.elapsedAt(start) + duration);
    if (!this.mainFollowUps && !this.resumeAfterSpecial) {
      const immediateSpecial = this.canUseMainSpecial(
        fieldAt,
        skill,
        breakEndAt(immediateAt),
      );
      const delayedSpecial = this.canUseMainSpecial(
        fieldAt,
        skill,
        pressAt > fieldAt ? 0 : breakEndAt(pressAt),
      );
      if (immediateSpecial || delayedSpecial) {
        const special = kiboSpecialInput(
          main,
          main.kibo.resonanceInputAfterSpecial?.[actor.id] === undefined
            ? undefined
            : main.character.rotation(this, main)[0],
          fieldAt,
          skill,
          attack,
          this.timingOverride(main.kibo.actor, main.kibo.special),
        );
        const afterSpecial = actionInput(
          special.resumeAt,
          special.skill,
          special.attack,
          special.resonance ?? resonance,
        );
        if (immediateSpecial) at = afterSpecial;
        if (delayedSpecial) {
          delayedAt = afterSpecial;
          if (pressAt > fieldAt)
            pressAt = Math.max(pressAt, special.resumeAt, special.skill);
        }
      }
    }
    delayedAt = Math.max(delayedAt, pressAt);
    const { first, last } = actionHitWindow(this, actor, action);
    const finishesInBreak = (start: number, breakAt: number) =>
      this.battleClock.elapsedAfterAction(
        start,
        this.clockAction(actor, action),
        start + last,
      ) <
      this.battleClock.elapsedAfterAction(
        start,
        this.clockAction(actor, action),
        breakAt,
      ) +
        duration;
    if (
      pressAt <= expires &&
      this.recoveredStance(stance, pressAt) <= point * stance.max &&
      pressAt < this.actionDeadline &&
      (pressAt < immediateAt || !finishesInBreak(at, immediateAt)) &&
      delayedAt + first >= pressAt &&
      Number.isFinite(first) &&
      finishesInBreak(delayedAt, pressAt) &&
      delayedAt < this.actionDeadline &&
      delayedAt + last <=
        this.battleClock.deadlineAfterAction(
          delayedAt,
          this.clockAction(actor, action),
        )
    )
      return { action, pressAt, immediateAt } satisfies FinalJointHandoff;
  }

  private jointCooldownEnd(actor: Actor): number {
    return this.cooldowns.effect.get(`${actor.id}/${jointAttackCategory}`) ?? 0;
  }

  private resolveStance(entry: TimelineEntry, stance: Stance): void {
    if (this.stanceRemaining === 0) {
      this.pendingJoint = undefined;
      this.heldFinalJoint = undefined;
      this.recentStanceHits.length = 0;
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
      const plan = this.finalJointPlan(
        stance,
        pending.reachedAt,
        points[this.nextJointAttackPoint],
        immediateAt,
      );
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
    this.advanceTo(this.time);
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
    const breakDamage = this.attribute(entryIndex, () =>
      this.applyHit(entry, hit),
    );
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

  private triggerKiboSkills(member: Member): void {
    if (member.disabledKibo) return;
    const { actor, skills } = member.kibo;
    for (const skill of skills) {
      if (this.ready(actor, skill)) this.cast(member, actor, skill);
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
  ): DamageBonuses {
    const bonuses: DamageBonuses = { ...actor.bonuses };
    addBonuses(bonuses, {
      temporaryAttackRate: 0.005 * this.marks.fire,
      damageBonus: 0.004 * this.marks.water,
      elementDamageBonus: 0.004 * this.marks.dark,
      defensePenetration: 0.003 * this.marks.ice,
      criticalRate: 0.002 * this.marks.lightning,
      criticalDamageBonus: 0.004 * this.marks.lightning,
      exCriticalRate: 0.002 * this.marks.wood,
    });
    if (element) {
      bonuses.elementDamageBonus =
        (bonuses.elementDamageBonus ?? 0) +
        (actor.elementBonuses?.[element] ?? 0);
    }
    const elapsed = this.battleTime;
    for (const buff of this.buffs.values()) {
      const forActor = buff.target === partyTarget || buff.target === actor.id;
      if (!forActor || buff.expiresAt <= elapsed || buff.id === excludeBuff)
        continue;
      if (buff.duringBreak && !this.isEnemyBroken) continue;
      if (periodic && buff.directOnly) continue;
      if (buff.elements && (!element || !buff.elements.includes(element)))
        continue;
      if (buff.category && buff.category !== category) continue;
      const { attackRate, flatAttack, exStrength, ...effects } =
        buff.bonuses ?? {};
      addBonuses(
        bonuses,
        {
          ...effects,
          temporaryAttackRate: attackRate,
          temporaryFlatAttack: flatAttack,
          temporaryExStrength: exStrength,
        },
        buff.stacks,
      );
    }
    return bonuses;
  }
}
