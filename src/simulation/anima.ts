import type { Combat } from "./combat.ts";
import { characterRoles, type Role } from "./roles.ts";
import {
  type Action,
  type Actor,
  type Bonuses,
  type DamageElement,
  type Element,
  partyTarget,
} from "./types.ts";

type Anima = {
  image: string;
  role: Role;
  rarity: 4 | 5;
  attack: number;
  hp: number;
  defense?: number;
  hpRate?: number;
  defenseRate?: number;
  breakValue?: number;
  bonus?: Bonuses;
  summary: string;
};

const definitions = {
  花ノ舞: {
    image: "hana-no-mai",
    role: "onslaught",
    rarity: 5,
    attack: 650,
    hp: 3600,
    bonus: { exStrength: 270 },
    summary: "EX会心率・EX強度",
  },
  桃花の御札: {
    image: "momohana-no-ofuda",
    role: "onslaught",
    rarity: 4,
    attack: 445,
    hp: 2520,
    bonus: { attackRate: 0.168 },
    summary: "風属性ダメージ",
  },
  月下の秘儀: {
    image: "gekka-no-higi",
    role: "onslaught",
    rarity: 5,
    attack: 650,
    hp: 3600,
    bonus: { criticalDamageBonus: 0.5 },
    summary: "通常攻撃の会心率・会心ダメージ",
  },
  千朔の夢: {
    image: "dream",
    role: "amplification",
    rarity: 5,
    attack: 635,
    hp: 3492,
    bonus: { exStrength: 270 },
    summary: "闇属性の命中で味方の攻撃力アップ",
  },
  未来のスター: {
    image: "future-star",
    role: "amplification",
    rarity: 4,
    attack: 477,
    hp: 2808,
    hpRate: 0.225,
    summary: "星響スキルで味方の攻撃力アップ",
  },
  暴走機関鳶: {
    image: "bousou-kikanchou",
    role: "amplification",
    rarity: 4,
    attack: 492,
    hp: 2592,
    bonus: { exStrength: 205 },
    summary: "火の刻印獲得で味方のEX強度アップ",
  },
  飛行訓練: {
    image: "hikou-kunren",
    role: "amplification",
    rarity: 4,
    attack: 492,
    hp: 2592,
    bonus: { exStrength: 205 },
    summary: "チャージ攻撃で味方の雷属性ダメージアップ",
  },
  新生: {
    image: "rebirth",
    role: "support",
    rarity: 5,
    attack: 620,
    hp: 3708,
    hpRate: 0.3,
    summary: "風・木の刻印とチャージ攻撃で味方の攻撃力アップ",
  },
  "痛くな～い♪": {
    image: "itakunai",
    role: "support",
    rarity: 4,
    attack: 477,
    hp: 2700,
    hpRate: 0.225,
    summary: "星極スキルの回復で味方の攻撃力アップ",
  },
  夜に羽ばたく想い: {
    image: "wishes-take-wing-at-night",
    role: "burst",
    rarity: 5,
    attack: 650,
    hp: 3600,
    defense: 148,
    bonus: { attackRate: 0.24 },
    summary: "水・光の刻印でチャージ攻撃の会心率・ダメージアップ",
  },
  修行中: {
    image: "in-training",
    role: "burst",
    rarity: 5,
    attack: 650,
    hp: 3492,
    defense: 160,
    bonus: { criticalDamageBonus: 0.5 },
    summary: "地属性の命中で光属性、光属性の命中でチャージ攻撃を強化",
  },
  碧水の激浪: {
    image: "jade-torrent",
    role: "burst",
    rarity: 5,
    attack: 604,
    hp: 3420,
    defense: 152,
    bonus: { criticalDamageBonus: 0.475 },
    summary: "会心ダメージを与えるたびに自身の与ダメージアップ",
  },
  "徹底掃除！": {
    image: "clean-every-corner",
    role: "destruction",
    rarity: 5,
    attack: 635,
    hp: 3708,
    defense: 148,
    breakValue: 180,
    summary: "雷・闇の刻印消費でブレイク効率・味方の会心率アップ",
  },
  碧き空の下で: {
    image: "under-blue-skies",
    role: "destruction",
    rarity: 5,
    attack: 635,
    hp: 3708,
    defense: 148,
    breakValue: 180,
    summary: "通常攻撃でブレイク効率、風の刻印消費で味方の攻撃力アップ",
  },
  破壊大王: {
    image: "king-of-destruction",
    role: "destruction",
    rarity: 5,
    attack: 604,
    hp: 3420,
    defense: 152,
    breakValue: 171,
    summary: "ブレイクした後に味方の攻撃力アップ",
  },
  エネルギー補給: {
    image: "energy-refill",
    role: "destruction",
    rarity: 5,
    attack: 635,
    hp: 3600,
    defense: 160,
    breakValue: 180,
    summary:
      "登場型の星閃スキルでブレイク効率、水・木の刻印消費で味方のチャージ攻撃を強化",
  },
  チシキは力なり: {
    image: "knowledge-is-power",
    role: "destruction",
    rarity: 4,
    attack: 477,
    hp: 2592,
    defense: 133,
    breakValue: 135,
    summary: "チャージ攻撃でブレイク効率アップ",
  },
  はむはむするの: {
    image: "time-for-a-nibble",
    role: "destruction",
    rarity: 4,
    attack: 477,
    hp: 2808,
    defense: 108,
    breakValue: 135,
    summary: "チャージ攻撃で水・木の刻印を消費するとブレイク効率アップ",
  },
  霊の呼び声: {
    image: "call-of-the-spirits",
    role: "support",
    rarity: 5,
    attack: 635,
    hp: 3708,
    defense: 148,
    hpRate: 0.3,
    summary: "持続型の星閃スキルで味方を回復・攻撃力アップ",
  },
  籠いっぱいの薬草: {
    image: "a-basketful-of-herbs",
    role: "support",
    rarity: 4,
    attack: 477,
    hp: 2808,
    defense: 108,
    hpRate: 0.225,
    summary: "星響スキルで味方を回復・会心ダメージアップ",
  },
  星の意志: {
    image: "will-of-the-stars",
    role: "amplification",
    rarity: 4,
    attack: 475,
    hp: 2412,
    defense: 100,
    bonus: { attackRate: 0.168 },
    summary: "出場中の刻印獲得で星極チャージ回復",
  },
  カンフーの極意: {
    image: "secrets-of-kung-fu",
    role: "amplification",
    rarity: 4,
    attack: 492,
    hp: 2700,
    defense: 108,
    hpRate: 0.225,
    summary: "地の刻印と星響スキルで味方の攻撃力アップ",
  },
  かわいい木登り: {
    image: "cute-tree-climber",
    role: "support",
    rarity: 4,
    attack: 492,
    hp: 2700,
    defense: 108,
    defenseRate: 0.18,
    summary: "出場中のシールド獲得で味方の攻撃力アップ",
  },
} satisfies Record<string, Anima>;

