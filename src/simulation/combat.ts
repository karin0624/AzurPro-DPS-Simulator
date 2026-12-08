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
import { actionHits, firstHitTime, lastHitTime } from "./hits.ts";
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
  run: () => void;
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
) {
  const defaultAt = time + second;
  const delay =
    member.kibo.resonanceInputAfterSpecial?.[member.character.actor.id];
  if (
    delay === undefined ||
    typeof nextInput !== "object" ||
    nextInput.category !== "星響スキル"
  )
    return { resumeAt: defaultAt, skill, attack };
  const resonance = Math.max(skill, time + Math.round(delay * second));
  return {
    resumeAt: Math.min(defaultAt, resonance),
    skill: Math.max(skill, defaultAt),
    attack: Math.max(attack, defaultAt),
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

export function actionDuration(action: Action, hits: readonly Hit[]): number {
  return hits.length ? lastHitTime(hits) : (action.effectDuration ?? 0);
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
) {
  const reference = Math.min(
    duration,
    action.transitionReference ?? (hits.length ? firstHitTime(hits) : duration),
  );
  return {
    skill: Math.round(skillInputDelay(reference, duration) * second),
    attack: Math.round(attackInputDelay(reference, duration) * second),
  };
}

function actionHitWindow(combat: Combat, actor: Actor, action: Action) {
  const hits = actionHits(combat, actor, action);
  const end = Math.round(actionDuration(action, hits) * second);
  const afterEnd = action.hitsAfterEnd ?? [];
  return {
    first: Math.min(
      Math.round(firstHitTime(hits) * second),
      end + Math.round(firstHitTime(afterEnd) * second),
    ),
    last: end + Math.round(lastHitTime(afterEnd) * second),
  };
}

export class Combat {
  readonly timeline: TimelineEntry[] = [];
  readonly members: readonly Member[];
  readonly main: Member;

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
  private entry?: TimelineEntry;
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

  constructor(scenario: Scenario) {
    this.scenario = scenario;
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
    for (const { character, kibo } of this.members) {
      character.onBattleStart?.(this, character.actor);
      kibo.onBattleStart?.(this, kibo.actor);
    }
    if (this.members.some(({ character }) => character.actor.chargePerSecond)) {
      this.scheduleEvery(1, () => {
        for (const member of this.members) {
          const { actor } = member.character;
          const recovery =
            this.active === member
              ? actor.chargePerSecond?.active
              : actor.chargePerSecond?.reserve;
          if (recovery) this.gainCharge(actor, recovery);
        }
      });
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
    if (member && animaMatchesRole(member.anima, actor)) {
      return { id: member.anima, stage: member.animaStage };
    }
  }

  equipmentFor(actor: Actor): EquipmentId | undefined {
    return this.characterMembers.get(actor)?.equipment;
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

  reduceActionCooldown(actor: Actor, action: Action, duration: number): void {
    for (const { id } of actionCooldowns(actor, action))
      this.reduceCooldown(id, duration);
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
      : this.battleClock.elapsedAfterAction(at, action, impact);
    return (
      Number.isFinite(first) &&
      elapsed <
        (end === undefined
          ? this.brokenUntil
          : (clock ?? this.battleClock).elapsedAt(end)) &&
      impact <=
        (deadline ??
          clock?.deadline ??
          this.battleClock.deadlineAfterAction(at, action))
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
    if (!this.ready(kibo.actor, kibo.special)) return false;
    if (
      !ultimate ||
      !this.hasBreakBonus ||
      clock.elapsedAt(at) >= end ||
      !this.ready(actor, ultimate)
    )
      return true;
    const { first, last } = actionHitWindow(this, actor, ultimate);
    const fitsAfter = (delay: number) => {
      const start = Math.max(at + delay, skillInput);
      const impact = start + last;
      return (
        Number.isFinite(first) &&
        clock.elapsedAfterAction(start, ultimate, impact) < end &&
        impact <= clock.deadlineAfterAction(start, ultimate)
      );
    };
    return !fitsAfter(0) || fitsAfter(second);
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
      clock.applyAction(at, before);
      const hits = actionHits(this, actor, before);
      const delays = actionInputDelays(
        before,
        hits,
        actionDuration(before, hits),
      );
      at += usesSkillInput(preceding[index + 1] ?? action)
        ? delays.skill
        : delays.attack;
    }
    const { first, last } = actionHitWindow(this, actor, action);
    return (
      at < clock.deadline &&
      Number.isFinite(first) &&
      clock.elapsedAfterAction(at, action, at + last) <
        this.battleClock.elapsedAt(end) &&
      at + last <= clock.deadlineAfterAction(at, action)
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
      this.battleClock.elapsedAfterAction(at, action, at + last) <
        this.battleClock.elapsedAt(at) + stance.breakDuration &&
      at + last <= this.battleClock.deadlineAfterAction(at, action)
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
    if (!kibo?.jointAttack || nextPoint !== points.length - 1)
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
    this.log(
      member.character.actor,
      member.character.actor.id,
      previous ? "交代" : "出場",
    );
    member.kibo.onEntry?.(this, member.kibo.actor);
    enterWithEquipment(this, member.character.actor, member.equipment);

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
    this.cast(member, member.character.actor, action, true);
    this.advanceTo(this.time);
  }

  startKiboSpecial(member: Member, nextInput?: PlannedAction): number {
    const { actor, special } = member.kibo;
    if (this.time >= this.actionDeadline || !this.ready(actor, special))
      return this.time;
    this.cast(member, actor, special);
    const timing = kiboSpecialInput(
      member,
      nextInput,
      this.time,
      this.skillInputAt,
      this.attackInputAt,
    );
    this.skillInputAt = timing.skill;
    this.attackInputAt = timing.attack;
    this.resonanceInputAt = timing.resonance ?? this.resonanceInputAt;
    this.resumeAfterSpecial = timing.resumeAt;
    this.advanceTo(this.time);
    return timing.resumeAt;
  }

  perform(
    member: Member,
    actor: Actor,
    plannedAction: PlannedAction,
    nextInput?: PlannedAction,
  ): void {
    if (this.time >= this.actionDeadline) return;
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
      const durationMs = this.cast(member, actor, action, isCharacter);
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

  result(): Result {
    const totalDamage = this.timeline.reduce(
      (total, entry) => total + entry.damage,
      0,
    );
    const elapsedDamage = (event: DamageEvent): DamageEvent => ({
      ...event,
      at: this.battleClock.elapsedAt(event.at),
    });
    return {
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
    return (this.cooldowns[scope].get(cooldown.id) ?? 0) <= at;
  }

  private startCooldown(scope: CooldownScope, cooldown: Cooldown): void {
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
    const entry = this.entry;
    const run = () => effect(this);
    const runEvent = entry ? () => this.attribute(entry, run) : run;
    for (const offset of typeof times === "number" ? [times] : times) {
      const at = this.time + Math.round(offset * second);
      this.queueEvent({ at, order, run: runEvent, marks, hit });
    }
  }

  scheduleEvery(interval: number, effect: (combat: Combat) => void): void {
    const order = this.nextEventOrder++;
    const step = Math.round(interval * second);
    const entry = this.entry;
    const run = () => {
      if (entry) this.attribute(entry, () => effect(this));
      else effect(this);
      this.queueEvent({ at: this.time + step, order, run });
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
      event.run();
    }
    this.time = end;
    if (this.time >= this.resumeAfterSpecial) this.resumeAfterSpecial = 0;
  }

  private cast(
    member: Member,
    actor: Actor,
    action: Action,
    triggerKibo = false,
  ): number {
    this.battleClock.applyAction(this.time, action);
    const entry = this.log(
      actor,
      member.character.actor.id,
      action.name,
      action.category,
    );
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
    const { onEnd, hitsAfterEnd, grantsMarksOnEnd, partyBuffOnEnd } = action;
    const duration = actionDuration(action, hits);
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
    if (actor === this.active?.character.actor) {
      this.resonanceInputAt = undefined;
      const delays = actionInputDelays(action, hits, duration);
      this.skillInputAt = this.time + delays.skill;
      this.attackInputAt = this.time + delays.attack;
    }
    this.attribute(entry, () => {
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
          () => {
            this.hit(hit);
            if (triggersKibo && this.active === member)
              this.triggerKiboSkills(member);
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
          () => {
            this.grantMarks(grantsMarksOnEnd);
            onEnd?.(this, actor);
            if (partyBuffOnEnd)
              this.buff({ ...partyBuffOnEnd, target: partyTarget });
          },
          grantsMarksOnEnd ? { grantsMarks: grantsMarksOnEnd } : undefined,
        );
      }
      for (const hit of hitsAfterEnd ?? []) {
        const at = (durationMs + Math.round(hit.at * second)) / second;
        this.schedule(
          at,
          () => this.hit(hit),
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

  private attribute<T>(entry: TimelineEntry, run: () => T): T {
    const previous = this.entry;
    this.entry = entry;
    try {
      return run();
    } finally {
      this.entry = previous;
    }
  }

  hit(hit: Omit<Hit, "at">): void {
    const entry = this.entry;
    if (entry) this.damageStance(entry, this.applyHit(entry, hit));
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
          this.schedule(intervalTimes(1, 1, 6), () =>
            this.recordOverlimitDamage(entry, element, 0.1 * count, snapshot),
          );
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

  private damageStance(entry: TimelineEntry, damage: number): void {
    const { stance } = this.scenario.enemy;
    if (
      !stance ||
      damage <= 0 ||
      this.battleTime < (this.stanceRecoveryAt ?? 0)
    )
      return;

    this.stanceRemaining =
      this.stanceRemaining === 0 ? stance.max : this.recoveredStance(stance);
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
    if (!this.hasBreakBonus || !main.kibo.jointAttack) return;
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
      const delay = actionInputDelays(
        onEntry,
        hits,
        actionDuration(onEntry, hits),
      );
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
      this.battleClock.elapsedAfterAction(start, action, start + last) <
      this.battleClock.elapsedAfterAction(start, action, breakAt) + duration;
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
        this.battleClock.deadlineAfterAction(delayedAt, action)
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
      this.log(entry.actor, entry.memberId, "ブレイク");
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

  nextJointAttack(): JointAttackInput | undefined {
    const stance = this.scenario.enemy.stance;
    if (!this.pendingJoint || !stance) return;
    const points = stance.jointAttackPoints;
    const point = points?.[this.nextJointAttackPoint];
    if (
      !points ||
      point === undefined ||
      this.recoveredStance(stance) > point * stance.max
    ) {
      return;
    }
    const member = this.active ?? this.main;
    const { actor, jointAttack } = member.kibo;
    if (!jointAttack) return;
    const readyAt = this.jointCooldownEnd(actor);
    if (this.nextJointAttackPoint === points.length - 1) {
      const { reachedAt } = this.pendingJoint;
      const immediateAt =
        this.heldFinalJoint?.immediateAt ?? Math.max(this.time, readyAt);
      const plan = this.finalJointPlan(stance, reachedAt, point, immediateAt);
      if (plan && (plan.pressAt > this.time || member !== this.main)) {
        return {
          member: this.main,
          readyAt: plan.pressAt,
          handoff: plan,
        };
      }
    }
    return { member, readyAt };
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
    const entry = this.log(
      actor,
      member.character.actor.id,
      name,
      jointAttackCategory,
    );
    const breakDamage = this.attribute(entry, () => this.applyHit(entry, hit));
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
    }
  }

  private triggerKiboSkills(member: Member): void {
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
