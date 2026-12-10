import type { AnimaId, AnimaStage } from "./anima.ts";
import type { Combat } from "./combat.ts";
import type { DamageCalculation } from "./damage.ts";
import type { EquipmentId } from "./equipment.ts";
import type { StatSource } from "./stats.ts";
import type { SimulationTrace } from "./validation.ts";

const markElementNames = {
  fire: "火",
  wind: "風",
  earth: "地",
  wood: "木",
  ice: "氷",
  water: "水",
  lightning: "雷",
  light: "光",
  dark: "闇",
};
export const elementNames = { ...markElementNames, neutral: "無" };
export type Element = keyof typeof markElementNames;
export type DamageElement = keyof typeof elementNames;
export const elements = Object.keys(markElementNames) as Element[];
export type Marks = Partial<Record<Element, number>>;

export type MarkGrant = Marks | "repeatLast";

export type Bonuses = {
  attackRate?: number;
  flatAttack?: number;
  criticalRate?: number;
  criticalDamageBonus?: number;
  defenseRate?: number;
  exStrength?: number;
  exStrengthRate?: number;
  exCriticalRate?: number;
  damageBonus?: number;
  elementDamageBonus?: number;
  exDamageBonus?: number;
  breakEfficiency?: number;
  breakTaken?: number;
  defensePenetration?: number;
  defenseReduction?: number;
  damageTaken?: number;
  elementDamageTaken?: number;
  chargeRecovery?: number;
  cooldownReduction?: number;
  resonanceCooldownReduction?: number;
};

export type Actor = {
  id: string;
  name: string;
  level: number;
  baseAttack: number;
  baseDefense?: number;
  defense?: number;
  baseHp?: number;
  maxHp?: number;
  baseExStrength?: number;
  breakValue?: number;
  flatAttack?: number;
  chargePerSecond?: { active: number; reserve: number };
  elementBonuses?: Partial<Record<DamageElement, number>>;
  actionBonuses?: Partial<Record<NonNullable<Action["category"]>, number>>;
  bonuses?: Bonuses;
  combatBonuses?: (combat: Combat, actor: Actor) => Bonuses;
  onCast?: (combat: Combat, actor: Actor, action: Action) => void;
  onDamage?: Effect;
  onOverlimitDamage?: (combat: Combat, actor: Actor, element: Element) => void;
  onConsumeMarks?: Effect;
  onBreak?: Effect;
};

export type Enemy = {
  level: number;
  defense: number;
  affinity?: Partial<Record<DamageElement, number>>;
  stance?: {
    max: number;
    breakDuration: number;
    breakEndDuration?: number;
    damageMultiplier: number;
    recoveryDelay?: number;
    recoveryPerSecond?: number;
    jointAttackPoints?: readonly number[];
    breakToughness?: number;
  };
};

export type Effect = (combat: Combat, actor: Actor) => void;

export function combineEffects<Args extends unknown[]>(
  first?: (...args: Args) => void,
  next?: (...args: Args) => void,
): ((...args: Args) => void) | undefined {
  if (!first || !next) return first ?? next;
  return (...args) => {
    first(...args);
    next(...args);
  };
}

export type Cooldown = { id: string; duration: number; maxCharges?: number };

export type Hit = {
  at: number;
  element: DamageElement;
  multiplier: number;
  scalesWithDefense?: boolean;
  breakMultiplier?: number;
  breakMultiplierPerMark?: number;
  breakMultiplierOnConsume?: number;
  minimumMarks?: number;
  overlimitHitsPerMark?: boolean;
  charge?: number;
  consumes?: Marks | ((marks: Readonly<Marks>) => Marks);
  refundsMarks?: Marks;
  grantsMarks?: MarkGrant;
  grantsMarksOnConsume?: Marks;
  selfBuff?: Omit<Buff, "target">;
  partyBuff?: Omit<Buff, "target">;
  onConsumeMarks?: Effect;
  onHit?: Effect;
};

export const jointAttackCategory = "スターリンク攻撃";

export type ActionTiming =
  | { category: "星極スキル"; battleClockPause: number }
  | {
      category?:
        | "通常攻撃"
        | "チャージ攻撃"
        | "星響スキル"
        | "星閃スキル"
        | typeof jointAttackCategory
        | "スキル"
        | "特殊スキル";
      battleClockPause?: never;
    };