export type AnimaName = keyof typeof definitions;
export const animaOptions: Record<AnimaName, Anima> = definitions;
export const animaStages = [0, 1, 2, 3, 4] as const;
export type AnimaStage = (typeof animaStages)[number];

export function defaultAnimaStage(name: AnimaName): AnimaStage {
  return animaOptions[name].rarity === 4 ? 4 : 0;
}

export function animaMatchesRole(name: AnimaName, actor: Actor): boolean {
  return (
    Object.hasOwn(animaOptions, name) &&
    animaOptions[name].role === characterRoles[actor.id]
  );
}

const markForRebirth = "風または木の刻印獲得";
const imposingPresence = "威勢";

function animaRankBonus(base: number, stage: AnimaStage): number {
  return base * (1 + stage / 4);
}

export function gainFlowerDance(
  combat: Combat,
  actor: Actor,
  stacks = 1,
): void {
  const anima = combat.animaFor(actor);
  if (anima?.name !== "花ノ舞") return;
  const exCriticalRate = [0.065, 0.0813, 0.0975, 0.1138, 0.13][anima.stage];
  combat.buff(
    {
      id: "花舞",
      target: actor.id,
      duration: 4,
      maxStacks: 3,
      bonuses: { exCriticalRate },
    },
    stacks,
  );
}

export function trackAnimaMarks(
  combat: Combat,
  actor: Actor,
  element: Element,
): void {
  const anima = combat.animaFor(actor);
  if (anima?.name === "新生" && (element === "wind" || element === "wood")) {
    combat.buff({ id: markForRebirth, target: actor.id, duration: 6 });
  }
  if (
    anima?.name === "暴走機関鳶" &&
    element === "fire" &&
    combat.active?.character.actor === actor
  ) {
    combat.buff({
      id: anima.name,
      target: partyTarget,
      duration: 24,
      bonuses: {
        exStrengthRate: [0.07, 0.0875, 0.105, 0.1225, 0.14][anima.stage],
      },
    });
  }
}

export function gainAnimaCharge(combat: Combat, actor: Actor): void {
  const anima = combat.animaFor(actor);
  if (anima?.name === "星の意志")
    combat.gainFixedCharge(actor, animaRankBonus(1.6, anima.stage));
}

