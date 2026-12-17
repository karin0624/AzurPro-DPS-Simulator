import { actorKey } from "./characters/identity.ts";
import type { Combat } from "./combat.ts";
import { characterRoles, type Role } from "./roles.ts";
import {
  type Action,
  type Actor,
  type Bonuses,
  type Cooldown,
  type DamageElement,
  type Element,
  elements,
  type Marks,
  type PartyBuff,
  partyTarget,
} from "./types.ts";

type Anima = {
  name: string;
  role: Role;
  rarity: 4 | 5;
  attack: number;
  hp: number;
  defense: number;
  hpRate?: number;
  defenseRate?: number;
  breakValue?: number;
  bonus?: Bonuses;
  summary: string;
};

/** @see [Anima stats](../../docs/specs/mechanics.md#比較に使う条件) */
const definitions = {
  "hana-no-mai": {
    name: "花ノ舞",
    role: "onslaught",
    rarity: 5,
    attack: 650,
    hp: 3600,
    defense: 148,
    bonus: { exStrength: 270 },
    summary: "EX会心率・EX強度",
  },
  "momohana-no-ofuda": {
    name: "桃花の御札",
    role: "onslaught",
    rarity: 4,
    attack: 445,
    hp: 2520,
    defense: 112,
    bonus: { attackRate: 0.168 },
    summary: "風属性ダメージ",
  },
  "gekka-no-higi": {
    name: "月下の秘儀",
    role: "onslaught",
    rarity: 5,
    attack: 650,
    hp: 3600,
    defense: 148,
    bonus: { criticalDamageBonus: 0.5 },
    summary: "通常攻撃の会心率・会心ダメージ",
  },
  dream: {
    name: "千朔の夢",
    role: "amplification",
    rarity: 5,
    attack: 635,
    hp: 3492,
    defense: 173,
    bonus: { exStrength: 270 },
    summary: "闇属性の命中で味方の攻撃力アップ",
  },
  "future-star": {
    name: "未来のスター",
    role: "amplification",
    rarity: 4,
    attack: 477,
    hp: 2808,
    defense: 108,
    hpRate: 0.225,
    summary: "星響スキルで味方の攻撃力アップ",
  },
  "bousou-kikanchou": {
    name: "暴走機関鳶",
    role: "amplification",
    rarity: 4,
    attack: 492,
    hp: 2592,
    defense: 120,
    bonus: { exStrength: 205 },
    summary: "火の刻印獲得で味方のEX強度アップ",
  },
  "hikou-kunren": {
    name: "飛行訓練",
    role: "amplification",
    rarity: 4,
    attack: 492,
    hp: 2592,
    defense: 120,
    bonus: { exStrength: 205 },
    summary: "チャージ攻撃で味方の雷属性ダメージアップ",
  },
  rebirth: {
    name: "新生",
    role: "support",
    rarity: 5,
    attack: 620,
    hp: 3708,
    defense: 160,
    hpRate: 0.3,
    summary: "風・木の刻印とチャージ攻撃で味方の攻撃力アップ",
  },
  itakunai: {
    name: "痛くな～い♪",
    role: "support",
    rarity: 4,
    attack: 477,
    hp: 2700,
    defense: 120,
    hpRate: 0.225,
    summary: "星極スキルの回復で味方の攻撃力アップ",
  },
  "wishes-take-wing-at-night": {
    name: "夜に羽ばたく想い",
    role: "burst",
    rarity: 5,
    attack: 650,
    hp: 3600,
    defense: 148,
    bonus: { attackRate: 0.24 },
    summary: "水・光の刻印でチャージ攻撃の会心率・ダメージアップ",
  },
  "in-training": {
    name: "修行中",
    role: "burst",
    rarity: 5,
    attack: 650,
    hp: 3492,
    defense: 160,
    bonus: { criticalDamageBonus: 0.5 },
    summary: "地属性の命中で光属性、光属性の命中でチャージ攻撃を強化",
  },
  "jade-torrent": {
    name: "碧水の激浪",
    role: "burst",
    rarity: 5,
    attack: 604,
    hp: 3420,
    defense: 152,
    bonus: { criticalDamageBonus: 0.475 },
    summary: "会心ダメージを与えるたびに自身の与ダメージアップ",
  },
  "clean-every-corner": {
    name: "徹底掃除！",
    role: "destruction",
    rarity: 5,
    attack: 635,
    hp: 3708,
    defense: 148,
    breakValue: 180,
    summary: "雷・闇の刻印消費でブレイク効率・味方の会心率アップ",
  },
  "under-blue-skies": {
    name: "碧き空の下で",
    role: "destruction",
    rarity: 5,
    attack: 635,
    hp: 3708,
    defense: 148,
    breakValue: 180,
    summary: "通常攻撃でブレイク効率、風の刻印消費で味方の攻撃力アップ",
  },
  "king-of-destruction": {
    name: "破壊大王",
    role: "destruction",
    rarity: 5,
    attack: 604,
    hp: 3420,
    defense: 152,
    breakValue: 171,
    summary: "ブレイクした後に味方の攻撃力アップ",
  },
  "energy-refill": {
    name: "エネルギー補給",
    role: "destruction",
    rarity: 5,
    attack: 635,
    hp: 3600,
    defense: 160,
    breakValue: 180,
    summary:
      "登場型の星閃スキルでブレイク効率、水・木の刻印消費で味方のチャージ攻撃を強化",
  },
  "knowledge-is-power": {
    name: "チシキは力なり",
    role: "destruction",
    rarity: 4,
    attack: 477,
    hp: 2592,
    defense: 133,
    breakValue: 135,
    summary: "チャージ攻撃でブレイク効率アップ",
  },
  "time-for-a-nibble": {
    name: "はむはむするの",
    role: "destruction",
    rarity: 4,
    attack: 477,
    hp: 2808,
    defense: 108,
    breakValue: 135,
    summary: "チャージ攻撃で水・木の刻印を消費するとブレイク効率アップ",
  },
  "call-of-the-spirits": {
    name: "霊の呼び声",
    role: "support",
    rarity: 5,
    attack: 635,
    hp: 3708,
    defense: 148,
    hpRate: 0.3,
    summary: "持続型の星閃スキルで味方を回復・攻撃力アップ",
  },
  "a-basketful-of-herbs": {
    name: "籠いっぱいの薬草",
    role: "support",
    rarity: 4,
    attack: 477,
    hp: 2808,
    defense: 108,
    hpRate: 0.225,
    summary: "星響スキルで味方を回復・会心ダメージアップ",
  },
  "will-of-the-stars": {
    name: "星の意志",
    role: "amplification",
    rarity: 4,
    attack: 475,
    hp: 2412,
    defense: 100,
    bonus: { attackRate: 0.168 },
    summary: "出場中の刻印獲得で星極チャージ回復",
  },
  "secrets-of-kung-fu": {
    name: "カンフーの極意",
    role: "amplification",
    rarity: 4,
    attack: 492,
    hp: 2700,
    defense: 108,
    hpRate: 0.225,
    summary: "地の刻印と星響スキルで味方の攻撃力アップ",
  },
  "cute-tree-climber": {
    name: "かわいい木登り",
    role: "support",
    rarity: 4,
    attack: 492,
    hp: 2700,
    defense: 108,
    defenseRate: 0.18,
    summary: "出場中のシールド獲得で味方の攻撃力アップ",
  },
  "spiritshadow-slash": {
    name: "妖影斬り",
    role: "burst",
    rarity: 5,
    attack: 650,
    hp: 3600,
    defense: 148,
    bonus: { criticalDamageBonus: 0.5 },
    summary:
      "闇の刻印とチャージ攻撃・星響スキル・星極スキルで会心率・会心ダメージアップ",
  },
  "kitchen-secrets": {
    name: "キッチンの秘密",
    role: "onslaught",
    rarity: 5,
    attack: 650,
    hp: 3600,
    defense: 148,
    bonus: { exStrength: 270 },
    summary: "星響スキルでEX強度アップ",
  },
  "the-wind-speaks-of-wishes": {
    name: "風が語る願い",
    role: "onslaught",
    rarity: 4,
    attack: 492,
    hp: 2592,
    defense: 120,
    bonus: { exStrength: 205 },
    summary: "チャージ攻撃でEXダメージ強度アップ",
  },
  "hunter-s-code": {
    name: "狩りの心得",
    role: "onslaught",
    rarity: 4,
    attack: 492,
    hp: 2700,
    defense: 108,
    bonus: { exStrength: 205 },
    summary: "火・風属性のEXダメージで火属性ダメージアップ",
  },
  "sweet-time": {
    name: "スイーツタイム",
    role: "amplification",
    rarity: 4,
    attack: 492,
    hp: 2592,
    defense: 120,
    bonus: { attackRate: 0.18 },
    summary:
      "ガード成功後の風の刻印獲得で味方の攻撃力アップ（計算では発動しない）",
  },
} satisfies Record<string, Anima>;