export type Action = ActionTiming & {
  id: string;
  name: string;
  effectDuration?: number;
  transitionReference?: number;
  cooldown?: number;
  maxCharges?: number;
  sharedCooldown?: Cooldown;
  chargeCost?: number;
  holdForBreak?: boolean;
  inputRequirement?: (combat: Combat, actor: Actor) => string | undefined;
  heldMarkAlternatives?: Marks;
  hits?:
    | readonly Hit[]
    | ((combat: Combat, actor: Actor, inputAt: number) => readonly Hit[]);
  hitsAfterEnd?: readonly Hit[];
  grantsMarks?: Marks | ((combat: Combat, actor: Actor) => Marks);
  grantsMarksOnEnd?: MarkGrant;
  partyBuffsOnStart?: (combat: Combat, actor: Actor) => readonly PartyBuff[];
  partyBuffOnEnd?: Omit<Buff, "target">;
  onStart?: Effect;
  onEnd?: Effect;
};

export const partyTarget = "party";

export type Buff = {
  id: string;
  target: string;
  duration: number;
  duringBreak?: boolean;
  duringDamageOverTime?: boolean;
  bonuses?: Bonuses;
  elements?: readonly DamageElement[];
  category?: Action["category"];
  directOnly?: boolean;
  maxStacks?: number;
  onDamage?: Effect;
};

export type PartyBuff = Omit<Buff, "target">;

export type MarkRequest = {
  at: number;
  missing: Marks;
  consumed: number;
  attack?: Action;
  plannedActions?: readonly Action[];
  actorId?: string;
  phase?: "start" | number | `afterEnd/${number}`;
  occurrence: number;
  pendingOrder?: number;
};

export type PlannedAction = Action | ((combat: Combat) => Action | Action[]);
export type Rotation = (
  combat: Combat,
  member: Member,
  missingMarks?: Readonly<Marks>,
) => readonly PlannedAction[];

export type Character = {
  actor: Actor;
  ultimate?: Extract<Action, { category: "星極スキル" }>;
  starBlessings?: StatSource;
  elements: readonly DamageElement[];
  onBattleStart?: Effect;
  normalAttack: PlannedAction;
  resonance?: PlannedAction;
  chargedAttack?: PlannedAction;
  jointAttack?: Pick<Hit, "element" | "multiplier" | "breakMultiplier">;
  onEntry?: Action;
  onExit?: Action;
  blocksSwitch?: (combat: Combat) => boolean;
  protectsFollowUp?: (previous: Action, next: Action) => boolean;
  wantsReentry?: (combat: Combat, member: Member) => boolean;
  kiboTrigger?: PlannedAction;
  rotation: Rotation;
  supportRotations?: (
    combat: Combat,
    member: Member,
  ) => readonly { rotation: readonly PlannedAction[]; effect?: string }[];
  pursuitFollowUp?: Action;
  wantsFieldTime?: (combat: Combat, member: Member) => boolean;
};

type KiboSupportPlan = {
  special?: "whenActive" | "requestFieldTime";
  triggerSkill?: boolean;
};

export type Kibo = {
  actor: Actor;
  elements?: readonly Element[];
  special: Action;
  resonanceInputAfterSpecial?: Readonly<Partial<Record<string, number>>>;
  skills: readonly Action[];
  jointAttack?: {
    name: string;
    hit: Pick<Hit, "element" | "multiplier" | "breakMultiplier">;
  };
  onBattleStart?: Effect;
  onEntry?: Effect;
  onMarkGained?: (combat: Combat, actor: Actor, element: Element) => void;
  planSupport?: (combat: Combat, member: Member) => KiboSupportPlan;
};

export type Member = {
  character: Character;
  characterStage?: number;
  isMain: boolean;
  kibo: Kibo;
  anima: AnimaId;
  animaStage: AnimaStage;
  equipment: EquipmentId;
  disabledEquipment?: true;
  disabledAnima?: true;
  disabledKibo?: true;
  equipmentAffixes?: Readonly<Partial<Record<number, number>>>;
};

export type Scenario = {
  members: readonly Member[];
  enemy: Enemy;
  duration: number;
  windCharge: { held: number; consumed: number };
};

export type TimelineEntry = {
  at: number;
  actor: Actor;
  memberId: string;
  action: string;
  category?: Action["category"];
  damage: number;
  damageEvents: DamageEvent[];
  marks: Marks;
};

export type DamageEvent = {
  at: number;
  actor: Actor;
  category: string;
  actionCategory?: Action["category"];
  damage: number;
  duringBreak: boolean;
  calculation: DamageCalculation;
};

export type BreakWindow = { start: number; end: number };

export type Result = {
  trace?: SimulationTrace;
  branchSearch?: { evaluatedCandidates: number; limitReached: boolean };
  totalDamage: number;
  damagePerSecond: number;
  timeline: readonly TimelineEntry[];
  damageEvents: readonly DamageEvent[];
  breakWindows: readonly BreakWindow[];
  stanceDamageByActor: ReadonlyMap<Actor, number>;
  jointAttackStanceDamageByKibo: ReadonlyMap<Actor, number>;
};
