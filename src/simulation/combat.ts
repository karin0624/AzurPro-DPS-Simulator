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
import { add, divide, less, multiply, subtract } from "./arithmetic.ts";
import { actorKey, actorLabel } from "./characters/identity.ts";
import {
  attackPower,
  calculateDamage,
  type DamageBonuses,
  type DamageCalculation,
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
import { markConsumptionBuff } from "./support-effects.ts";
import {
  attackInputDelay,
  BattleClock,
  intervalTimes,
  second,
  skillInputDelay,
} from "./timing.ts";
import { CombatRecorder } from "./trace.ts";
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
  InitialState,
  SimulationOptions,
} from "./validation.ts";
import { Charge } from "./verified/Charge.js";
import { Cooldowns } from "./verified/Cooldowns.js";
import { DamageTotals } from "./verified/DamageTotals.js";
import { EventQueue } from "./verified/EventQueue.js";
import { Marks as VerifiedMarks } from "./verified/Marks.js";

type MarkHit = Pick<
  Hit,
  "consumes" | "minimumMarks" | "refundsMarks" | "grantsMarksOnConsume"
>;

export type MarkEvent = {
  at: number;
  phase?: "start" | number | `afterEnd/${number}`;
  grantsMarks?: MarkGrant;
  hit?: MarkHit;
};

export type MarkStockRequest = {
  at: number;
  pendingOrder?: number;
  before?: MarkEvent;
};

type ScheduledEvent = {
  readonly at: number;
  readonly order: number;
  run: (combat: Combat) => void;
  cast?: number;
  pendingHit?: { actor: Actor; hit: Hit };
  repeatsMark?: boolean;
  grantsMarks?: MarkGrant;
  markHit?: MarkHit;
  selfBuff?: Hit["selfBuff"];
};
type Stance = NonNullable<Scenario["enemy"]["stance"]>;
export type JointAttackInput = {
  member: Member;
  readyAt: number;
};
type CooldownScope = "action" | "effect";
type ActiveBuff = Buff & { stacks: number; expiresAt: number };
type FieldBuff = {
  effect: Omit<Buff, "target">;
  expiresAt: number;
  linger: number;
  stacks: number;
};

export { second } from "./timing.ts";
/** @see [Mark effects](../../docs/specs/mechanics.md#刻印の効果) */
export const lightMarkCharge = 0.3799;

export const markLimit = VerifiedMarks.Limit;
/** @see [Pursuit cap](../../docs/specs/mechanics.md#体勢と星極チャージ) */
export const breakPursuitLimit = 6;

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
  stock: Readonly<Required<Marks>>,
  lastMark: Element | undefined,
  time: number,
): Marks | undefined {
  if (grant !== "repeatLast") return grant;
  if (!lastMark) return;
  if (VerifiedMarks.CanRepeat(stock[lastMark])) return { [lastMark]: 1 };
  // A 32-bit golden-ratio hash keeps overflow choices identical in search and replay.
  const roll = Math.imul(time, 2654435761) >>> 0;
  const counts: number[] = [];
  for (const element of elements) counts.push(stock[element]);
  const index = VerifiedMarks.Overflow(counts, roll);
  if (index !== -1) return { [elements[index]]: 1 };
}

export function grantedMarks(current: number, amount: number): number {
  return VerifiedMarks.Grant(current, amount);
}

export function consumedMarks(
  current: number,
  wanted: number,
  minimum = 1,
): number | undefined {
  const count = VerifiedMarks.Consume(current, wanted, minimum);
  return count === -1 ? undefined : count;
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
  if (!hit.refundsMarks) return;
  return VerifiedMarks.Refund(
    count,
    wanted[element] ?? -1,
    hit.refundsMarks[element] ?? 0,
  );
}

const chargeBonuses = ["chargeRecovery"] as const;
type BonusKey = (typeof chargeBonuses)[number];

type BonusOptions = {
  element?: DamageElement;
  excludeBuff?: string;
  category?: Action["category"];
  periodic?: boolean;
};

export function buffApplies(
  buff: Buff,
  query: BonusOptions & {
    actorId: string;
    broken: boolean;
    damageOverTime: boolean;
  },
) {
  if (buff.target !== partyTarget && buff.target !== query.actorId)
    return false;
  if (buff.id === query.excludeBuff) return false;
  if (buff.duringBreak && !query.broken) return false;
  if (buff.duringDamageOverTime && !query.damageOverTime) return false;
  if (query.periodic && buff.directOnly) return false;
  if (
    buff.elements &&
    (!query.element || !buff.elements.includes(query.element))
  )
    return false;
  return !buff.category || buff.category === query.category;
}