export type AnimaId = keyof typeof definitions;
export const animaOptions: Record<AnimaId, Anima> = definitions;
export const animaStages = [0, 1, 2, 3, 4] as const;
export type AnimaStage = (typeof animaStages)[number];

export function defaultAnimaStage(id: AnimaId): AnimaStage {
  return animaOptions[id].rarity === 4 ? 4 : 0;
}

export function animaMatchesRole(id: AnimaId, actor: Actor): boolean {
  return (
    Object.hasOwn(animaOptions, id) &&
    animaOptions[id].role === characterRoles[actorKey(actor)]
  );
}

const markForRebirth = "風または木の刻印獲得";
const imposingPresence = "威勢";
/** @see [Spiritshadow Slash](../../docs/specs/mechanics.md#比較に使う条件) */
const sharpBladeStacks: Partial<
  Record<NonNullable<Action["category"]>, number>
> = {
  チャージ攻撃: 1,
  星響スキル: 2,
  星極スキル: 3,
};

function animaRankBonus(base: number, stage: AnimaStage): number {
  return base * (1 + stage / 4);
}

type EquippedAnima = NonNullable<ReturnType<Combat["animaFor"]>>;

type AnimaEffect = {
  buff: PartyBuff;
  target?: "self" | "party";
  stacks?: number;
  markAlternatives?: Marks;
  requiresBuff?: {
    id: string;
    stacks?: number;
    consume?: boolean;
  };
  requiresField?: boolean;
  cooldown?: Cooldown;
};

