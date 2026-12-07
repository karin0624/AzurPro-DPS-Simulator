import { evenHits, frameHits, intervalHits } from "./hits.ts";
import type { StatSource } from "./stats.ts";
import { framesPerSecond, intervalTimes } from "./timing.ts";
import {
  type Actor,
  type Effect,
  type Element,
  type Kibo,
  partyTarget,
} from "./types.ts";

const supportExpert = "応援上手・卓越";
const clearMind = "頭脳明晰";
const burstingSweetness = "弾ける甘さ";
const kiboSkillCooldown = { id: "kibo-skill", duration: 2 };
const clearMindFactor = {
  name: clearMind,
  description:
    "自身が敵にダメージを与えた時、敵が受ける全属性ダメージが15%増加する（10秒間）。",
};
const shrewdFactor = {
  name: "抜け目ない",
  description: "自身の防御貫通が21%上昇する。",
};
const applyClearMind: Effect = (combat) =>
  combat.buff({
    id: clearMind,
    target: partyTarget,
    duration: 10,
    bonuses: { damageTaken: 0.15 },
  });

export const maxKiboBondStats: StatSource = {
  flatAttack: 100,
  flatHp: 400,
  bonuses: { exStrength: 50 },
};

const morphore: Actor = {
  id: "morphore",
  name: "モルフォーレ",
  level: 100,
  baseAttack: 522.335,
  breakValue: 240,
  baseExStrength: 240.196,
  flatAttack: 450 + 16,
  bonuses: {
    criticalRate: 0.1806,
    exStrength: 336,
    exCriticalRate: 0.36,
    defensePenetration: 0.17 + 0.21,
  },
};

const morphoreKibo: Kibo = {
  jointAttack: {
    name: "霊蝶の舞",
    hit: { element: "wind", multiplier: 6.529, breakMultiplier: 0.1 },
  },
  actor: morphore,
  planSupport: () => ({ special: "whenActive" }),
  onEntry: (combat, actor) =>
    combat.buff({
      id: "利発でかわいい",
      target: actor.id,
      duration: 16,
      bonuses: { attackRate: 0.14 },
    }),
  special: {
    id: "special",
    name: "幻惑の風",
    category: "特殊スキル",
    cooldown: 24,
    hits: evenHits("wind", 0.4, 3.2, 8, 4.654, 0, 0.202),
    grantsMarks: { wind: 1 },
    onStart: (combat, actor) => {
      const partner = combat.members.find(
        (member) => member.kibo.actor === actor,
      )?.character;
      if (partner?.elements.includes("wind")) {
        combat.buff({
          id: "幻惑の風",
          target: partner.actor.id,
          duration: 16,
          bonuses: {
            exStrengthRate: Math.min(
              0.27,
              0.027 + (0.016 * (actor.baseExStrength ?? 0)) / 100,
            ),
          },
        });
      }
      for (const target of [actor.id, partner?.actor.id]) {
        if (target) {
          combat.buff({
            id: "活性燐粉",
            target,
            duration: 30,
            maxStacks: 6,
            bonuses: { attackRate: 0.017 },
          });
        }
      }
    },
  },
  skills: [
    {
      id: "wind-skill",
      name: "旋風陣列",
      category: "スキル",
      cooldown: 26,
      sharedCooldown: kiboSkillCooldown,
      hits: [
        ...evenHits("wind", 0.25, 1, 4, 0.245, 0, 0.007),
        ...evenHits("wind", 1.4, 4.2, 8, 0.184, 0, 0.005),
      ],
    },
    {
      id: "light-skill",
      name: "光体連射",
      category: "スキル",
      cooldown: 10,
      sharedCooldown: kiboSkillCooldown,
      hits: evenHits("light", 0.1, 0.6, 3, 0.35, 0, 0.012),
    },
  ],
};

const froglemi: Actor = {
  id: "froglemi",
  name: "フログレーミ",
  level: 100,
  baseAttack: 482.515,
  breakValue: 160,
  baseExStrength: 215.2288,
  flatAttack: 450 + 16,
  bonuses: { criticalRate: 0.1668 + 0.3375 },
  onDamage: applyClearMind,
};