export function addBattleBonuses(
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

const fullCharge = 100;
/** @see [Light mark interval](../../docs/specs/mechanics.md#刻印の効果) */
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
      id: JSON.stringify(["action", actorKey(actor), action.id]),
      duration: action.cooldown * Math.max(0, 1 - reduction),
      maxCharges: action.maxCharges,
    });
  }
  if (action.sharedCooldown) {
    cooldowns.push({
      id: JSON.stringify(["group", actorKey(actor), action.sharedCooldown.id]),
      duration: action.sharedCooldown.duration,
    });
  }
  return cooldowns;
}

export function rechargeInterval(cooldown: Cooldown) {
  return Math.round(cooldown.duration * second);
}

function shortenCooldown(at: number, due: number, duration: number) {
  if (duration === Infinity && Number.isFinite(due)) return at;
  return Cooldowns.Shorten(at, due, duration * second, subtract, less);
}

export function actionDuration(
  action: Action,
  hits: readonly Hit[],
  override?: ActionTimingOverride,
): number {
  return (
    override?.effectDuration ??
    Math.max(lastHitTime(hits), action.effectDuration ?? 0)
  );
}

export function usesSkillInput(action?: Pick<Action, "category">): boolean {
  return (
    !action ||
    action.category === "星響スキル" ||
    action.category === "星極スキル"
  );
}

export function actionInputTimes(
  action: Action,
  hits: readonly Hit[],
  duration: number,
  at: number,
  override?: ActionTimingOverride,
  previousLockUntil = at,
) {
  const reference = Math.min(
    duration,
    override?.transitionReference ??
      action.transitionReference ??
      (hits.length ? firstHitTime(hits) : duration),
  );
  const skillDelay = Math.round(
    (override?.skillInputDelay ?? skillInputDelay(reference, duration)) *
      second,
  );
  const attackDelay = Math.round(
    (override?.attackInputDelay ??
      action.attackInputDelay ??
      attackInputDelay(reference, duration)) * second,
  );
  const ultimateLockUntil =
    action.category === "星極スキル"
      ? at +
        Math.round(
          hits.reduce((end, hit) => Math.max(end, hit.at), duration) * second,
        )
      : previousLockUntil;
  return {
    skill: Math.max(at + skillDelay, ultimateLockUntil),
    attack: Math.max(at + attackDelay, ultimateLockUntil),
    ultimateLockUntil,
  };
}

export class Combat {
  onMarkUse?: (
    cast: number,
    element: Element,
    limit: number,
    count: number,
    at: number,
  ) => void;
  readonly timeline: TimelineEntry[] = [];
  readonly members: readonly Member[];
  readonly main: Member;
  private readonly overrides?: Map<string, ActionTimingOverride>;
  private readonly initialCooldownCharges?: Map<string, number>;
  private currentEventOrder?: number;
  protected lastReservedOrder?: number;
  protected searching = false;
  private readonly cooldownDefinitions = new WeakMap<
    Actor,
    WeakMap<Action, readonly Cooldown[]>
  >();
  private hasDamageCallback = false;
  private readonly castFlags = new Set<string>();

  active?: Member;
  lastObtainedMark?: Element;
  time = 0;

  private readonly recorder?: CombatRecorder;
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
  ultimateInputLockUntil = 0;
  private expiredJointPoints = 0;
  private attackInputAt = 0;
  private entryIndex?: number;
  private readonly characterMembers: Map<Actor, Member>;
  private stanceRemaining: number;
  private lastStanceHitAt = 0;
  private brokenUntil = 0;
  private damageOverTimeUntil = -1;
  private stanceRecoveryAt?: number;
  private breakPursuit = 0;
  private nextJointAttackPoint = 0;
  private pendingJoint?: { reachedAt: number };