function flowerDance(stage: AnimaStage, stacks: number): AnimaEffect {
  return {
    target: "self",
    stacks,
    buff: {
      id: "花舞",
      duration: 4,
      maxStacks: 3,
      bonuses: { exCriticalRate: [0.065, 0.0813, 0.0975, 0.1138, 0.13][stage] },
    },
  };
}

function markGainEffect(anima: EquippedAnima): AnimaEffect | undefined {
  if (anima.id === "rebirth") {
    return {
      target: "self",
      markAlternatives: { wind: 1, wood: 1 },
      buff: { id: markForRebirth, duration: 6 },
    };
  }
  if (anima.id === "bousou-kikanchou") {
    return {
      requiresField: true,
      markAlternatives: { fire: 1 },
      buff: {
        id: anima.id,
        duration: 24,
        bonuses: {
          exStrengthRate: [0.07, 0.0875, 0.105, 0.1225, 0.14][anima.stage],
        },
      },
    };
  }
}

/** @see [Anima skills](../../docs/specs/mechanics.md#比較に使う条件) */
function animaCastEffect(
  { id, stage }: EquippedAnima,
  category: Action["category"],
  starflash?: "entry" | "exit",
): AnimaEffect | undefined {
  switch (id) {
    case "kitchen-secrets":
      if (category === "星響スキル") {
        return {
          target: "self",
          buff: {
            id,
            duration: 20,
            maxStacks: 3,
            bonuses: {
              exStrengthRate: [0.075, 0.0938, 0.1125, 0.1313, 0.15][stage],
            },
          },
        };
      }
      break;
    case "the-wind-speaks-of-wishes":
      if (category === "チャージ攻撃") {
        return {
          target: "self",
          buff: {
            id,
            duration: 6,
            maxStacks: 4,
            bonuses: { exStrengthRate: animaRankBonus(0.03, stage) },
          },
        };
      }
      break;
    case "hana-no-mai":
      if (category === "星響スキル" || category === "星極スキル")
        return flowerDance(stage, 3);
      break;
    case "gekka-no-higi":
      if (category === "通常攻撃") {
        return {
          target: "self",
          buff: {
            id,
            duration: 5,
            maxStacks: 5,
            category,
            bonuses: {
              criticalDamageBonus: [0.06, 0.075, 0.09, 0.105, 0.12][stage],
            },
          },
        };
      }
      break;
    case "future-star":
      if (category === "星響スキル") {
        return {
          buff: {
            id,
            duration: 15,
            maxStacks: 2,
            bonuses: {
              attackRate: [0.054, 0.0675, 0.081, 0.0945, 0.108][stage],
            },
          },
        };
      }
      break;
    case "rebirth":
      if (category === "チャージ攻撃") {
        return {
          requiresBuff: { id: markForRebirth },
          buff: {
            id,
            duration: 20,
            bonuses: { attackRate: [0.18, 0.225, 0.27, 0.315, 0.36][stage] },
          },
        };
      }
      break;
    case "under-blue-skies":
      if (category === "通常攻撃") {
        return {
          target: "self",
          buff: {
            id: imposingPresence,
            duration: 3,
            maxStacks: 2,
            bonuses: { breakEfficiency: animaRankBonus(0.1, stage) },
          },
        };
      }
      break;
    case "energy-refill":
      if (starflash === "entry") {
        return {
          target: "self",
          buff: {
            id,
            duration: 6,
            category: "チャージ攻撃",
            bonuses: { breakEfficiency: animaRankBonus(0.18, stage) },
          },
        };
      }
      break;
    case "knowledge-is-power":
      if (category === "チャージ攻撃") {
        return {
          target: "self",
          buff: {
            id,
            duration: 10,
            bonuses: { breakEfficiency: animaRankBonus(0.12, stage) },
          },
        };
      }
      break;
    case "call-of-the-spirits":
      if (starflash === "exit") {
        return {
          buff: {
            id,
            duration: 24,
            bonuses: { attackRate: animaRankBonus(0.13, stage) },
          },
        };
      }
      break;
    case "a-basketful-of-herbs":
      if (category === "星響スキル") {
        return {
          buff: {
            id,
            duration: 15,
            bonuses: { criticalDamageBonus: animaRankBonus(0.12, stage) },
          },
        };
      }
      break;
    case "secrets-of-kung-fu":
      if (category === "星響スキル") {
        return {
          markAlternatives: { earth: 2 },
          buff: {
            id,
            duration: 12,
            bonuses: { attackRate: animaRankBonus(0.09, stage) },
          },
        };
      }
      break;
  }
}

