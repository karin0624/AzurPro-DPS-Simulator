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
  name: string;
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
  "hana-no-mai": {
    name: "花ノ舞",
    role: "onslaught",
    rarity: 5,
    attack: 650,
    hp: 3600,
    bonus: { exStrength: 270 },
    summary: "EX会心率・EX強度",
  },
  "momohana-no-ofuda": {
    name: "桃花の御札",
    role: "onslaught",
    rarity: 4,
    attack: 445,
    hp: 2520,
    bonus: { attackRate: 0.168 },
    summary: "風属性ダメージ",
  },
  "gekka-no-higi": {
    name: "月下の秘儀",
    role: "onslaught",
    rarity: 5,
    attack: 650,
    hp: 3600,
    bonus: { criticalDamageBonus: 0.5 },
    summary: "通常攻撃の会心率・会心ダメージ",
  },
  dream: {
    name: "千朔の夢",
    role: "amplification",
    rarity: 5,
    attack: 635,
    hp: 3492,
    bonus: { exStrength: 270 },
    summary: "闇属性の命中で味方の攻撃力アップ",
  },
  "future-star": {
    name: "未来のスター",
    role: "amplification",
    rarity: 4,
    attack: 477,
    hp: 2808,
    hpRate: 0.225,
    summary: "星響スキルで味方の攻撃力アップ",
  },
  "bousou-kikanchou": {
    name: "暴走機関鳶",
    role: "amplification",
    rarity: 4,
    attack: 492,
    hp: 2592,
    bonus: { exStrength: 205 },
    summary: "火の刻印獲得で味方のEX強度アップ",
  },
  "hikou-kunren": {
    name: "飛行訓練",
    role: "amplification",
    rarity: 4,
    attack: 492,
    hp: 2592,
    bonus: { exStrength: 205 },
    summary: "チャージ攻撃で味方の雷属性ダメージアップ",
  },
  rebirth: {
    name: "新生",
    role: "support",
    rarity: 5,
    attack: 620,
    hp: 3708,
    hpRate: 0.3,
    summary: "風・木の刻印とチャージ攻撃で味方の攻撃力アップ",
  },
  itakunai: {
    name: "痛くな～い♪",
    role: "support",
    rarity: 4,
    attack: 477,
    hp: 2700,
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
    animaOptions[id].role === characterRoles[actor.id]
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
  if (anima?.id !== "hana-no-mai") return;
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
  if (anima?.id === "rebirth" && (element === "wind" || element === "wood")) {
    combat.buff({ id: markForRebirth, target: actor.id, duration: 6 });
  }
  if (
    anima?.id === "bousou-kikanchou" &&
    element === "fire" &&
    combat.active?.character.actor === actor
  ) {
    combat.buff({
      id: anima.id,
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
  switch (anima?.id) {
    case "hana-no-mai":
      if (action.category === "星響スキル" || action.category === "星極スキル")
        gainFlowerDance(combat, actor, 3);
      break;
    case "gekka-no-higi":
      if (action.category === "通常攻撃") {
        combat.buff({
          id: anima.id,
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
    case "future-star":
      if (action.category === "星響スキル") {
        combat.buff({
          id: anima.id,
          target: partyTarget,
          duration: 15,
          maxStacks: 2,
          bonuses: {
            attackRate: [0.054, 0.0675, 0.081, 0.0945, 0.108][anima.stage],
          },
        });
      }
      break;
    case "rebirth":
      if (
        action.category === "チャージ攻撃" &&
        combat.hasBuff(markForRebirth, actor.id)
      ) {
        combat.buff({
          id: anima.id,
          target: partyTarget,
          duration: 20,
          bonuses: {
            attackRate: [0.18, 0.225, 0.27, 0.315, 0.36][anima.stage],
          },
        });
      }
      break;
    case "under-blue-skies":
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
    case "energy-refill":
      if (starflash === "entry") {
        combat.buff({
          id: anima.id,
          target: actor.id,
          duration: 6,
          category: "チャージ攻撃",
          bonuses: { breakEfficiency: animaRankBonus(0.18, anima.stage) },
        });
      }
      break;
    case "knowledge-is-power":
      if (action.category === "チャージ攻撃") {
        combat.buff({
          id: anima.id,
          target: actor.id,
          duration: 10,
          bonuses: { breakEfficiency: animaRankBonus(0.12, anima.stage) },
        });
      }
      break;
    case "call-of-the-spirits":
      if (starflash === "exit") {
        combat.healParty(actor, action.category);
        combat.buff({
          id: anima.id,
          target: partyTarget,
          duration: 24,
          bonuses: { attackRate: animaRankBonus(0.13, anima.stage) },
        });
      }
      break;
    case "a-basketful-of-herbs":
      if (action.category === "星響スキル") {
        combat.healParty(actor, action.category);
        combat.buff({
          id: anima.id,
          target: partyTarget,
          duration: 15,
          bonuses: { criticalDamageBonus: animaRankBonus(0.12, anima.stage) },
        });
      }
      break;
    case "secrets-of-kung-fu":
      if (action.category === "星響スキル" && combat.countMarks("earth") >= 2) {
        combat.buff({
          id: anima.id,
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
    anima?.id === "wishes-take-wing-at-night" &&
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
  if (anima?.id === "in-training") {
    if (element === "earth") {
      combat.buff({
        id: `${anima.id}/光`,
        target: actor.id,
        duration: 5,
        elements: ["light"],
        bonuses: { elementDamageBonus: animaRankBonus(0.25, anima.stage) },
      });
    }
    if (element === "light") {
      combat.buff({
        id: `${anima.id}/チャージ攻撃`,
        target: actor.id,
        duration: 5,
        category: "チャージ攻撃",
        bonuses: { damageBonus: animaRankBonus(0.2, anima.stage) },
      });
    }
  }
  if (
    element === "dark" &&
    anima?.id === "dream" &&
    combat.tryEffectCooldown({ id: `${actor.id}/${anima.id}`, duration: 2.8 })
  ) {
    combat.buff({
      id: anima.id,
      target: partyTarget,
      duration: 20,
      maxStacks: 5,
      bonuses: { attackRate: [0.044, 0.055, 0.066, 0.077, 0.088][anima.stage] },
    });
  }
  if (
    anima?.id === "hikou-kunren" &&
    category === "チャージ攻撃" &&
    combat.countMarks("lightning") >= 2
  ) {
    combat.buff({
      id: anima.id,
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
  switch (anima?.id) {
    case "hana-no-mai":
      combat.buff({
        id: anima.id,
        target: actor.id,
        duration: 8,
        bonuses: { exStrengthRate: [0.2, 0.25, 0.3, 0.35, 0.4][anima.stage] },
      });
      break;
    case "gekka-no-higi":
      if (element === "fire") {
        combat.buff({
          id: `${anima.id} 会心率`,
          target: actor.id,
          duration: 20,
          category: "通常攻撃",
          bonuses: {
            criticalRate: [0.1, 0.125, 0.15, 0.175, 0.2][anima.stage],
          },
        });
      }
      break;
    case "momohana-no-ofuda":
      if (element === "wind") {
        combat.buff({
          id: anima.id,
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
  if (anima?.id === "jade-torrent" && criticalRate > 0) {
    combat.buff(
      {
        id: anima.id,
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
    anima?.id === "clean-every-corner" &&
    (element === "lightning" || element === "dark")
  ) {
    if (category === "チャージ攻撃") {
      combat.buff({
        id: anima.id,
        target: actor.id,
        duration: 24,
        bonuses: { breakEfficiency: animaRankBonus(0.09, anima.stage) },
      });
    }
    if (category === "星極スキル") {
      combat.buff({
        id: anima.id,
        target: partyTarget,
        duration: 24,
        bonuses: { criticalRate: animaRankBonus(0.12, anima.stage) },
      });
    }
  }
  if (
    anima?.id === "under-blue-skies" &&
    element === "wind" &&
    combat.buffStacks(imposingPresence, actor.id) === 2
  ) {
    combat.removeBuff(imposingPresence, actor.id);
    combat.buff({
      id: anima.id,
      target: partyTarget,
      duration: 24,
      bonuses: { attackRate: animaRankBonus(0.1, anima.stage) },
    });
  }
  if (element !== "water" && element !== "wood") return;
  if (anima?.id === "energy-refill") {
    combat.buff({
      id: anima.id,
      target: partyTarget,
      duration: 24,
      category: "チャージ攻撃",
      bonuses: { damageBonus: animaRankBonus(0.14, anima.stage) },
    });
  }
  if (anima?.id === "time-for-a-nibble" && category === "チャージ攻撃") {
    combat.buff({
      id: anima.id,
      target: actor.id,
      duration: 12,
      bonuses: { breakEfficiency: animaRankBonus(0.15, anima.stage) },
    });
  }
}

export function breakAnima(combat: Combat, actor: Actor): void {
  const anima = combat.animaFor(actor);
  if (anima?.id === "king-of-destruction") {
    combat.buff({
      id: anima.id,
      target: partyTarget,
      duration: 24,
      bonuses: { attackRate: animaRankBonus(0.15, anima.stage) },
    });
  }
}

export function shieldAnima(combat: Combat, actor: Actor): void {
  const anima = combat.animaFor(actor);
  if (anima?.id === "cute-tree-climber") {
    combat.buff({
      id: anima.id,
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
  if (category !== "星極スキル" || anima?.id !== "itakunai") return;
  const attackRate = [0.1, 0.125, 0.15, 0.175, 0.2][anima.stage];
  for (const member of combat.members) {
    combat.buff({
      id: anima.id,
      target: member.character.actor.id,
      duration: 20,
      bonuses: { attackRate },
    });
  }
}
