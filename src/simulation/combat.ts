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
  criticalHitWithEquipment,
  type EquipmentId,
  enterWithEquipment,
  hitWithEquipment,
  overlimitWithEquipment,
} from "./equipment.ts";
import { actionHits, firstHitTime, lastHitTime } from "./hits.ts";
import { addBonuses } from "./stats.ts";
import {
  attackInputDelay,
  BattleClock,
  intervalTimes,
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
  partyBuff?: PartyBuff;
};
type Stance = NonNullable<Scenario["enemy"]["stance"]>;
type CooldownScope = "action" | "effect";
type ActiveBuff = Buff & { expiresAt: number; stacks: number };
type FieldBuff = {
  effect: Omit<Buff, "target">;
  expiresAt: number;
  linger: number;
};

export const second = 1_000;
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
const lightOverlimitCooldown: Cooldown = {
  id: "light-overlimit",
  duration: 5,
};

function actionCooldowns(actor: Actor, action: Action): Cooldown[] {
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
  private finalPointAt?: number;
  private heldFinalJoint?: {
    immediateAt: number;
    pressAt: number;
    entry: TimelineEntry;
    action: Action;
  };
  private mainFollowUps: readonly PlannedAction[] = [];
  private finalJointRotation?: readonly PlannedAction[];
  private resumeAfterSpecial = 0;
  private pendingJoint?: { readyAt: number; entry: TimelineEntry };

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

  buff(effect: Buff, count = 1): number {
    const key = `${effect.target}:${effect.id}`;
    const stacks = this.buffStacks(effect.id, effect.target);
    if (count === 0) return stacks;
    const activeStacks = Math.min(stacks + count, effect.maxStacks ?? 1);
    this.buffs.set(key, {
      ...effect,
      stacks: activeStacks,
      expiresAt: this.time + effect.duration * second,
    });
    return activeStacks;
  }

  buffStacks(id: string, target: string): number {
    const buff = this.buffs.get(`${target}:${id}`);
    return buff && buff.expiresAt > this.time ? buff.stacks : 0;
  }

  removeBuff(id: string, target: string): void {
    this.buffs.delete(`${target}:${id}`);
  }

  hasBuff(id: string, target = partyTarget, at = this.time): boolean {
    return (this.buffs.get(`${target}:${id}`)?.expiresAt ?? 0) > at;
  }

  hasPartyBuffAt({ id, maxStacks = 1 }: PartyBuff, at: number): boolean {
    const active = this.buffs.get(`${partyTarget}:${id}`);
    let expires = active?.expiresAt ?? 0;
    let stacks = active?.stacks ?? 0;
    for (const event of this.events) {
      if (event.at >= at) break;
      const buff = event.partyBuff;
      if (buff?.id !== id) continue;
      stacks = Math.min(
        (event.at < expires ? stacks : 0) + 1,
        buff.maxStacks ?? 1,
      );
      expires = event.at + buff.duration * second;
    }
    return at < expires && stacks >= maxStacks;
  }

  buffOnField(effect: Omit<Buff, "target">, linger = 0): void {
    const expiresAt = this.time + effect.duration * second;
    this.fieldBuffs.set(effect.id, { effect, expiresAt, linger });
    if (this.active) {
      this.buff({
        ...effect,
        target: this.active.character.actor.id,
        duration: effect.duration + linger,
      });
    }
  }

  countMarks(element: Element): number {
    return this.marks[element];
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
    const equipment = this.equipmentFor(actor);
    if (equipment !== "jihi-no-hikari") return;
    for (const member of this.members) {
      this.buff({
        id: equipment,
        target: member.character.actor.id,
        duration: 30,
        bonuses: { attackRate: 0.15 },
      });
    }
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

  ready(actor: Actor, action: Action): boolean {
    return (
      actionCooldowns(actor, action).every((cooldown) =>
        this.cooldownReady("action", cooldown),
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
    return this.time < this.brokenUntil;
  }

  get pursuitStacks(): number {
    const { stance } = this.scenario.enemy;
    if (
      (this.stanceRecoveryAt !== undefined &&
        this.time >= this.stanceRecoveryAt) ||
      (stance &&
        this.stanceRemaining > 0 &&
        this.stanceRemaining < stance.max &&
        this.recoveredStance(stance) === stance.max)
    )
      return 0;
    return this.breakPursuit;
  }

  get breakTimeRemaining(): number {
    return this.hasBreakBonus
      ? Math.max(0, Math.min(this.brokenUntil, this.actionDeadline) - this.time)
      : 0;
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
    return this.actionFitsDuringBreak(actor, action, at, this.brokenUntil);
  }

  private actionFitsDuringBreak(
    actor: Actor,
    action: Action,
    at: number,
    end: number,
  ): boolean {
    const { first, last } = actionHitWindow(this, actor, action);
    return (
      Number.isFinite(first) &&
      at + last < Math.min(end, this.deadlineAfterAction(at, action))
    );
  }

  canUseMainSpecial(
    at = this.time,
    skillInput = this.inputReadyAt(),
    breakEnd = this.brokenUntil,
  ): boolean {
    const {
      character: { actor, ultimate },
      kibo,
    } = this.main;
    if (!this.ready(kibo.actor, kibo.special)) return false;
    if (
      !ultimate ||
      !this.hasBreakBonus ||
      at >= breakEnd ||
      !this.ready(actor, ultimate)
    )
      return true;
    const fitsAfter = (delay: number) =>
      this.actionFitsDuringBreak(
        actor,
        ultimate,
        Math.max(at + delay, skillInput),
        breakEnd,
      );
    return !fitsAfter(0) || fitsAfter(second);
  }

  projectBattleClock() {
    return this.battleClock.projectPauses();
  }

  private deadlineAfterAction(at: number, action: Action): number {
    return this.battleClock.deadlineAfterPause(
      at,
      Math.round((action.battleClockPause ?? 0) * second),
    );
  }

  canFinishAction(
    actor: Actor,
    action: Action,
    preceding: readonly Action[] = [],
  ): boolean {
    let at = this.time;
    if (this.active?.character.actor === actor)
      at = Math.max(at, this.inputReadyAt(preceding[0] ?? action));
    for (const [index, before] of preceding.entries()) {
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
      Number.isFinite(first) &&
      at + last <= this.deadlineAfterAction(at, action)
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
    return (
      breakIn > first &&
      last < stance.breakDuration &&
      this.time + breakIn + last <=
        this.deadlineAfterAction(this.time + breakIn, action)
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
    if (!this.cooldownReady("effect", cooldown)) return false;
    this.startCooldown("effect", cooldown);
    return true;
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

    this.mainFollowUps = [];
    this.active = member;
    this.resonanceInputAt = undefined;
    this.breaksOnEntry = this.breakWindows.length;
    this.skillInputAt = this.time;
    this.attackInputAt = this.time;
    for (const { effect, expiresAt, linger } of this.fieldBuffs.values()) {
      if (expiresAt <= this.time) continue;
      if (previous)
        this.buff({
          ...effect,
          target: previous.character.actor.id,
          duration: linger,
        });
      this.buff({
        ...effect,
        target: member.character.actor.id,
        duration: (expiresAt - this.time) / second + linger,
      });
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
    const joint = this.heldFinalJoint ?? this.pendingJoint;
    if (joint && this.scenario.enemy.stance)
      this.resolveStance(joint.entry, this.scenario.enemy.stance);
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
    if (member === this.main) this.mainFollowUps = followUps;
    this.cast(member, member.character.actor, action, true);
    this.advanceTo(this.time);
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
      const durationMs = this.cast(member, actor, action, isCharacter);
      if (action !== member.kibo.special) {
        this.advanceTo(this.time + (isCharacter ? durationMs : 0));
        continue;
      }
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
      this.waitingForFinalJoint();
      this.advanceTo(timing.resumeAt);
      this.resumeAfterSpecial = 0;
    }
  }

  wait(until = this.actionDeadline): void {
    const nextCooldown = Math.min(
      ...[...this.cooldowns.action.values()].filter((time) => time > this.time),
    );
    const nextBuffExpiry = Math.min(
      ...[...this.buffs.values()]
        .map((buff) => buff.expiresAt)
        .filter((time) => time > this.time),
    );
    const jointReadyAt = this.heldFinalJoint?.pressAt ?? 0;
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
        start: this.battleClock.elapsedAt(start),
        end: this.battleClock.elapsedAt(Math.min(end, this.actionDeadline)),
      })),
      stanceDamageByActor: this.stanceDamageByActor,
      jointAttackStanceDamageByKibo: this.jointAttackStanceDamageByKibo,
    };
  }

  private cooldownReady(scope: CooldownScope, cooldown: Cooldown): boolean {
    return (this.cooldowns[scope].get(cooldown.id) ?? 0) <= this.time;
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
    const effects: (MarkEffect & { at: number })[] = [];
    for (const { at, marks } of this.events) {
      if (at > through) break;
      if (marks) effects.push({ ...marks, at });
    }
    return effects;
  }

  schedule(
    times: number | readonly number[],
    effect: (combat: Combat) => void,
    marks?: MarkEffect,
    partyBuff?: PartyBuff,
  ): void {
    const order = this.nextEventOrder++;
    const entry = this.entry;
    const run = () => effect(this);
    const runEvent = entry ? () => this.attribute(entry, run) : run;
    for (const offset of typeof times === "number" ? [times] : times) {
      const at = this.time + Math.round(offset * second);
      this.queueEvent({ at, order, run: runEvent, marks, partyBuff });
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
  }

  private cast(
    member: Member,
    actor: Actor,
    action: Action,
    triggerKibo = false,
  ): number {
    if (action.battleClockPause)
      this.battleClock.pause(
        this.time,
        Math.round(action.battleClockPause * second),
      );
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
        const starflash =
          action === member.character.onEntry
            ? "entry"
            : action === member.character.onExit
              ? "exit"
              : undefined;
        castAnima(this, actor, action, starflash);
      }
      for (const buff of action.partyBuffsOnStart?.(this, actor) ?? [])
        this.buff({ ...buff, target: partyTarget });
      action.onStart?.(this, actor);

      let firstHit = true;
      for (const hit of hits) {
        this.schedule(
          hit.at,
          () => {
            this.hit(hit);
            if (firstHit && triggerKibo && this.active === member)
              this.triggerKiboSkills(member);
            firstHit = false;
          },
          hit.consumes || hit.grantsMarks
            ? { ...hit, actor, action }
            : undefined,
          hit.partyBuff,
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
          partyBuffOnEnd,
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
          hit.partyBuff,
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
      this.time >= this.stanceRecoveryAt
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

    const consumes =
      typeof hit.consumes === "function"
        ? hit.consumes(this.marks)
        : hit.consumes;
    if (consumes) {
      let breakMultiplierOnConsume = hit.breakMultiplierOnConsume ?? 0;
      const buildsPursuit = buildsBreakPursuit(hit);
      for (const element of elements) {
        const count = Math.min(consumes[element] ?? 0, this.marks[element]);
        if (count < (hit.minimumMarks ?? 1)) continue;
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
        if (element === "lightning") {
          this.buff({
            id: "雷嵐",
            target: actor.id,
            duration: 15,
            bonuses: { defensePenetration: 0.003 * count },
          });
        }
        if (element === "water" || element === "dark") {
          const effect = element === "water" ? "浸没" : "崩壊";
          const slot = this.resource(effect);
          this.setResource(effect, (slot + 1) % 5);
          this.buff({
            id: `${effect}/${slot}`,
            target: partyTarget,
            duration: 15,
            bonuses:
              element === "water"
                ? { defenseReduction: 0.005 * count }
                : { elementDamageTaken: 0.004 * count },
          });
        }
        if (element === "wind") {
          this.gainCharge(actor, count * this.scenario.windCharge.consumed);
        }
        if (element === "light") {
          this.fixedDamage(actor, 0.3 * count, "真ダメージ");
          this.gainCharge(actor, 0.3799);
        }
        if (element === "wood") {
          this.buff({
            id: "木のEX",
            target: partyTarget,
            duration: 15,
            bonuses: { exStrengthRate: 0.03 * count },
          });
        }
        actor.onConsumeMarks?.(this, actor);
        consumeAnimaMark(this, actor, element, entry.category);
        const equipment = this.equipmentFor(actor);
        if (equipment === "ozora-no-shirabe") {
          this.buff({
            id: equipment,
            target: actor.id,
            duration: 15,
            maxStacks: 3,
            directOnly: true,
            bonuses: { exDamageBonus: 0.08 },
          });
        }
        hit.onConsumeMarks?.(this, actor);
        const refund = hit.refundsMarks?.[element];
        if (refund && count === consumes[element])
          this.gainMarks(element, refund);
      }
    }
    if (hit.charge) this.gainHitCharge(actor, hit.charge);
    this.grantMarks(hit.grantsMarks);
    hit.onHit?.(this, actor);
    if (hit.partyBuff) this.buff({ ...hit.partyBuff, target: partyTarget });
    actor.onDamage?.(this, actor);
    this.criticalHit(actor, bonuses.criticalRate ?? 0);
    hitWithEquipment(this, actor, entry.category);
    for (const buff of this.buffs.values()) {
      if (buff.target === actor.id && buff.expiresAt > this.time)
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
    if (!stance || damage <= 0 || this.time < (this.stanceRecoveryAt ?? 0))
      return;

    this.stanceRemaining =
      this.stanceRemaining === 0 ? stance.max : this.recoveredStance(stance);
    const finalPoint = stance.jointAttackPoints?.at(-1);
    if (
      finalPoint !== undefined &&
      this.stanceRemaining > finalPoint * stance.max
    ) {
      this.finalPointAt = undefined;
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

  waitingForFinalJoint(): boolean {
    if (this.heldFinalJoint && this.scenario.enemy.stance)
      this.resolveStance(this.heldFinalJoint.entry, this.scenario.enemy.stance);
    return this.heldFinalJoint !== undefined;
  }

  get mainHasFinalJointRotation(): boolean {
    return this.finalJointRotation !== undefined;
  }

  takeFinalJointRotation(): readonly PlannedAction[] | undefined {
    const rotation = this.finalJointRotation;
    this.finalJointRotation = undefined;
    return rotation;
  }

  private nextMainAttack() {
    const main = this.main;
    const { actor, rotation } = main.character;
    const inputs = this.mainFollowUps.length
      ? this.mainFollowUps
      : rotation(this, main);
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
    activeReadyAt: number,
  ) {
    const immediateAt =
      this.heldFinalJoint?.immediateAt ?? Math.max(this.time, activeReadyAt);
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
    if (!this.mainFollowUps.length && !this.resumeAfterSpecial) {
      const immediateSpecial = this.canUseMainSpecial(
        fieldAt,
        skill,
        immediateAt + stance.breakDuration,
      );
      const delayedSpecial = this.canUseMainSpecial(
        fieldAt,
        skill,
        pressAt > fieldAt ? 0 : pressAt + stance.breakDuration,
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
    const duration = stance.breakDuration + (stance.breakEndDuration ?? 0);
    if (
      pressAt <= expires &&
      this.recoveredStance(stance, pressAt) <= point * stance.max &&
      pressAt < this.actionDeadline &&
      (pressAt < immediateAt || at + last >= immediateAt + duration) &&
      delayedAt + first >= pressAt &&
      Number.isFinite(first) &&
      delayedAt + last < pressAt + duration &&
      delayedAt < this.actionDeadline &&
      delayedAt + last <= this.deadlineAfterAction(delayedAt, action)
    )
      return { ...selected, immediateAt, pressAt };
  }

  private jointCooldownEnd(actor: Actor): number {
    return this.cooldowns.effect.get(`${actor.id}/${jointAttackCategory}`) ?? 0;
  }

  private resolveStance(entry: TimelineEntry, stance: Stance): void {
    if (this.stanceRemaining === 0) {
      this.pendingJoint = undefined;
      this.finalPointAt = undefined;
      this.heldFinalJoint = undefined;
      this.recentStanceHits.length = 0;
      this.brokenUntil = this.time + stance.breakDuration;
      this.stanceRecoveryAt = this.brokenUntil + (stance.breakEndDuration ?? 0);
      this.breakWindows.push({
        start: this.time,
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
      this.finalPointAt = undefined;
      this.heldFinalJoint = undefined;
      return;
    }

    const final = this.nextJointAttackPoint === points.length - 1;
    if (final) this.finalPointAt ??= this.time;
    const member =
      this.active ??
      this.members.find(
        ({ character }) => character.actor.id === entry.memberId,
      ) ??
      this.main;
    const { actor, jointAttack } = member.kibo;
    if (!jointAttack) return;
    const cooldown = { id: `${actor.id}/${jointAttackCategory}`, duration: 5 };
    const readyAt = this.jointCooldownEnd(actor);
    if (this.finalPointAt !== undefined) {
      const plan = this.finalJointPlan(
        stance,
        this.finalPointAt,
        point,
        readyAt,
      );
      if (plan && (plan.pressAt > this.time || member !== this.main)) {
        this.heldFinalJoint = {
          immediateAt: plan.immediateAt,
          pressAt: plan.pressAt,
          action: plan.action,
          entry,
        };
        return;
      }
      if (plan && this.heldFinalJoint) this.finalJointRotation = plan.rotation;
      this.heldFinalJoint = undefined;
    }
    if (readyAt > this.time) {
      if (this.pendingJoint?.readyAt !== readyAt) {
        const pending = { readyAt, entry };
        this.pendingJoint = pending;
        this.schedule((readyAt - this.time) / second, () => {
          if (this.pendingJoint === pending) {
            this.pendingJoint = undefined;
            this.resolveStance(entry, stance);
          }
        });
      }
      return;
    }
    this.pendingJoint = undefined;
    this.startCooldown("effect", cooldown);
    this.stanceRemaining = remaining;
    this.lastStanceHitAt = this.time;
    const joint = this.performJointAttack(member, jointAttack);
    this.nextJointAttackPoint += 1;
    if (this.nextJointAttackPoint === points.length)
      this.removeStance(
        actor,
        this.stanceRemaining,
        this.jointAttackStanceDamageByKibo,
      );
    this.resolveStance(joint, stance);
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
    const equipment = this.equipmentFor(actor);
    if (equipment === "seigetsu-no-waon") {
      this.buff({
        id: `${equipment} 防御貫通`,
        target: actor.id,
        duration: 15,
        bonuses: { defensePenetration: 0.08 },
      });
    }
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
    const duringBreak = this.time < (this.stanceRecoveryAt ?? 0);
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
    for (const buff of this.buffs.values()) {
      const forActor = buff.target === partyTarget || buff.target === actor.id;
      if (!forActor || buff.expiresAt <= this.time || buff.id === excludeBuff)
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