/** @see [Anima skills](../../docs/specs/mechanics.md#比較に使う条件) */
function animaHitEffect(
  actor: Actor,
  { id, stage }: EquippedAnima,
  element: DamageElement,
  category: Action["category"],
): AnimaEffect | undefined {
  if (id === "spiritshadow-slash" && category) {
    const stacks = sharpBladeStacks[category];
    if (!stacks) return;
    return {
      target: "self",
      markAlternatives: { dark: 2 },
      cooldown: { id: `${actorKey(actor)}/${id}/${category}`, duration: 3 },
      stacks,
      buff: {
        id: "鋭刃",
        duration: 12,
        maxStacks: 4,
        bonuses: {
          criticalRate: animaRankBonus(0.05, stage),
          criticalDamageBonus: animaRankBonus(0.14, stage),
        },
      },
    };
  }
  if (id === "in-training" && element === "earth") {
    return {
      target: "self",
      buff: {
        id: `${id}/光`,
        duration: 5,
        elements: ["light"],
        bonuses: { elementDamageBonus: animaRankBonus(0.25, stage) },
      },
    };
  }
  if (id === "in-training" && element === "light") {
    return {
      target: "self",
      buff: {
        id: `${id}/チャージ攻撃`,
        duration: 5,
        category: "チャージ攻撃",
        bonuses: { damageBonus: animaRankBonus(0.2, stage) },
      },
    };
  }
  if (id === "dream" && element === "dark") {
    return {
      cooldown: { id: `${actorKey(actor)}/${id}`, duration: 2.8 },
      buff: {
        id,
        duration: 20,
        maxStacks: 5,
        bonuses: { attackRate: [0.044, 0.055, 0.066, 0.077, 0.088][stage] },
      },
    };
  }
  if (id === "hikou-kunren" && category === "チャージ攻撃") {
    return {
      markAlternatives: { lightning: 2 },
      buff: {
        id,
        duration: 12,
        maxStacks: 5,
        elements: ["lightning"],
        bonuses: {
          elementDamageBonus: [0.028, 0.035, 0.042, 0.049, 0.056][stage],
        },
      },
    };
  }
}