export function castAnima(
  combat: Combat,
  actor: Actor,
  action: Action,
  starflash?: "entry" | "exit",
): void {
  const anima = combat.animaFor(actor);
  switch (anima?.name) {
    case "花ノ舞":
      if (action.category === "星響スキル" || action.category === "星極スキル")
        gainFlowerDance(combat, actor, 3);
      break;
    case "月下の秘儀":
      if (action.category === "通常攻撃") {
        combat.buff({
          id: anima.name,
          target: actor.id,
          duration: 5,
          maxStacks: 5,
          category: "通常攻撃",
          bonuses: {
            criticalDamageBonus: [0.06, 0.075, 0.09, 0.105, 0.12][anima.stage],
          },
        });
      }
      break;
    case "未来のスター":
      if (action.category === "星響スキル") {
        combat.buff({
          id: "未来のスター",
          target: partyTarget,
          duration: 15,
          maxStacks: 2,
          bonuses: {
            attackRate: [0.054, 0.0675, 0.081, 0.0945, 0.108][anima.stage],
          },
        });
      }
      break;
    case "新生":
      if (
        action.category === "チャージ攻撃" &&
        combat.hasBuff(markForRebirth, actor.id)
      ) {
        combat.buff({
          id: "新生",
          target: partyTarget,
          duration: 20,
          bonuses: {
            attackRate: [0.18, 0.225, 0.27, 0.315, 0.36][anima.stage],
          },
        });
      }
      break;
    case "碧き空の下で":
      if (action.category === "通常攻撃") {
        combat.buff({
          id: imposingPresence,
          target: actor.id,
          duration: 3,
          maxStacks: 2,
          bonuses: { breakEfficiency: animaRankBonus(0.1, anima.stage) },
        });
      }
      break;
    case "エネルギー補給":
      if (starflash === "entry") {
        combat.buff({
          id: anima.name,
          target: actor.id,
          duration: 6,
          category: "チャージ攻撃",
          bonuses: { breakEfficiency: animaRankBonus(0.18, anima.stage) },
        });
      }
      break;
    case "チシキは力なり":
      if (action.category === "チャージ攻撃") {
        combat.buff({
          id: anima.name,
          target: actor.id,
          duration: 10,
          bonuses: { breakEfficiency: animaRankBonus(0.12, anima.stage) },
        });
      }
      break;
    case "霊の呼び声":
      if (starflash === "exit") {
        combat.healParty(actor, action.category);
        combat.buff({
          id: anima.name,
          target: partyTarget,
          duration: 24,
          bonuses: { attackRate: animaRankBonus(0.13, anima.stage) },
        });
      }
      break;
    case "籠いっぱいの薬草":
      if (action.category === "星響スキル") {
        combat.healParty(actor, action.category);
        combat.buff({
          id: anima.name,
          target: partyTarget,
          duration: 15,
          bonuses: { criticalDamageBonus: animaRankBonus(0.12, anima.stage) },
        });
      }
      break;
    case "カンフーの極意":
      if (action.category === "星響スキル" && combat.countMarks("earth") >= 2) {
        combat.buff({
          id: anima.name,
          target: partyTarget,
          duration: 12,
          bonuses: { attackRate: animaRankBonus(0.09, anima.stage) },
        });
      }
      break;
  }
}

export function chargedAnimaBonuses(
  combat: Combat,
  actor: Actor,
): Bonuses | undefined {
  const anima = combat.animaFor(actor);
  if (
    anima?.name === "夜に羽ばたく想い" &&
    (combat.countMarks("water") >= 2 || combat.countMarks("light") >= 2)
  ) {
    return {
      criticalRate: animaRankBonus(0.1, anima.stage),
      damageBonus: animaRankBonus(0.2, anima.stage),
    };
  }
}

export function hitAnima(
  combat: Combat,
  actor: Actor,
  element: DamageElement,
  category: Action["category"],
): void {
  const anima = combat.animaFor(actor);
  if (anima?.name === "修行中") {
    if (element === "earth") {
      combat.buff({
        id: `${anima.name}/光`,
        target: actor.id,
        duration: 5,
        elements: ["light"],
        bonuses: { elementDamageBonus: animaRankBonus(0.25, anima.stage) },
      });
    }
    if (element === "light") {
      combat.buff({
        id: `${anima.name}/チャージ攻撃`,
        target: actor.id,
        duration: 5,
        category: "チャージ攻撃",
        bonuses: { damageBonus: animaRankBonus(0.2, anima.stage) },
      });
    }
  }
  if (
    element === "dark" &&
    anima?.name === "千朔の夢" &&
    combat.tryEffectCooldown({ id: `${actor.id}/千朔の夢`, duration: 2.8 })
  ) {
    combat.buff({
      id: "千朔の夢",
      target: partyTarget,
      duration: 20,
      maxStacks: 5,
      bonuses: { attackRate: [0.044, 0.055, 0.066, 0.077, 0.088][anima.stage] },
    });
  }
  if (
    anima?.name === "飛行訓練" &&
    category === "チャージ攻撃" &&
    combat.countMarks("lightning") >= 2
  ) {
    combat.buff({
      id: anima.name,
      target: partyTarget,
      duration: 12,
      maxStacks: 5,
      elements: ["lightning"],
      bonuses: {
        elementDamageBonus: [0.028, 0.035, 0.042, 0.049, 0.056][anima.stage],
      },
    });
  }
}