const froglemiKibo: Kibo = {
  jointAttack: {
    name: "フログレーミの跳躍",
    hit: { element: "lightning", multiplier: 6.529, breakMultiplier: 0.1 },
  },
  actor: froglemi,
  planSupport: (combat) => ({
    special: combat.hasBuff(supportExpert) ? undefined : "requestFieldTime",
    triggerSkill: !combat.hasBuff(clearMind),
  }),
  special: {
    id: "special",
    name: "暴風の音域",
    category: "特殊スキル",
    cooldown: 24,
    grantsMarks: { wind: 1 },
    onStart: (combat) => {
      combat.buff({
        id: supportExpert,
        target: partyTarget,
        duration: 10,
        bonuses: { exStrengthRate: 0.05, exCriticalRate: 0.06 },
      });
      if (combat.active) {
        for (const target of [
          combat.active.character.actor.id,
          combat.active.kibo.actor.id,
        ]) {
          combat.buff({
            id: "演奏家",
            target,
            duration: 24,
            maxStacks: 2,
            bonuses: { attackRate: 0.02 },
          });
        }
      }
      combat.schedule(intervalTimes(14 / framesPerSecond, 1, 5), () => {
        for (const { character } of combat.members) {
          if (character.elements.includes("wind"))
            combat.gainCharge(character.actor, 1.6);
        }
      });
    },
  },
  skills: [
    {
      id: "wind-skill",
      name: "旋風連射",
      category: "スキル",
      cooldown: 17,
      sharedCooldown: kiboSkillCooldown,
      hits: evenHits("wind", 0.3, 4.8, 16, 0.107, 0, 0.003),
    },
    {
      id: "lightning-skill",
      name: "召雷",
      category: "スキル",
      cooldown: 4,
      sharedCooldown: kiboSkillCooldown,
      hits: evenHits("lightning", 0.15, 0.4, 2, 0.219, 0, 0.009),
    },
  ],
};

const mofline: Actor = {
  id: "mofline",
  name: "モフリーネ",
  level: 100,
  baseAttack: 407.33,
  breakValue: 160,
  baseExStrength: 260.4664,
  flatAttack: 450 + 16,
  bonuses: {
    criticalRate: 0.2479,
    exStrength: 336,
    exCriticalRate: 0.36,
    damageBonus: 0.25,
  },
};

const chargedLight = "チャージ耀星";
const impatience = 1.21;
const moflineKibo: Kibo = {
  jointAttack: {
    name: "もふもふハンマー",
    hit: { element: "light", multiplier: 6.529, breakMultiplier: 0.1 },
  },
  actor: mofline,
  planSupport: (combat, { kibo }) => ({
    special: combat.hasBuff(burstingSweetness, kibo.actor.id)
      ? undefined
      : "whenActive",
  }),
  special: {
    id: "special",
    name: "もふもふ爆弾",
    category: "特殊スキル",
    cooldown: 24,
    hits: [
      ...evenHits("light", 0.45, 0.85, 4, 0.667, 0, 0.054),
      ...evenHits("light", 1, 1.6, 4, 1, 0, 0.081),
    ].map((hit) => ({
      ...hit,
      onHit: (combat, actor) =>
        combat.buff({
          id: burstingSweetness,
          target: actor.id,
          duration: 16,
          maxStacks: 20,
          bonuses: { attackRate: 0.008 },
        }),
    })),
    grantsMarks: { light: 2 },
  },
  skills: [
    {
      id: "charged-light",
      name: chargedLight,
      category: "スキル",
      cooldown: 1 / impatience,
      hits: (combat, actor) => {
        const enhanced = combat.resource(`${actor.id}/${chargedLight}`) === 6;
        return evenHits(
          "light",
          0.15,
          enhanced ? 1.35 : 0.75,
          enhanced ? 10 : 4,
          0.262,
          0,
          0.009,
        );
      },
      onStart: (combat, actor) => {
        const id = `${actor.id}/${chargedLight}`;
        combat.setResource(id, (combat.resource(id) + 1) % 7);
      },
    },
    {
      id: "light-wind",
      name: "光耀旋風",
      category: "スキル",
      cooldown: 5 / impatience,
      hits: [
        ...evenHits("light", 0.1, 0.4, 4, 0.128, 0, 0.004),
        ...intervalHits("light", 0.5, 0.5, 6, 0.119, 0, 0.004),
      ],
    },
  ],
};