/** @see [Anima skills](../../docs/specs/mechanics.md#比較に使う条件) */
function animaOverlimitEffect(
  { id, stage }: EquippedAnima,
  element: DamageElement,
): AnimaEffect | undefined {
  switch (id) {
    case "hunter-s-code":
      if (element === "fire" || element === "wind") {
        return {
          target: "self",
          buff: {
            id,
            duration: 16,
            elements: ["fire"],
            bonuses: { elementDamageBonus: animaRankBonus(0.15, stage) },
          },
        };
      }
      break;
    case "hana-no-mai":
      return {
        target: "self",
        buff: {
          id,
          duration: 8,
          bonuses: { exStrengthRate: [0.2, 0.25, 0.3, 0.35, 0.4][stage] },
        },
      };
    case "gekka-no-higi":
      if (element === "fire") {
        return {
          target: "self",
          buff: {
            id: `${id} 会心率`,
            duration: 20,
            category: "通常攻撃",
            bonuses: { criticalRate: [0.1, 0.125, 0.15, 0.175, 0.2][stage] },
          },
        };
      }
      break;
    case "momohana-no-ofuda":
      if (element === "wind") {
        return {
          target: "self",
          buff: {
            id,
            duration: 12,
            elements: ["wind"],
            bonuses: {
              elementDamageBonus: [0.1, 0.125, 0.15, 0.175, 0.2][stage],
            },
          },
        };
      }
      break;
  }
}

function animaCriticalEffect({
  id,
  stage,
}: EquippedAnima): AnimaEffect | undefined {
  if (id === "jade-torrent") {
    return {
      target: "self",
      buff: {
        id,
        duration: 15,
        maxStacks: 3,
        bonuses: { damageBonus: animaRankBonus(0.05, stage) },
      },
    };
  }
}

function animaConsumeMarkEffect(
  { id, stage }: EquippedAnima,
  category: Action["category"],
): AnimaEffect | undefined {
  switch (id) {
    case "clean-every-corner":
      if (category === "チャージ攻撃" || category === "星極スキル") {
        return {
          target: category === "チャージ攻撃" ? "self" : "party",
          markAlternatives: { lightning: 1, dark: 1 },
          buff: {
            id,
            duration: 24,
            bonuses:
              category === "チャージ攻撃"
                ? { breakEfficiency: animaRankBonus(0.09, stage) }
                : { criticalRate: animaRankBonus(0.12, stage) },
          },
        };
      }
      break;
    case "under-blue-skies":
      return {
        markAlternatives: { wind: 1 },
        requiresBuff: {
          id: imposingPresence,
          stacks: 2,
          consume: true,
        },
        buff: {
          id,
          duration: 24,
          bonuses: { attackRate: animaRankBonus(0.1, stage) },
        },
      };
    case "energy-refill":
      return {
        markAlternatives: { water: 1, wood: 1 },
        buff: {
          id,
          duration: 24,
          category: "チャージ攻撃",
          bonuses: { damageBonus: animaRankBonus(0.14, stage) },
        },
      };
    case "time-for-a-nibble":
      if (category === "チャージ攻撃") {
        return {
          target: "self",
          markAlternatives: { water: 1, wood: 1 },
          buff: {
            id,
            duration: 12,
            bonuses: { breakEfficiency: animaRankBonus(0.15, stage) },
          },
        };
      }
      break;
  }
}

function animaBreakEffect({
  id,
  stage,
}: EquippedAnima): AnimaEffect | undefined {
  if (id === "king-of-destruction") {
    return {
      buff: {
        id,
        duration: 24,
        bonuses: { attackRate: animaRankBonus(0.15, stage) },
      },
    };
  }
}

function applyAnimaEffect(
  combat: Combat,
  actor: Actor,
  { buff, target, stacks, requiresBuff, requiresField, cooldown }: AnimaEffect,
): void {
  if (requiresField && combat.active?.character.actor !== actor) return;
  if (requiresBuff) {
    if (
      combat.buffStacks(requiresBuff.id, actorKey(actor)) <
      (requiresBuff.stacks ?? 1)
    )
      return;
    if (requiresBuff.consume)
      combat.removeBuff(requiresBuff.id, actorKey(actor));
  }
  if (cooldown && !combat.tryEffectCooldown(cooldown)) return;
  combat.buff(
    { ...buff, target: target === "self" ? actorKey(actor) : partyTarget },
    stacks,
  );
}

function holdsAnimaMarks(combat: Combat, marks: Marks | undefined): boolean {
  return (
    !marks ||
    elements.some(
      (element) => combat.countMarks(element) >= (marks[element] ?? Infinity),
    )
  );
}

