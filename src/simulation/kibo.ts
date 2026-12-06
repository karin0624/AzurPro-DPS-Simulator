import { evenHits, intervalHits } from "./hits.ts";
import type { StatSource } from "./stats.ts";
import { framesPerSecond, intervalTimes } from "./timing.ts";
import {
  type Actor,
  type Element,
  type Kibo,
  type KiboPolicy,
  partyTarget,
} from "./types.ts";

export const supportExpert = "応援上手・卓越";
export const clearMind = "頭脳明晰";
export const burstingSweetness = "弾ける甘さ";
const kiboSkillCooldown = { id: "kibo-skill", duration: 2 };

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
  baseExStrength: 240.196,
  flatAttack: 450 + 16,
  bonuses: {
    criticalRate: 0.1806,
    exStrength: 336,
    exCriticalRate: 0.36,
    defensePenetration: 0.17 + 0.21,
  },
};

export const morphoreKibo: Kibo = {
  actor: morphore,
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
    hits: evenHits("wind", 0.4, 3.2, 8, 4.654),
    onStart: (combat, actor) => {
      combat.gainMarks("wind", 1);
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
        ...evenHits("wind", 0.25, 1, 4, 0.245),
        ...evenHits("wind", 1.4, 4.2, 8, 0.184),
      ],
    },
    {
      id: "light-skill",
      name: "光体連射",
      category: "スキル",
      cooldown: 10,
      sharedCooldown: kiboSkillCooldown,
      hits: evenHits("light", 0.1, 0.6, 3, 0.35),
    },
  ],
};

const froglemi: Actor = {
  id: "froglemi",
  name: "フログレーミ",
  level: 100,
  baseAttack: 482.515,
  baseExStrength: 215.2288,
  flatAttack: 450 + 16,
  bonuses: { criticalRate: 0.1668 + 0.3375 },
  onDamage: (combat) =>
    combat.buff({
      id: clearMind,
      target: partyTarget,
      duration: 10,
      bonuses: { damageTaken: 0.15 },
    }),
};

export const froglemiKibo: Kibo = {
  actor: froglemi,
  special: {
    id: "special",
    name: "暴風の音域",
    category: "特殊スキル",
    cooldown: 24,
    onStart: (combat) => {
      combat.gainMarks("wind", 1);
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
      hits: evenHits("wind", 0.3, 4.8, 16, 0.107),
    },
    {
      id: "lightning-skill",
      name: "召雷",
      category: "スキル",
      cooldown: 4,
      sharedCooldown: kiboSkillCooldown,
      hits: evenHits("lightning", 0.15, 0.4, 2, 0.219),
    },
  ],
};

const mofline: Actor = {
  id: "mofline",
  name: "モフリーネ",
  level: 100,
  baseAttack: 407.33,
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
export const moflineKibo: Kibo = {
  actor: mofline,
  special: {
    id: "special",
    name: "もふもふ爆弾",
    category: "特殊スキル",
    cooldown: 24,
    hits: [
      ...evenHits("light", 0.45, 0.85, 4, 0.667),
      ...evenHits("light", 1, 1.6, 4, 1),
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
    onStart: (combat) => combat.gainMarks("light", 2),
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
        ...evenHits("light", 0.1, 0.4, 4, 0.128),
        ...intervalHits("light", 0.5, 0.5, 6, 0.119),
      ],
    },
  ],
};

type KiboFactor = { name: string; description: string };

type KiboOption = {
  kibo: Kibo;
  supportPolicy: KiboPolicy;
  elements: readonly Element[];
  summary: string;
  innate: KiboFactor;
  shiny: KiboFactor;
};

export const kiboOptions = {
  morphore: {
    kibo: morphoreKibo,
    supportPolicy: { kind: "whileActive" },
    elements: ["wind", "light"],
    summary: "風の刻印・風属性のEX強度",
    innate: {
      name: "破竹の勢い",
      description: "自身の防御貫通が17%上昇する。",
    },
    shiny: { name: "抜け目ない", description: "自身の防御貫通が21%上昇する。" },
  },
  froglemi: {
    kibo: froglemiKibo,
    supportPolicy: {
      kind: "maintainBuff",
      specialEffects: [supportExpert],
      skillEffects: [clearMind],
    },
    elements: ["wind", "lightning"],
    summary: "風の刻印・味方のEX強化",
    innate: {
      name: supportExpert,
      description:
        "自身がキボ特殊スキルを発動した後、味方全員のEX強度が5%、EX会心率が6%上昇する（スタック不可、効果時間：10秒）。",
    },
    shiny: {
      name: clearMind,
      description:
        "自身が敵にダメージを与えた時、敵が受ける全属性ダメージが15%増加する（10秒間）。",
    },
  },
  mofline: {
    kibo: moflineKibo,
    supportPolicy: {
      kind: "maintainBuff",
      specialEffects: [burstingSweetness],
      specialWhileActive: true,
    },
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
} satisfies Record<string, KiboOption>;

export type KiboId = keyof typeof kiboOptions;