const blazingFlames = "燎炎";
const dragblazeKibo: Kibo = {
  jointAttack: {
    name: "ドラグブレイズの堅翼",
    hit: { element: "fire", multiplier: 6.529, breakMultiplier: 0.1 },
  },
  actor: {
    id: "dragblaze",
    name: "ドラグブレイズ",
    level: 100,
    baseAttack: 795.465,
    breakValue: 160,
    baseExStrength: 564.9344,
    flatAttack: 450 + 16,
    elementBonuses: { fire: 0.1 },
    bonuses: {
      criticalRate: 0.343,
      criticalDamageBonus: 0.15,
      defensePenetration: 0.21,
    },
  },
  planSupport: () => ({ special: "whenActive" }),
  special: {
    id: "special",
    name: "竜炎降臨",
    category: "特殊スキル",
    cooldown: 18,
    hits: [
      ...frameHits("fire", [86], 8.143, 0, 3 * 0.162),
      ...frameHits("fire", [112, 186], 10.861 / 2, 0, 2 * 0.162),
      ...frameHits("fire", [288], 8.144, 0, 2 * 0.081 + 3 * 0.108),
    ],
    onStart: (combat, actor) => {
      const partner = combat.members.find(
        ({ kibo }) => kibo.actor === actor,
      )?.character;
      const targets = partner?.elements.includes("fire")
        ? [actor, partner.actor]
        : [actor];
      for (const target of targets) {
        combat.buff({
          id: blazingFlames,
          target: target.id,
          duration: 16,
          bonuses: { criticalRate: 0.16, criticalDamageBonus: 0.3 },
        });
      }
    },
  },
  skills: [
    {
      id: "meteor-shower",
      name: "メテオシャワー",
      category: "スキル",
      cooldown: 17,
      sharedCooldown: kiboSkillCooldown,
      hits: evenHits("fire", 0.5, 2, 6, 0.426, 0, 0.013),
    },
    {
      id: "spreading-fire-pillars",
      name: "火柱拡散",
      category: "スキル",
      cooldown: 10,
      sharedCooldown: kiboSkillCooldown,
      hits: [
        { at: 0.25, element: "fire", multiplier: 0.315, breakMultiplier: 0.01 },
        ...evenHits("fire", 0.5, 0.75, 2, 0.577, 0, 0.005 + 0.014),
      ],
    },
  ],
};

const fate = "縁";
const connectedFate = "繋がる縁";
const blazingSun = "烈日";
const dreamNineTailKibo: Kibo = {
  jointAttack: {
    name: "夢華の九尾の打撃",
    hit: { element: "fire", multiplier: 6.529, breakMultiplier: 0.1 },
  },
  actor: {
    id: "dream-nine-tail",
    name: "夢華の九尾",
    level: 100,
    baseAttack: 515.13,
    breakValue: 240,
    baseExStrength: 235.6228,
    flatAttack: 450 + 16,
    bonuses: { criticalRate: 0.1781 + 0.08, exStrength: 300 },
  },
  planSupport: (combat) => ({
    special: combat.hasBuff(connectedFate) ? undefined : "requestFieldTime",
  }),
  onBattleStart: (combat) => {
    combat.buff({
      id: blazingSun,
      target: partyTarget,
      duration: Infinity,
      bonuses: { attackRate: 0.05, criticalRate: 0.05 },
    });
    combat.buff({
      id: `${blazingSun}/火`,
      target: partyTarget,
      duration: Infinity,
      elements: ["fire"],
      bonuses: { elementDamageBonus: 0.05 },
    });
  },
  special: {
    id: "special",
    name: "緋霞熾炎",
    category: "特殊スキル",
    cooldown: 18,
    grantsMarks: { fire: 1 },
    hits: (combat) => [
      ...evenHits("fire", 0.4, 2, 9, 3.618, 0, 0.108),
      ...(combat.hasBuff(connectedFate)
        ? evenHits("fire", 2.2, 2.6, 3, 5.026, 0, 0.202)
        : []),
    ],
    onStart: (combat, actor) => {
      const duration = 16;
      const stacks = combat.buff(
        {
          id: fate,
          target: partyTarget,
          duration,
          maxStacks: 9,
          elements: ["fire"],
          bonuses: {
            elementDamageBonus: Math.min(
              0.03,
              0.003 + (0.002 * (actor.baseExStrength ?? 0)) / 100,
            ),
          },
        },
        3,
      );
      if (stacks === 9) {
        combat.buff({
          id: connectedFate,
          target: partyTarget,
          duration,
          elements: ["fire"],
          bonuses: { elementDamageBonus: 0.05 },
        });
      }
    },
  },
  skills: [
    {
      id: "charged-blast",
      name: "チャージ噴出",
      category: "スキル",
      cooldown: 17,
      sharedCooldown: kiboSkillCooldown,
      hits: frameHits("wind", [50], 0.426),
    },
    {
      id: "homing-fireballs",
      name: "追尾する火球",
      category: "スキル",
      cooldown: 4,
      sharedCooldown: kiboSkillCooldown,
      hits: evenHits("fire", 0.2, 0.6, 3, 0.146, 0, 0.006),
    },
  ],
};