export function gainFlowerDance(
  combat: Combat,
  actor: Actor,
  stacks = 1,
): void {
  const anima = combat.animaFor(actor);
  if (anima?.id === "hana-no-mai")
    applyAnimaEffect(combat, actor, flowerDance(anima.stage, stacks));
}

export function trackAnimaMarks(
  combat: Combat,
  actor: Actor,
  element: Element,
): void {
  const anima = combat.animaFor(actor);
  const effect = anima && markGainEffect(anima);
  if (effect?.markAlternatives?.[element])
    applyAnimaEffect(combat, actor, effect);
}

export function gainAnimaCharge(combat: Combat, actor: Actor): void {
  const anima = combat.animaFor(actor);
  if (anima?.id === "will-of-the-stars")
    combat.gainFixedCharge(actor, animaRankBonus(1.6, anima.stage));
}

export function castAnima(
  combat: Combat,
  actor: Actor,
  action: Action,
  starflash?: "entry" | "exit",
): void {
  const anima = combat.animaFor(actor);
  if (!anima) return;
  if (
    (anima.id === "a-basketful-of-herbs" && action.category === "星響スキル") ||
    (anima.id === "call-of-the-spirits" && starflash === "exit")
  )
    combat.healParty(actor, action.category);
  const effect = animaCastEffect(anima, action.category, starflash);
  if (effect && holdsAnimaMarks(combat, effect.markAlternatives))
    applyAnimaEffect(combat, actor, effect);
}

export function chargedAnimaBonuses(
  combat: Combat,
  actor: Actor,
): Bonuses | undefined {
  const anima = combat.animaFor(actor);
  if (
    anima?.id === "wishes-take-wing-at-night" &&
    holdsAnimaMarks(combat, { water: 2, light: 2 })
  )
    return {
      criticalRate: animaRankBonus(0.1, anima.stage),
      damageBonus: animaRankBonus(0.2, anima.stage),
    };
}

export function hitAnima(
  combat: Combat,
  actor: Actor,
  element: DamageElement,
  category: Action["category"],
): void {
  const anima = combat.animaFor(actor);
  const effect = anima && animaHitEffect(actor, anima, element, category);
  if (effect && holdsAnimaMarks(combat, effect.markAlternatives))
    applyAnimaEffect(combat, actor, effect);
}

export function overlimitAnima(
  combat: Combat,
  actor: Actor,
  element: DamageElement,
): void {
  const anima = combat.animaFor(actor);
  const effect = anima && animaOverlimitEffect(anima, element);
  if (effect) applyAnimaEffect(combat, actor, effect);
}

export function criticalHitAnima(
  combat: Combat,
  actor: Actor,
  criticalRate: number,
): void {
  const anima = combat.animaFor(actor);
  const effect = anima && animaCriticalEffect(anima);
  if (effect && criticalRate > 0)
    applyAnimaEffect(combat, actor, {
      ...effect,
      stacks: Math.min(1, criticalRate),
    });
}

export function consumeAnimaMark(
  combat: Combat,
  actor: Actor,
  element: Element,
  category: Action["category"],
): void {
  const anima = combat.animaFor(actor);
  const effect = anima && animaConsumeMarkEffect(anima, category);
  if (effect?.markAlternatives?.[element])
    applyAnimaEffect(combat, actor, effect);
}

export function breakAnima(combat: Combat, actor: Actor): void {
  const anima = combat.animaFor(actor);
  const effect = anima && animaBreakEffect(anima);
  if (effect) applyAnimaEffect(combat, actor, effect);
}

export function shieldAnima(combat: Combat, actor: Actor): void {
  const anima = combat.animaFor(actor);
  if (
    anima?.id === "cute-tree-climber" &&
    combat.active?.character.actor === actor
  )
    combat.buff({
      id: anima.id,
      target: partyTarget,
      duration: 20,
      bonuses: { attackRate: animaRankBonus(0.1, anima.stage) },
    });
}

export function healAnima(
  combat: Combat,
  actor: Actor,
  category: Action["category"],
): void {
  const anima = combat.animaFor(actor);
  if (category !== "星極スキル" || anima?.id !== "itakunai") return;
  for (const { character } of combat.members)
    combat.buff({
      id: anima.id,
      target: actorKey(character.actor),
      duration: 20,
      bonuses: { attackRate: [0.1, 0.125, 0.15, 0.175, 0.2][anima.stage] },
    });
}