export function overlimitAnima(
  combat: Combat,
  actor: Actor,
  element: DamageElement,
): void {
  const anima = combat.animaFor(actor);
  switch (anima?.name) {
    case "花ノ舞":
      combat.buff({
        id: "花ノ舞",
        target: actor.id,
        duration: 8,
        bonuses: { exStrengthRate: [0.2, 0.25, 0.3, 0.35, 0.4][anima.stage] },
      });
      break;
    case "月下の秘儀":
      if (element === "fire") {
        combat.buff({
          id: "月下の秘儀 会心率",
          target: actor.id,
          duration: 20,
          category: "通常攻撃",
          bonuses: {
            criticalRate: [0.1, 0.125, 0.15, 0.175, 0.2][anima.stage],
          },
        });
      }
      break;
    case "桃花の御札":
      if (element === "wind") {
        combat.buff({
          id: "桃花の御札",
          target: actor.id,
          duration: 12,
          elements: ["wind"],
          bonuses: {
            elementDamageBonus: [0.1, 0.125, 0.15, 0.175, 0.2][anima.stage],
          },
        });
      }
      break;
  }
}

export function criticalHitAnima(
  combat: Combat,
  actor: Actor,
  criticalRate: number,
): void {
  const anima = combat.animaFor(actor);
  if (anima?.name === "碧水の激浪" && criticalRate > 0) {
    combat.buff(
      {
        id: anima.name,
        target: actor.id,
        duration: 15,
        maxStacks: 3,
        bonuses: { damageBonus: animaRankBonus(0.05, anima.stage) },
      },
      Math.min(1, criticalRate),
    );
  }
}

export function consumeAnimaMark(
  combat: Combat,
  actor: Actor,
  element: Element,
  category: Action["category"],
): void {
  const anima = combat.animaFor(actor);
  if (
    anima?.name === "徹底掃除！" &&
    (element === "lightning" || element === "dark")
  ) {
    if (category === "チャージ攻撃") {
      combat.buff({
        id: anima.name,
        target: actor.id,
        duration: 24,
        bonuses: { breakEfficiency: animaRankBonus(0.09, anima.stage) },
      });
    }
    if (category === "星極スキル") {
      combat.buff({
        id: anima.name,
        target: partyTarget,
        duration: 24,
        bonuses: { criticalRate: animaRankBonus(0.12, anima.stage) },
      });
    }
  }
  if (
    anima?.name === "碧き空の下で" &&
    element === "wind" &&
    combat.buffStacks(imposingPresence, actor.id) === 2
  ) {
    combat.removeBuff(imposingPresence, actor.id);
    combat.buff({
      id: anima.name,
      target: partyTarget,
      duration: 24,
      bonuses: { attackRate: animaRankBonus(0.1, anima.stage) },
    });
  }
  if (element !== "water" && element !== "wood") return;
  if (anima?.name === "エネルギー補給") {
    combat.buff({
      id: anima.name,
      target: partyTarget,
      duration: 24,
      category: "チャージ攻撃",
      bonuses: { damageBonus: animaRankBonus(0.14, anima.stage) },
    });
  }
  if (anima?.name === "はむはむするの" && category === "チャージ攻撃") {
    combat.buff({
      id: anima.name,
      target: actor.id,
      duration: 12,
      bonuses: { breakEfficiency: animaRankBonus(0.15, anima.stage) },
    });
  }
}

export function breakAnima(combat: Combat, actor: Actor): void {
  const anima = combat.animaFor(actor);
  if (anima?.name === "破壊大王") {
    combat.buff({
      id: anima.name,
      target: partyTarget,
      duration: 24,
      bonuses: { attackRate: animaRankBonus(0.15, anima.stage) },
    });
  }
}

export function shieldAnima(combat: Combat, actor: Actor): void {
  const anima = combat.animaFor(actor);
  if (anima?.name === "かわいい木登り") {
    combat.buff({
      id: anima.name,
      target: partyTarget,
      duration: 20,
      bonuses: { attackRate: animaRankBonus(0.1, anima.stage) },
    });
  }
}

export function healAnima(
  combat: Combat,
  actor: Actor,
  category: Action["category"],
): void {
  const anima = combat.animaFor(actor);
  if (category !== "星極スキル" || anima?.name !== "痛くな～い♪") return;
  const attackRate = [0.1, 0.125, 0.15, 0.175, 0.2][anima.stage];
  for (const member of combat.members) {
    combat.buff({
      id: anima.name,
      target: member.character.actor.id,
      duration: 20,
      bonuses: { attackRate },
    });
  }
}