const lulunefiMovement = "ルルネフィの楽章";
const cheerful = "明朗・卓越";
const lulunefiKibo: Kibo = {
  jointAttack: {
    name: "ルルネフィの突撃",
    hit: { element: "lightning", multiplier: 6.529, breakMultiplier: 0.1 },
  },
  actor: {
    id: "lulunefi",
    name: "ルルネフィ",
    level: 100,
    baseAttack: 446.325,
    breakValue: 160,
    baseExStrength: 192.5688,
    flatAttack: 450 + 16,
    bonuses: { criticalRate: 0.1543 },
    onDamage: applyClearMind,
  },
  planSupport: (combat, { character }) => ({
    special: combat.hasBuff(lulunefiMovement, character.actor.id)
      ? undefined
      : "requestFieldTime",
    triggerSkill: !combat.hasBuff(clearMind),
  }),
  onBattleStart: (combat, actor) =>
    combat.buff({
      id: `${actor.id}/${cheerful}`,
      target: partyTarget,
      duration: Infinity,
      bonuses: {
        attackRate: 0.02,
        criticalRate: 0.02,
        criticalDamageBonus: 0.03,
      },
    }),
  special: {
    id: "special",
    name: lulunefiMovement,
    category: "特殊スキル",
    cooldown: 24,
    grantsMarks: { lightning: 1 },
    onStart: (combat, actor) => {
      const elementDamageBonus = Math.min(
        0.15,
        0.015 + (0.009 * (actor.baseExStrength ?? 0)) / 100,
      );
      for (const member of combat.members) {
        for (const ally of [member.character.actor, member.kibo.actor]) {
          if (ally === actor) continue;
          combat.buff({
            id: lulunefiMovement,
            target: ally.id,
            duration: 16,
            elements: ["lightning"],
            bonuses: { elementDamageBonus },
          });
        }
      }
    },
  },
  skills: [
    {
      id: "laser",
      name: "レーザー光線",
      category: "スキル",
      cooldown: 5,
      hits: frameHits(
        "lightning",
        [30, 33, 36, 50, 53, 56, 70, 73, 76],
        0.194,
        0,
        0.01,
      ),
    },
    {
      id: "thunderball-barrage",
      name: "雷球連発",
      category: "スキル",
      cooldown: 1,
      hits: evenHits("lightning", 0.15, 0.6, 4, 0.109, 0, 0.004),
    },
  ],
};

type KiboFactor = { name: string; description: string };

type KiboOption = {
  kibo: Kibo;
  elements: readonly Element[];
  summary: string;
  innate: KiboFactor;
  shiny: KiboFactor;
};

export const kiboOptions = {
  morphore: {
    kibo: morphoreKibo,
    elements: ["wind", "light"],
    summary: "風の刻印・風属性のEX強度",
    innate: {
      name: "破竹の勢い",
      description: "自身の防御貫通が17%上昇する。",
    },
    shiny: shrewdFactor,
  },
  froglemi: {
    kibo: froglemiKibo,
    elements: ["wind", "lightning"],
    summary: "風の刻印・味方のEX強化",
    innate: {
      name: supportExpert,
      description:
        "自身がキボ特殊スキルを発動した後、味方全員のEX強度が5%、EX会心率が6%上昇する（スタック不可、効果時間：10秒）。",
    },
    shiny: clearMindFactor,
  },
  mofline: {
    kibo: moflineKibo,
    elements: ["light", "fire"],
    summary: "光の刻印を2つ供給",
    innate: {
      name: "享楽主義",
      description: "自身の防御力が4.2%低下し、与ダメージが25%増加する。",
    },
    shiny: {
      name: "焦燥",
      description: "スキルのクールタイム効率が21%上昇する。",
    },
  },
  dragblaze: {
    kibo: dragblazeKibo,
    elements: ["fire"],
    summary: "火属性のパートナーの会心率・会心ダメージ",
    innate: {
      name: "オーバーヒート",
      description: "自身の火属性ダメージが10%、会心ダメージが15%増加する。",
    },
    shiny: shrewdFactor,
  },
  "dream-nine-tail": {
    kibo: dreamNineTailKibo,
    elements: ["fire", "wind"],
    summary: "火の刻印・味方の火属性ダメージ",
    innate: {
      name: blazingSun,
      description:
        "味方全員の火属性ダメージが5%増加し、会心率と攻撃力がそれぞれ5%上昇する（スタック不可）。",
    },
    shiny: {
      name: "非凡",
      description: "自身のHPが3%増加し、会心率が8%、EX強度が300上昇する。",
    },
  },
  lulunefi: {
    kibo: lulunefiKibo,
    elements: ["lightning"],
    summary: "雷の刻印・味方の雷属性ダメージ",
    innate: {
      name: cheerful,
      description:
        "味方全員の攻撃力が2%上昇し、会心率が2%上昇し、会心ダメージが3%増加する。",
    },
    shiny: clearMindFactor,
  },
} satisfies Record<string, KiboOption>;

export type KiboId = keyof typeof kiboOptions;