  constructor(scenario: Scenario, options?: SimulationOptions) {
    this.scenario = scenario;
    if (options?.trace) this.recorder = new CombatRecorder(scenario);
    if (options?.timingOverrides?.length) {
      this.overrides = new Map(
        options.timingOverrides.map((override) => [
          JSON.stringify([override.actorId, override.actionId]),
          override,
        ]),
      );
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
      this.members.map(({ character }) => actorKey(character.actor)),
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
        if (this.recorder)
          this.recorder.source = `${actorLabel(character.actor)} 戦闘開始時`;
        character.onBattleStart?.(this, character.actor);
        if (this.recorder)
          this.recorder.source = `${actorLabel(kibo.actor)} 戦闘開始時`;
        if (!disabledKibo) kibo.onBattleStart?.(this, kibo.actor);
      }
    }
    if (this.recorder) this.recorder.source = undefined;
    if (initialState?.cooldowns?.length)
      this.initialCooldownCharges = new Map();
    if (initialState) this.applyInitialState(initialState);
    if (this.recorder) {
      const { initialState: state, effects } = this.recorder.trace;
      state.activeMemberId = actorKey(this.active?.character.actor);
      state.marks = { ...this.marks };
      state.stance = this.stanceRemaining;
      for (const { character } of this.members) {
        const id = actorKey(character.actor);
        state.charges[id] = this.charges.get(id) ?? 0;
      }
      state.resources = Object.fromEntries(this.resources);
      for (const [id, time] of this.cooldowns.action)
        state.cooldownsSeconds[id] = time / second;
      state.effectIds = effects
        .filter((effect) => effect.endSeconds > 0)
        .map((effect) => effect.id);
    }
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
  }

  protected forkTimeline(): TimelineEntry[] {
    return this.timeline.map((entry) => ({
      ...entry,
      damageEvents: [...entry.damageEvents],
      marks: { ...entry.marks },
    }));
  }

  protected forkCastFlags(): Set<string> {
    return new Set(this.castFlags);
  }

  fork(): this {
    return {
      __proto__: Object.getPrototypeOf(this),
      ...this,
      timeline: this.forkTimeline(),
      currentEventOrder: undefined,
      castFlags: this.forkCastFlags(),
      battleClock: this.battleClock.fork(),
      initialCooldownCharges:
        this.initialCooldownCharges && new Map(this.initialCooldownCharges),
      events: [...this.events],
      damageEvents: [...this.damageEvents],
      breakWindows: [...this.breakWindows],
      stanceDamageByActor: this.searching
        ? this.stanceDamageByActor
        : new Map(this.stanceDamageByActor),
      jointAttackStanceDamageByKibo: this.searching
        ? this.jointAttackStanceDamageByKibo
        : new Map(this.jointAttackStanceDamageByKibo),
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
    };
  }

  oncePerCast(key: string): boolean {
    const id = `${this.entryIndex}/${key}`;
    if (this.castFlags.has(id)) return false;
    this.castFlags.add(id);
    return true;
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
        actorKey(character.actor),
        actorKey(kibo.actor),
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
      if (!shared && (charges !== undefined || remaining > 0))
        this.initialCooldownCharges?.set(id, charges ?? 0);
      if (actionId === "resonance") this.resonanceCooldowns.add(id);
    }
    const active =
      state.activeMemberId === undefined
        ? this.main
        : this.members.find(
            ({ character }) =>
              actorKey(character.actor) === state.activeMemberId,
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
    return this.overrides?.get(JSON.stringify([actorKey(actor), action.id]));
  }

  motionDuration(actor: Actor, action: Action, hits: readonly Hit[]): number {
    return actionDuration(action, hits, this.timingOverride(actor, action));
  }

  inputTimesAfterAction(
    actor: Actor,
    action: Action,
    hits: readonly Hit[],
    at: number,
    duration = this.motionDuration(actor, action, hits),
    previousLockUntil?: number,
  ) {
    return actionInputTimes(
      action,
      hits,
      duration,
      at,
      this.timingOverride(actor, action),
      previousLockUntil,
    );
  }

  clockAction(actor: Actor, action: Action): Action {
    if (action.category !== "星極スキル") return action;
    const pause = this.timingOverride(actor, action)?.battleClockPause;
    return pause === undefined
      ? action
      : { ...action, battleClockPause: pause };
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

  buff(effect: Buff, count = 1, field?: PartyBuff): number {
    const key = `${effect.target}:${effect.id}`;
    const stacks = this.buffStacks(effect.id, effect.target);
    if (count === 0) return stacks;
    const activeStacks = Math.min(stacks + count, effect.maxStacks ?? 1);
    if (effect.onDamage) this.hasDamageCallback = true;
    this.recorder?.start(
      key,
      effect,
      activeStacks,
      this.battleTime,
      this.entry,
      field,
      this.entryIndex,
    );
    this.buffs.set(key, {
      ...effect,
      stacks: activeStacks,
      expiresAt: this.battleTime + effect.duration * second,
    });
    return activeStacks;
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
    this.recorder?.stop(`${target}:${id}`, this.battleTime);
    this.buffs.delete(`${target}:${id}`);
  }

  hasBuff(id: string, target = partyTarget, at = this.time): boolean {
    return (
      (this.buffs.get(`${target}:${id}`)?.expiresAt ?? 0) >
      this.battleTimeAt(at)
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
        actorKey(this.timeline[event.cast]?.actor) === target,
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
    this.recorder?.field(effect, this.entry);
    this.fieldBuffs.set(effect.id, {
      effect,
      expiresAt,
      linger,
      stacks,
    });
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
    const target = actorKey(member.character.actor);
    this.removeBuff(effect.id, target);
    if (duration > 0)
      this.buff({ ...effect, target, duration }, stacks, effect);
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
    this.recorder?.change(
      this.entryIndex,
      this.battleTime,
      id,
      this.resource(id),
      amount,
    );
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

  /** @see [Charge sharing](../../docs/specs/mechanics.md#体勢と星極チャージ) */
  private gainHitCharge(actor: Actor, amount: number): void {
    const recovered = this.gainCharge(actor, amount);
    if (actor !== this.active?.character.actor) return;
    for (const member of this.members) {
      if (member !== this.active)
        this.gainFixedCharge(member.character.actor, recovered / 2);
    }
  }

  gainFixedCharge(actor: Actor, amount: number): void {
    const charge = this.charges.get(actorKey(actor)) ?? 0;
    const after = Charge.Gain(charge, amount, fullCharge, add, less);
    this.recorder?.change(
      this.entryIndex,
      this.battleTime,
      `${actorLabel(actor)} 星極チャージ`,
      charge,
      after,
    );
    this.charges.set(actorKey(actor), after);
  }

  protected actionCooldowns(
    actor: Actor,
    action: Action,
  ): readonly Readonly<Cooldown>[] {
    if (!this.searching) return actionCooldowns(actor, action);
    let definitions = this.cooldownDefinitions.get(actor);
    if (!definitions) {
      definitions = new WeakMap();
      this.cooldownDefinitions.set(actor, definitions);
    }
    let cooldowns = definitions.get(action);
    if (!cooldowns) {
      cooldowns = actionCooldowns(actor, action);
      definitions.set(action, cooldowns);
    }
    return cooldowns;
  }

  ready(actor: Actor, action: Action, at = this.time): boolean {
    if (
      this.actionCooldowns(actor, action).some(
        (cooldown) => !this.cooldownReady("action", cooldown, at),
      )
    )
      return false;
    const charge = this.charges.get(actorKey(actor)) ?? 0;
    const cost = action.chargeCost ?? 0;
    return (
      !Number.isNaN(charge) &&
      !Number.isNaN(cost) &&
      Charge.Ready(charge, cost, less)
    );
  }

  inputRejection(actor: Actor, action: Action): string | undefined {
    if (!this.inputReady(action))
      return `Input locked until ${this.inputReadyAt(action)} ms`;
    return this.actionRejection(actor, action);
  }

  actionRejection(actor: Actor, action: Action): string | undefined {
    const cooldown = this.actionCooldowns(actor, action).find(
      (cooldown) => !this.cooldownReady("action", cooldown),
    );
    if (cooldown)
      return `Cooldown until ${this.cooldownAvailableAt("action", cooldown)} ms`;
    const charge = this.charges.get(actorKey(actor)) ?? 0;
    if (!Charge.Ready(charge, action.chargeCost ?? 0, less))
      return `Charge ${charge} is below the required ${action.chargeCost}`;
    return action.inputRequirement?.(this, actor);
  }

  reduceActionCooldown(actor: Actor, action: Action, duration: number): void {
    for (const cooldown of this.actionCooldowns(actor, action)) {
      this.applyInitialCooldownCharges(cooldown);
      this.reduceCooldown(cooldown.id, duration);
    }
  }

  reduceResonanceCooldowns(duration: number): void {
    for (const id of this.resonanceCooldowns) this.reduceCooldown(id, duration);
  }

  private reduceCooldown(id: string, duration: number): void {
    const full = this.fullRechargeAt.get(id);
    if (full !== undefined) {
      const next = shortenCooldown(this.time, full, duration);
      this.recorder?.cooldown(
        this.entryIndex,
        this.battleTime,
        id,
        full - this.time,
        next - this.time,
        true,
      );
      this.fullRechargeAt.set(id, next);
    }
    const readyAt = this.cooldowns.action.get(id);
    if (readyAt !== undefined && readyAt > this.time) {
      const next = shortenCooldown(this.time, readyAt, duration);
      this.recorder?.cooldown(
        this.entryIndex,
        this.battleTime,
        id,
        readyAt - this.time,
        next - this.time,
      );
      this.cooldowns.action.set(id, next);
    }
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
    return usesSkillInput(action) ? this.skillInputAt : this.attackInputAt;
  }

  switchTo(member: Member, { waitForEffects = true } = {}): void {
    const previous = this.active;
    if (previous === member) return;

    this.active = member;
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
    this.log(
      member.character.actor,
      actorKey(member.character.actor),
      previous ? "交代" : "出場",
    );
    if (this.recorder) {
      this.recorder.source = `${actorLabel(member.character.actor)} 登場時`;
      this.recorder.entryIndex = this.timeline.length - 1;
      this.recorder.change(
        this.timeline.length - 1,
        elapsed,
        "出場",
        previous ? actorLabel(previous.character.actor) : "—",
        actorLabel(member.character.actor),
      );
    }
    if (!member.disabledKibo) member.kibo.onEntry?.(this, member.kibo.actor);
    enterWithEquipment(this, member.character.actor);
    if (this.recorder) {
      this.recorder.source = undefined;
      this.recorder.entryIndex = undefined;
    }

    const exit = previous?.character.onExit;
    const entry = member.character.onEntry;
    const exitDurationMs =
      previous && exit && this.ready(previous.character.actor, exit)
        ? this.cast(previous, previous.character.actor, exit)
        : 0;
    const entryDurationMs =
      entry && this.ready(member.character.actor, entry)
        ? this.cast(member, member.character.actor, entry, true)
        : 0;
    this.advanceUntil(
      this.time +
        (waitForEffects ? Math.max(exitDurationMs, entryDurationMs) : 0),
    );
  }

  startAction(member: Member, action: Action): void {
    this.cast(member, member.character.actor, action, true);
    this.advanceUntil(this.time);
  }

  canStartKiboSpecial(member: Member): boolean {
    return (
      !member.disabledKibo &&
      this.time < this.actionDeadline &&
      this.ready(member.kibo.actor, member.kibo.special)
    );
  }

  startKiboSpecial(member: Member): void {
    if (!this.canStartKiboSpecial(member)) return;
    const { actor, special } = member.kibo;
    this.cast(member, actor, special);
    this.advanceUntil(this.time);
  }

  perform(member: Member, actor: Actor, plannedAction: PlannedAction): void {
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
        this.startKiboSpecial(member);
        continue;
      }
      const durationMs = this.cast(member, actor, action, isCharacter);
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
    return DamageTotals.Total(this.timeline, 0, add);
  }

  result(): Result {
    const totalDamage = this.totalDamage;
    const elapsedDamage = (event: DamageEvent): DamageEvent => ({
      ...event,
      at: this.battleClock.elapsedAt(event.at),
    });
    return {
      ...(this.recorder && { trace: this.recorder.trace }),
      totalDamage,
      damagePerSecond: DamageTotals.PerSecond(
        totalDamage,
        this.scenario.duration,
        second,
        divide,
      ),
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
    const available = this.initialCooldownCharges?.get(cooldown.id);
    if (available === undefined) return readyAt;
    if (available > (cooldown.maxCharges ?? 0))
      throw new RangeError(
        `Starting charges exceed the maximum for ${cooldown.id}`,
      );
    if (available === cooldown.maxCharges) return 0;
    return Cooldowns.First(
      readyAt,
      available,
      rechargeInterval(cooldown),
      multiply,
      subtract,
    );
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
    const { id, maxCharges } = cooldown;
    const charges = this.initialCooldownCharges?.get(id);
    if (!maxCharges || charges === undefined || charges >= maxCharges)
      return this.fullRechargeAt.get(id);
    return Cooldowns.Initial(
      this.cooldowns.action.get(id) ?? 0,
      charges,
      maxCharges,
      rechargeInterval(cooldown),
      multiply,
      add,
    );
  }

  private startCooldown(scope: CooldownScope, cooldown: Cooldown): void {
    if (scope === "action") this.applyInitialCooldownCharges(cooldown);
    const { id, maxCharges } = cooldown;
    const interval = rechargeInterval(cooldown);
    const previous = maxCharges
      ? (this.fullRechargeAt.get(id) ?? 0)
      : this.time;
    const full = Cooldowns.Use(this.time, previous, interval, add, less);
    if (maxCharges) this.fullRechargeAt.set(id, full);
    this.cooldowns[scope].set(
      id,
      maxCharges
        ? Cooldowns.First(full, maxCharges - 1, interval, multiply, subtract)
        : full,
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
            (pending.pendingHit || pending.grantsMarks || pending.markHit) &&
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

  schedule(
    times: number | readonly number[],
    effect: (combat: Combat) => void,
    metadata?: Pick<
      ScheduledEvent,
      "grantsMarks" | "markHit" | "selfBuff" | "pendingHit"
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

  private queueEvent(event: ScheduledEvent) {
    if (!Number.isSafeInteger(event.at) || !Number.isSafeInteger(event.order))
      throw new RangeError("イベントの時刻または登録順が不正です");
    this.events.push(event);
    EventQueue.InsertLast(this.events);
  }

  advanceUntil(time: number): void {
    const end = Math.min(
      Math.max(Math.round(time), this.time),
      this.actionDeadline,
    );
    if (!Number.isSafeInteger(end))
      throw new RangeError("イベントの処理終了時刻が不正です");
    while (EventQueue.Due(this.events, end)) {
      const event = this.events.shift();
      if (!event) break;
      this.time = event.at;
      this.expireJointAttack();
      const previous = this.currentEventOrder;
      this.currentEventOrder = event.order;
      try {
        event.run(this);
      } finally {
        this.currentEventOrder = previous;
      }
      if (event.order === this.lastReservedOrder) break;
    }
    this.time = end;
    this.expireJointAttack();
  }

  private cast(
    member: Member,
    actor: Actor,
    action: Action,
    triggerKibo = false,
  ): number {
    const clockAction = this.clockAction(actor, action);
    this.battleClock.applyAction(this.time, clockAction);
    const entryIndex = this.timeline.length;
    this.log(
      actor,
      actorKey(member.character.actor),
      action.name,
      action.category,
    );
    const override = this.timingOverride(actor, action);
    if (
      override?.battleClockPause !== undefined &&
      action.category !== "星極スキル"
    )
      throw new RangeError(
        `${actorKey(actor)}/${action.id} does not pause the battle clock`,
      );
    for (const cooldown of this.actionCooldowns(actor, action)) {
      const previous =
        this.recorder && this.cooldownAvailableAt("action", cooldown);
      const full = this.recorder && this.startedCooldownFullAt(cooldown);
      this.startCooldown("action", cooldown);
      if (this.recorder && previous !== undefined) {
        const id = cooldown.id;
        this.recorder.cooldownNames.set(
          id,
          `${actorLabel(actor)} ${action.name}${id.startsWith('["group"') ? "（共通）" : ""}`,
        );
        this.recorder.cooldown(
          entryIndex,
          this.battleTime,
          id,
          previous - this.time,
          this.cooldownAvailableAt("action", cooldown) - this.time,
        );
        const nextFull = this.fullRechargeAt.get(id);
        if (nextFull !== undefined)
          this.recorder.cooldown(
            entryIndex,
            this.battleTime,
            id,
            (full ?? 0) - this.time,
            nextFull - this.time,
            true,
          );
      }
      if (actor === member.character.actor && action.category === "星響スキル")
        this.resonanceCooldowns.add(cooldown.id);
    }
    if (action.chargeCost) {
      const charge = this.charges.get(actorKey(actor)) ?? 0;
      const after = Charge.Spend(charge, action.chargeCost, subtract);
      this.recorder?.change(
        entryIndex,
        this.battleTime,
        `${actorLabel(actor)} 星極チャージ`,
        charge,
        after,
      );
      this.charges.set(actorKey(actor), after);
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
    if (this.recorder) {
      if (starflash)
        this.recorder.trigger(
          `${actorLabel(actor)}の${starflash === "entry" ? "登場" : "退場"}時に使用可能`,
        );
      else if (action === member.kibo.special)
        this.recorder.trigger(
          `${actorLabel(member.character.actor)}の出場中にキボの特殊スキルが使用可能`,
        );
      else if (actor === member.kibo.actor && this.entry)
        this.recorder.trigger(
          `${actorLabel(this.entry.actor)}の${this.entry.action}が最初に命中した時点でキボのスキルが使用可能`,
        );
    }
    if (actor === this.active?.character.actor) {
      const input = this.inputTimesAfterAction(
        actor,
        action,
        hits,
        this.time,
        duration,
        this.ultimateInputLockUntil,
      );
      this.skillInputAt = input.skill;
      this.attackInputAt = input.attack;
      this.ultimateInputLockUntil = input.ultimateLockUntil;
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
            if (
              !triggersKibo &&
              !hit.onHit &&
              combat.lastReservedOrder !== undefined &&
              combat.currentEventOrder === combat.lastReservedOrder &&
              combat.entry
            ) {
              combat.applyHit(combat.entry, hit, true);
              return;
            }
            combat.hit(hit);
            if (triggersKibo && combat.active === member)
              combat.triggerKiboSkills(member);
          },
          {
            pendingHit: { actor, hit },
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
      for (const hit of hitsAfterEnd) {
        const at = (durationMs + Math.round(hit.at * second)) / second;
        this.schedule(at, (combat) => combat.hit(hit), {
          pendingHit: { actor, hit },
          grantsMarks: hit.grantsMarks,
          markHit: hit.consumes ? hit : undefined,
          selfBuff: hit.selfBuff,
        });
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
    this.recorder?.startAction(actor, this.battleTime);
    this.timeline.push(entry);
    return entry;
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

  hit(hit: Omit<Hit, "at">): void {
    const entry = this.entry;
    if (!entry) return;
    const damage = this.applyHit(entry, hit);
    this.damageStance(entry, damage);
  }

  private applyHit(
    entry: TimelineEntry,
    hit: Omit<Hit, "at">,
    finalReservedHit = false,
  ): number {
    const { actor } = entry;
    const enemy = this.scenario.enemy;
    this.breakPursuit = this.pursuitStacks;
    if (
      this.stanceRecoveryAt !== undefined &&
      this.battleTime >= this.stanceRecoveryAt
    )
      this.stanceRecoveryAt = undefined;
    let bonuses = this.bonuses(actor, {
      element: hit.element,
      category: entry.category,
    });
    const extra =
      entry.category === "チャージ攻撃"
        ? chargedAnimaBonuses(this, actor)
        : undefined;
    const actionBonus =
      actor.actionBonuses?.[entry.category ?? "通常攻撃"] ?? 0;
    if (!this.searching || extra || actionBonus) {
      if (this.searching) bonuses = { ...bonuses };
      if (extra) addBonuses(bonuses, extra);
      bonuses.damageBonus = (bonuses.damageBonus ?? 0) + actionBonus;
    }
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
        const limit = consumes[element] ?? 0;
        const count = consumedMarks(
          this.marks[element],
          limit,
          hit.minimumMarks,
        );
        if (limit > 0 && this.entryIndex !== undefined)
          this.onMarkUse?.(
            this.entryIndex,
            element,
            limit,
            count ?? 0,
            this.time,
          );
        if (count === undefined) continue;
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
        this.applyMarkConsumption(
          entry,
          element,
          count,
          hit.overlimitHitsPerMark,
        );
        hit.onConsumeMarks?.(this, actor);
        const refund = refundedMarks(hit, element, consumes, count);
        if (refund) this.gainMarks(element, refund);
      }
      if (consumed) this.grantMarks(hit.grantsMarksOnConsume);
    }
    // The final scored hit and its EX damage are complete. No later hit reads these effects.
    if (finalReservedHit) return 0;
    if (hit.charge) this.gainHitCharge(actor, hit.charge);
    this.grantMarks(hit.grantsMarks);
    hit.onHit?.(this, actor);
    if (hit.selfBuff) this.buff({ ...hit.selfBuff, target: actorKey(actor) });
    if (hit.partyBuff) this.buff({ ...hit.partyBuff, target: partyTarget });
    actor.onDamage?.(this, actor);
    this.criticalHit(actor, bonuses.criticalRate ?? 0, entry.category);
    hitWithEquipment(this, actor, entry.category);
    if (this.hasDamageCallback) {
      const elapsed = this.battleTime;
      for (const buff of this.buffs.values()) {
        if (buff.target === actorKey(actor) && buff.expiresAt > elapsed)
          buff.onDamage?.(this, actor);
      }
    }
    hitAnima(this, actor, hit.element, entry.category);
    return breakDamage;
  }

  consumeMark(element: Element): void {
    if (this.entry && this.marks[element] > 0)
      this.applyMarkConsumption(this.entry, element, 1);
  }

  private applyMarkConsumption(
    entry: TimelineEntry,
    element: Element,
    count: number,
    perMark = false,
  ): void {
    const { actor } = entry;
    this.changeMarks(element, -count);
    if (perMark) {
      for (let mark = 0; mark < count; mark++)
        this.dealOverlimit(entry, element, 0.4);
    } else {
      this.dealOverlimit(entry, element, 0.4 * count);
    }
    if (element === "fire") {
      this.applyDamageOverTime(6);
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
      this.gainCharge(actor, lightMarkCharge);
    }
    if (effect) this.buff(effect);
    actor.onConsumeMarks?.(this, actor);
    consumeAnimaMark(this, actor, element, entry.category);
    consumeMarkWithEquipment(this, actor);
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

  private damageStance(entry: TimelineEntry, damage: number): void {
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
    }
    if (this.stanceRemaining === stance.max) {
      this.nextJointAttackPoint = 0;
    }
    this.lastStanceHitAt = this.time;
    this.removeStance(entry.actor, damage);
    this.resolveStance(entry, stance);
  }

  private removeStance(
    actor: Actor,
    damage: number,
    totals = this.stanceDamageByActor,
  ): void {
    const removed = Math.min(this.stanceRemaining, damage);
    if (removed <= 0) return;
    this.recorder?.change(
      totals === this.jointAttackStanceDamageByKibo
        ? this.timeline.length - 1
        : this.entryIndex,
      this.battleTime,
      "体勢ゲージ",
      this.stanceRemaining,
      this.stanceRemaining - removed,
    );
    this.stanceRemaining -= removed;
    if (!this.searching) totals.set(actor, (totals.get(actor) ?? 0) + removed);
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

  private jointCooldownEnd(actor: Actor): number {
    return (
      this.cooldowns.effect.get(`${actorKey(actor)}/${jointAttackCategory}`) ??
      0
    );
  }

  private resolveStance(entry: TimelineEntry, stance: Stance): void {
    if (this.stanceRemaining === 0) {
      this.expiredJointPoints = 0;
      this.pendingJoint = undefined;
      const start = this.battleTime;
      this.brokenUntil = start + stance.breakDuration;
      this.stanceRecoveryAt = this.brokenUntil + (stance.breakEndDuration ?? 0);
      this.breakWindows.push({
        start,
        end: this.brokenUntil,
      });
      this.log(entry.actor, entry.memberId, "ブレイク");
      this.recorder?.trigger(
        `${actorLabel(entry.actor)}の「${entry.action}」で敵の体勢ゲージが0になった`,
      );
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
      return;
    }

    this.pendingJoint ??= { reachedAt: this.time };
  }

  /** @see [Star Link timing](../../docs/specs/mechanics.md#体勢と星極チャージ) */
  get jointExpiry(): number {
    if (
      !this.pendingJoint ||
      this.expiredJointPoints & (1 << this.nextJointAttackPoint)
    )
      return 0;
    const { reachedAt } = this.pendingJoint;
    return Math.min(
      reachedAt + 10 * second,
      this.battleClock.actionAt(
        this.battleClock.elapsedAt(reachedAt) + 10 * second,
      ),
    );
  }

  private expireJointAttack() {
    if (this.pendingJoint && this.time >= this.jointExpiry)
      this.expiredJointPoints |= 1 << this.nextJointAttackPoint;
  }

  availableJointAttack(): JointAttackInput | undefined {
    if (
      this.time < this.ultimateInputLockUntil ||
      this.time >= this.jointExpiry
    )
      return;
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
    this.pendingJoint = undefined;
    this.startCooldown("effect", {
      id: `${actorKey(actor)}/${jointAttackCategory}`,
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
    this.advanceUntil(this.time);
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
      actorKey(member.character.actor),
      name,
      jointAttackCategory,
    );
    if (this.recorder) {
      const point =
        this.scenario.enemy.stance?.jointAttackPoints?.[
          this.nextJointAttackPoint
        ];
      if (point !== undefined)
        this.recorder.trigger(
          `敵の体勢ゲージが${point * 100}%以下になり、出場中の${actorLabel(member.kibo.actor)}がスターリンク攻撃を使用可能`,
        );
    }
    const breakDamage = this.attribute(entryIndex, () =>
      this.applyHit(entry, hit),
    );
    this.removeStance(
      member.kibo.actor,
      breakDamage,
      this.jointAttackStanceDamageByKibo,
    );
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
    if (snapshot) this.recorder?.snapshot(bonuses, snapshot, currentBonuses);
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

  private criticalHit(
    actor: Actor,
    criticalRate: number,
    category?: Action["category"],
  ): void {
    criticalHitWithEquipment(this, actor, criticalRate, category);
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

  additionalDamage(
    actor: Actor,
    element: DamageElement,
    multiplier: number,
    category: string,
  ): void {
    if (!this.entry) return;
    this.recordDamage(this.entry, category, {
      kind: "normal",
      actor,
      enemy: this.scenario.enemy,
      bonuses: this.bonuses(actor, { element }),
      element,
      multiplier,
    });
  }

  protected applyDamageModifiers(input: DamageCalculation) {
    const duringBreak = this.battleTime < (this.stanceRecoveryAt ?? 0);
    input.breakMultiplier = duringBreak
      ? (this.scenario.enemy.stance?.damageMultiplier ?? 1)
      : 1;
    input.pursuitStacks =
      duringBreak && input.kind !== "ex" ? this.breakPursuit : 0;
    return duringBreak;
  }

  private recordDamage(
    entry: TimelineEntry,
    category: string,
    input: DamageInput,
    actionCategory?: Action["category"],
  ): void {
    const calculation = input as DamageCalculation;
    const duringBreak = this.applyDamageModifiers(calculation);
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
      if (this.entryIndex !== undefined)
        this.recorder?.hit(this.entryIndex, input);
      entry.damageEvents.push(event);
      this.damageEvents.push(event);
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
    this.recorder?.change(
      this.entryIndex,
      this.battleTime,
      `刻印 ${elementNames[element]}`,
      previous,
      previous + amount,
    );
    this.marks[element] += amount;
    if (element === "light" && previous === 0 && amount > 0)
      this.startCooldown("effect", lightOverlimitCooldown);
    if (this.entry && amount !== 0)
      this.entry.marks[element] = (this.entry.marks[element] ?? 0) + amount;
  }

  private triggerKiboSkills(member: Member): void {
    if (member.disabledKibo) return;
    const { actor, skills } = member.kibo;
    for (const skill of skills) {
      if (this.ready(actor, skill)) this.cast(member, actor, skill);
    }
  }

  protected baseBonuses(
    actor: Actor,
    element?: DamageElement,
    keys?: readonly BonusKey[],
  ): DamageBonuses {
    const bonuses: DamageBonuses = keys ? {} : { ...actor.bonuses };
    if (keys) {
      for (const key of keys) bonuses[key] = actor.bonuses?.[key] ?? 0;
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
    return bonuses;
  }

  protected bonusQuery(actor: Actor, options: BonusOptions) {
    return {
      element: options.element,
      category: options.category,
      periodic: options.periodic,
      excludeBuff: options.excludeBuff,
      actorId: actorKey(actor),
      broken: this.isEnemyBroken,
      damageOverTime: this.time <= this.damageOverTimeUntil,
    };
  }

  protected bonuses(
    actor: Actor,
    options: BonusOptions = {},
    keys?: readonly BonusKey[],
  ): DamageBonuses {
    const bonuses = this.baseBonuses(actor, options.element, keys);
    const intrinsic = actor.combatBonuses?.(this, actor);
    if (intrinsic) addBattleBonuses(bonuses, intrinsic, 1, keys);
    const elapsed = this.battleTime;
    const query = this.bonusQuery(actor, options);
    for (const buff of this.buffs.values()) {
      if (buff.expiresAt > elapsed && buffApplies(buff, query)) {
        if (!keys) this.recorder?.apply(bonuses, buff);
        addBattleBonuses(bonuses, buff.bonuses ?? {}, buff.stacks, keys);
      }
    }
    return bonuses;
  }
}
