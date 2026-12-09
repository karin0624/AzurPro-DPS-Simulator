import type { Combat } from "./combat.ts";
import { attackPower } from "./damage.ts";
import { evenHits, frameHits, intervalHits } from "./hits.ts";
import { equipActor, type StatSource } from "./stats.ts";
import { framesPerSecond, intervalTimes } from "./timing.ts";
import {
  type Actor,
  type Buff,
  type Effect,
  type Element,
  type Kibo,
  type PartyBuff,
  partyTarget,
  type SupportEffect,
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
function hasFactor(actor: Actor, name: string): boolean {
  const configured = actor as Actor & { validationFactors?: readonly string[] };
  return configured.validationFactors?.includes(name) ?? true;
}

const clearMindBuff: PartyBuff = {
  id: clearMind,
  duration: 10,
  bonuses: { elementDamageTaken: 0.15 },
};
const applyClearMind: Effect = (combat, actor) => {
  if (hasFactor(actor, clearMind))
    combat.buff({ ...clearMindBuff, target: partyTarget });
};
const clearMindEffects = {
  onDamage: applyClearMind,
  damageSupportEffects: (_combat, actor) =>
    hasFactor(actor, clearMind) ? [{ buff: clearMindBuff }] : [],
} satisfies Pick<Actor, "onDamage" | "damageSupportEffects">;

function targetedSupportEffects(effects: readonly Buff[]): SupportEffect[] {
  return effects.map(({ target, ...buff }) => ({ buff, targets: [target] }));
}

function targetedBuffsOnStart(
  buffs: (combat: Combat, actor: Actor) => readonly Buff[],
) {
  return {
    onStart(combat: Combat, actor: Actor) {
      for (const buff of buffs(combat, actor)) combat.buff(buff);
    },
    supportEffects: (combat: Combat, actor: Actor) =>
      targetedSupportEffects(buffs(combat, actor)),
  };
}

function partnerFor(combat: Combat, actor: Actor) {
  return combat.members.find(({ kibo }) => kibo.actor === actor)?.character;
}

export const maxKiboBondStats: StatSource = {
  flatAttack: 100,
  flatDefense: 20,
  flatHp: 400,
  bonuses: { exStrength: 50 },
};

const maxKiboPotential = 1.65;
const maxKiboCriticalPotential = 0.182;
const maxKiboBondInheritance = 0.18;
const maxKiboGrowthStats: StatSource = {
  flatAttack: 450 + 16,
  flatDefense: 338 + 8,
  flatHp: 13_500 + 80,
};
const attackSurvey: StatSource = { flatAttack: 24 };
const defenseSurvey: StatSource = { flatDefense: 6 };
const hpSurvey: StatSource = { flatHp: 120 };
const criticalPulse: StatSource = { bonuses: { criticalRate: 0.3375 } };
const exPulse: StatSource = {
  bonuses: { exStrength: 336 * maxKiboPotential, exCriticalRate: 0.36 },
};
const unstoppable = "破竹の勢い";
const hedonism = "享楽主義";
const overheat = "オーバーヒート";
const natureFriend = "自然の友";
const unstoppableStats = { bonuses: { defensePenetration: 0.17 } };
const shrewdStats = { bonuses: { defensePenetration: 0.21 } };
const hedonismStats = { defenseRate: -0.042, bonuses: { damageBonus: 0.25 } };
const overheatStats = {
  bonuses: { criticalDamageBonus: 0.15 },
  elementBonuses: { fire: 0.1 },
};
const natureFriendStats = { defenseRate: 0.1 };
const nonordinaryStats: StatSource = {
  hpRate: 0.03,
  bonuses: { criticalRate: 0.08, exStrength: 300 },
};

type KiboGrowth = Required<
  Pick<
    Actor,
    "baseAttack" | "baseDefense" | "baseHp" | "baseExStrength" | "breakValue"
  >
> & { criticalRate: number };

function developedKiboActor(
  {
    baseAttack,
    baseDefense,
    baseHp,
    baseExStrength,
    breakValue,
    criticalRate,
    ...actor
  }: Omit<Actor, "level" | keyof KiboGrowth> & KiboGrowth,
  pulse: StatSource,
  survey: StatSource,
  ...factorStats: readonly StatSource[]
): Actor {
  return equipActor(
    {
      ...actor,
      level: 100,
      baseAttack: baseAttack * maxKiboPotential,
      baseDefense: baseDefense * maxKiboPotential,
      baseHp: baseHp * maxKiboPotential,
      baseExStrength: baseExStrength * maxKiboPotential,
      breakValue: (breakValue + 25) * maxKiboPotential,
    },
    [
      maxKiboGrowthStats,
      { bonuses: { criticalRate: criticalRate + maxKiboCriticalPotential } },
      pulse,
      survey,
      ...factorStats,
    ],
  );
}

const morphore: Actor = developedKiboActor(
  {
    id: "morphore",
    name: "モルフォーレ",
    baseAttack: 522.335,
    baseDefense: 386.7972,
    baseHp: 10223.109,
    baseExStrength: 240.196,
    breakValue: 240,
    criticalRate: 0.1806,
  },
  exPulse,
  defenseSurvey,
  unstoppableStats,
  shrewdStats,
);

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
    ...targetedBuffsOnStart((combat, actor) => {
      const partner = partnerFor(combat, actor);
      const buffs: Buff[] = [];
      if (partner?.elements.includes("wind")) {
        buffs.push({
          id: "幻惑の風",
          target: partner.actor.id,
          duration: 16,
          bonuses: {
            exStrengthRate: Math.min(
              0.27,
              0.027 + (0.0162 * (actor.baseExStrength ?? 0)) / 100,
            ),
          },
        });
      }
      for (const target of [actor.id, partner?.actor.id]) {
        if (target) {
          buffs.push({
            id: "活性燐粉",
            target,
            duration: 30,
            maxStacks: 6,
            bonuses: { attackRate: 0.017 },
          });
        }
      }
      return buffs;
    }),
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

const froglemi: Actor = developedKiboActor(
  {
    id: "froglemi",
    name: "フログレーミ",
    baseAttack: 482.515,
    baseDefense: 323.398,
    baseHp: 9352.6533,
    baseExStrength: 215.2288,
    breakValue: 160,
    criticalRate: 0.1668,
    ...clearMindEffects,
  },
  criticalPulse,
  defenseSurvey,
);

const supportExpertBuff: PartyBuff = {
  id: supportExpert,
  duration: 10,
  bonuses: { exStrengthRate: 0.05, exCriticalRate: 0.06 },
};
const performanceBuff: PartyBuff = {
  id: "演奏家",
  duration: 24,
  maxStacks: 2,
  bonuses: { attackRate: 0.02 },
};
const froglemiKibo: Kibo = {
  jointAttack: {
    name: "フログレーミの跳躍",
    hit: { element: "lightning", multiplier: 6.529, breakMultiplier: 0.1 },
  },
  actor: froglemi,
  planSupport: (combat, { kibo }) => ({
    special: !hasFactor(kibo.actor, supportExpert)
      ? "whenActive"
      : combat.hasBuff(supportExpert)
        ? undefined
        : "requestFieldTime",
  }),
  special: {
    id: "special",
    name: "暴風の音域",
    category: "特殊スキル",
    cooldown: 24,
    grantsMarks: { wind: 1 },
    partyBuffsOnStart: (_combat, actor) =>
      hasFactor(actor, supportExpert) ? [supportExpertBuff] : [],
    supportEffects: [
      { buff: performanceBuff, target: "self" },
      { buff: performanceBuff, target: "partner" },
    ],
    onStart: (combat) => {
      if (combat.active) {
        for (const target of [
          combat.active.character.actor.id,
          combat.active.kibo.actor.id,
        ]) {
          combat.buff({
            ...performanceBuff,
            target,
          });
        }
      }
      combat.schedule(intervalTimes(14 / framesPerSecond, 1, 5), (combat) => {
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

const mofline: Actor = developedKiboActor(
  {
    id: "mofline",
    name: "モフリーネ",
    baseAttack: 407.33,
    baseDefense: 281.3776,
    baseHp: 11132.4324,
    baseExStrength: 260.4664,
    breakValue: 160,
    criticalRate: 0.2479,
  },
  exPulse,
  hpSurvey,
  hedonismStats,
);

const chargedLight = "チャージ耀星";
const impatience = 1.21;
const burstingSweetnessBuff: PartyBuff = {
  id: burstingSweetness,
  duration: 16,
  maxStacks: 20,
  bonuses: { attackRate: 0.008 },
};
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
      supportEffects: [{ buff: burstingSweetnessBuff, target: "self" }],
      onHit: (combat, actor) =>
        combat.buff({ ...burstingSweetnessBuff, target: actor.id }),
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
  actor: developedKiboActor(
    {
      id: "dragblaze",
      name: "ドラグブレイズ",
      baseAttack: 795.465,
      baseDefense: 101.6948,
      baseHp: 4593.6198,
      baseExStrength: 564.9344,
      breakValue: 160,
      criticalRate: 0.343,
    },
    exPulse,
    defenseSurvey,
    overheatStats,
    shrewdStats,
  ),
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
    ...targetedBuffsOnStart((combat, actor) => {
      const partner = partnerFor(combat, actor);
      const targets = partner?.elements.includes("fire")
        ? [actor, partner.actor]
        : [actor];
      return targets.map(({ id: target }) => ({
        id: blazingFlames,
        target,
        duration: 16,
        bonuses: { criticalRate: 0.16, criticalDamageBonus: 0.3 },
      }));
    }),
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
const fateDuration = 16;
const fateMaxStacks = 9;
const fateStacks = 3;
const fateBuff = (actor: Actor): PartyBuff => ({
  id: fate,
  duration: fateDuration,
  maxStacks: fateMaxStacks,
  elements: ["fire"],
  bonuses: {
    elementDamageBonus: Math.min(
      0.03,
      0.003 + (0.002 * (actor.baseExStrength ?? 0)) / 100,
    ),
  },
});
const connectedFateBuff: PartyBuff = {
  id: connectedFate,
  duration: fateDuration,
  elements: ["fire"],
  bonuses: { elementDamageBonus: 0.05 },
};
const dreamNineTailKibo: Kibo = {
  resonanceInputAfterSpecial: { "lan-xiangzi": 1 / 3, luruka: 0.2 },
  jointAttack: {
    name: "夢華の九尾の打撃",
    hit: { element: "fire", multiplier: 6.529, breakMultiplier: 0.1 },
  },
  actor: developedKiboActor(
    {
      id: "dream-nine-tail",
      name: "夢華の九尾",
      baseAttack: 515.13,
      baseDefense: 379.5028,
      baseHp: 10101.0825,
      baseExStrength: 235.6228,
      breakValue: 240,
      criticalRate: 0.1781,
    },
    exPulse,
    defenseSurvey,
    nonordinaryStats,
  ),
  planSupport: (combat) => ({
    special: combat.hasBuff(connectedFate) ? undefined : "requestFieldTime",
  }),
  onBattleStart: (combat, actor) => {
    if (!hasFactor(actor, blazingSun)) return;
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
    supportEffects: (_combat, actor) => [
      { buff: fateBuff(actor), stacks: fateStacks },
      {
        buff: connectedFateBuff,
        requiresBuff: { id: fate, stacks: fateMaxStacks },
      },
    ],
    onStart: (combat, actor) => {
      const stacks = combat.buff(
        { ...fateBuff(actor), target: partyTarget },
        fateStacks,
      );
      if (stacks === fateMaxStacks)
        combat.buff({ ...connectedFateBuff, target: partyTarget });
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
const cheerfulFactor = {
  name: cheerful,
  description:
    "味方全員の攻撃力が2%上昇し、会心率が2%上昇し、会心ダメージが3%増加する。",
};
const addCheerful: Effect = (combat, actor) => {
  if (!hasFactor(actor, cheerful)) return;
  combat.buff({
    id: `${actor.id}/${cheerful}`,
    target: partyTarget,
    duration: Infinity,
    bonuses: {
      attackRate: 0.02,
      criticalRate: 0.02,
      criticalDamageBonus: 0.03,
    },
  });
};
const lulunefiKibo: Kibo = {
  jointAttack: {
    name: "ルルネフィの突撃",
    hit: { element: "lightning", multiplier: 6.529, breakMultiplier: 0.1 },
  },
  actor: developedKiboActor(
    {
      id: "lulunefi",
      name: "ルルネフィ",
      baseAttack: 446.325,
      baseDefense: 310.1672,
      baseHp: 8936.8593,
      baseExStrength: 192.5688,
      breakValue: 160,
      criticalRate: 0.1543,
      ...clearMindEffects,
    },
    criticalPulse,
    defenseSurvey,
  ),
  planSupport: (combat, { character }) => ({
    special: combat.hasBuff(lulunefiMovement, character.actor.id)
      ? undefined
      : "requestFieldTime",
  }),
  onBattleStart: addCheerful,
  special: {
    id: "special",
    name: lulunefiMovement,
    category: "特殊スキル",
    cooldown: 24,
    grantsMarks: { lightning: 1 },
    ...targetedBuffsOnStart((combat, actor) => {
      const elementDamageBonus = Math.min(
        0.15,
        0.015 + (0.009 * (actor.baseExStrength ?? 0)) / 100,
      );
      return combat.members
        .flatMap(({ character, kibo }) => [character.actor, kibo.actor])
        .filter((ally) => ally !== actor)
        .map(({ id: target }) => ({
          id: lulunefiMovement,
          target,
          duration: 16,
          elements: ["lightning"],
          bonuses: { elementDamageBonus },
        }));
    }),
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

const nonordinaryFactor = {
  name: "非凡",
  description: "自身のHPが3%増加し、会心率が8%、EX強度が300上昇する。",
};
const simpleFactor = {
  name: "質素・卓越",
  description:
    "キボスキルを発動した後、自身のエネルギーをエネルギー上限の1.2%回復する。",
};
const fierceFactor = {
  name: "猛烈・卓越",
  description:
    "自身がキボ特殊スキルを発動した時、攻撃力が20%上昇する（効果時間：8秒）。",
};

const shiningSpring = "輝光の甘露";
const waterLight: readonly Element[] = ["water", "light"];
const heavyWaveBuff: PartyBuff = {
  id: "重波",
  duration: 5,
  maxStacks: 10,
  bonuses: { damageBonus: 0.007 },
};
function heavyWaveTargets(combat: Combat): string[] {
  return combat.members
    .flatMap(({ character, kibo }) => [
      { actor: character.actor, elements: character.elements },
      { actor: kibo.actor, elements: kibo.elements ?? [] },
    ])
    .filter(({ elements }) =>
      waterLight.some((element) => elements.includes(element)),
    )
    .map(({ actor }) => actor.id);
}
const amaltheiaKibo: Kibo = {
  actor: developedKiboActor(
    {
      id: "amaltheia",
      name: "アマルテイア",
      baseAttack: 346.17,
      baseDefense: 432.5618,
      baseHp: 13080.3369,
      baseExStrength: 244.728,
      breakValue: 160,
      criticalRate: 0.1454,
      damageSupportEffects: (combat, actor) => [
        ...clearMindEffects.damageSupportEffects(combat, actor),
        { buff: heavyWaveBuff, targets: heavyWaveTargets(combat) },
      ],
      onDamage: (combat, actor) => {
        applyClearMind(combat, actor);
        for (const target of heavyWaveTargets(combat))
          combat.buff({ ...heavyWaveBuff, target });
      },
    },
    exPulse,
    hpSurvey,
    natureFriendStats,
  ),
  jointAttack: {
    name: "輝光の奔流",
    hit: { element: "water", multiplier: 6.529, breakMultiplier: 0.1 },
  },
  planSupport: (combat) => ({
    special: combat.hasBuff(shiningSpring) ? undefined : "requestFieldTime",
  }),
  special: {
    id: "special",
    name: shiningSpring,
    category: "特殊スキル",
    cooldown: 18,
    partyBuffsOnStart: (_combat, actor) => [
      {
        id: shiningSpring,
        duration: 16,
        elements: waterLight,
        bonuses: {
          elementDamageBonus: Math.min(
            0.27,
            0.027 + 0.00694 * ((actor.baseHp ?? 0) / 1_000),
          ),
        },
      },
    ],
    onStart: (combat, actor) => combat.healParty(actor, "特殊スキル"),
  },
  skills: [
    {
      id: "water-column",
      name: "水柱連環",
      category: "スキル",
      cooldown: 26,
      sharedCooldown: kiboSkillCooldown,
      hits: evenHits("water", 1, 3, 3, 0.816, 0, 0.023),
    },
    {
      id: "water-jet",
      name: "水流激射",
      category: "スキル",
      cooldown: 4,
      sharedCooldown: kiboSkillCooldown,
      hits: frameHits("water", [55], 0.437, 0, 0.017),
    },
  ],
};

const groundEcho = "地揺れの残響";
const philanthropic = "博愛・卓越";
const trangoKibo: Kibo = {
  actor: developedKiboActor(
    {
      id: "trango",
      name: "トランゴ",
      baseAttack: 464.42,
      baseDefense: 312.3982,
      baseHp: 9243.2814,
      baseExStrength: 203.8988,
      breakValue: 160,
      criticalRate: 0.1606,
    },
    criticalPulse,
    defenseSurvey,
    nonordinaryStats,
  ),
  jointAttack: {
    name: "トランゴの重圧",
    hit: { element: "light", multiplier: 6.529, breakMultiplier: 0.1 },
  },
  onBattleStart: (combat) => {
    combat.buff({
      id: "偏光表皮",
      target: partyTarget,
      duration: Infinity,
      elements: ["light"],
      bonuses: { exDamageBonus: 0.22 },
    });
  },
  planSupport: (combat) => ({
    special: combat.hasBuff(groundEcho) ? undefined : "requestFieldTime",
  }),
  special: {
    id: "special",
    name: groundEcho,
    category: "特殊スキル",
    cooldown: 24,
    hits: frameHits("light", [27, 32, 38], 1.048, 0, 0.539),
    grantsMarks: { light: 1 },
    partyBuffsOnStart: (_combat, actor) => [
      {
        id: groundEcho,
        duration: 8,
        bonuses: {
          attackRate: Math.min(
            0.09,
            0.009 + 0.00231 * ((actor.baseHp ?? 0) / 1_000),
          ),
        },
      },
    ],
    onStart: (combat, actor) => {
      if (hasFactor(actor, philanthropic))
        combat.healParty(actor, "特殊スキル");
    },
  },
  skills: [
    {
      id: "light-barrage",
      name: "光体連射",
      category: "スキル",
      cooldown: 10,
      sharedCooldown: kiboSkillCooldown,
      hits: evenHits("light", 0.1, 0.6, 3, 0.35, 0, 0.012),
    },
    {
      id: "piercing-laser",
      name: "貫通レーザー",
      category: "スキル",
      cooldown: 4,
      sharedCooldown: kiboSkillCooldown,
      hits: frameHits("light", [41], 0.437, 0, 0.017),
    },
  ],
};

const soulField = "吸魂結界";
const blackWhiteWuanKibo: Kibo = {
  actor: developedKiboActor(
    {
      id: "black-white-wuan",
      name: "黒白無安",
      baseAttack: 482.515,
      baseDefense: 350.8878,
      baseHp: 9352.6533,
      baseExStrength: 215.2288,
      breakValue: 240,
      criticalRate: 0.1668,
      ...clearMindEffects,
    },
    criticalPulse,
    defenseSurvey,
  ),
  jointAttack: {
    name: "黒白無安の力",
    hit: { element: "dark", multiplier: 6.529, breakMultiplier: 0.1 },
  },
  onBattleStart: (combat) => {
    combat.buff({
      id: "幽火",
      target: partyTarget,
      duration: Infinity,
      bonuses: { criticalRate: 0.095 },
    });
  },
  planSupport: (combat) => ({
    special: combat.hasBuff(soulField) ? undefined : "requestFieldTime",
  }),
  special: {
    id: "special",
    name: soulField,
    category: "特殊スキル",
    cooldown: 24,
    hits: evenHits("dark", 0.5, 4, 8, 1.77 / 8, 0, 0.323),
    grantsMarks: { dark: 1 },
    partyBuffsOnStart: (_combat, actor) => [
      {
        id: soulField,
        duration: 16,
        bonuses: {
          criticalDamageBonus: Math.min(
            0.15,
            0.015 + 0.01929 * ((actor.bonuses?.criticalRate ?? 0) / 0.1),
          ),
        },
      },
    ],
  },
  skills: [
    {
      id: "shadow-burst",
      name: "暗影爆破",
      category: "スキル",
      cooldown: 16,
      sharedCooldown: kiboSkillCooldown,
      hits: [
        ...evenHits("dark", 0.6, 0.6, 1, 0.682, 0, 0.021),
        ...evenHits("dark", 1.4, 1.4, 1, 1.023, 0, 0.031),
      ],
    },
    {
      id: "shadow-force",
      name: "暗影の巨力",
      category: "スキル",
      cooldown: 8,
      sharedCooldown: kiboSkillCooldown,
      hits: evenHits("dark", 0.6, 0.6, 1, 1.049, 0, 0.035),
    },
  ],
};

const gigandSmash = "ギガンドスマッシュ";
const giganshauraKibo: Kibo = {
  actor: developedKiboActor(
    {
      id: "giganshaura",
      name: "ギガンシャウラ",
      baseAttack: 806.63,
      baseDefense: 103.6542,
      baseHp: 4649.6616,
      baseExStrength: 575.8112,
      breakValue: 160,
      criticalRate: 0.3479,
    },
    criticalPulse,
    attackSurvey,
    shrewdStats,
  ),
  jointAttack: {
    name: "ギガンシャウラの猛刺",
    hit: { element: "earth", multiplier: 6.529, breakMultiplier: 0.1 },
  },
  onBattleStart: (combat, actor) => {
    combat.buff({
      id: "剣闘士",
      target: actor.id,
      duration: Infinity,
      bonuses: { attackRate: 0.1 },
    });
    combat.buff({
      id: "熟練ハンター",
      target: actor.id,
      duration: Infinity,
      duringBreak: true,
      bonuses: { attackRate: 0.15 },
    });
  },
  planSupport: () => ({ special: "whenActive" }),
  special: {
    id: "special",
    name: gigandSmash,
    category: "特殊スキル",
    cooldown: 24,
    hits: frameHits("earth", [80, 90, 105], 13.302, 0, 0.539),
    ...targetedBuffsOnStart((combat, actor) => {
      const partner = partnerFor(combat, actor);
      const targets = partner?.elements.includes("earth")
        ? [actor, partner.actor]
        : [actor];
      return targets.map(({ id: target }) => ({
        id: gigandSmash,
        target,
        duration: 16,
        bonuses: {
          attackRate: Math.min(
            0.15,
            0.015 + 0.005192 * (actor.baseAttack / 100),
          ),
        },
      }));
    }),
  },
  skills: [
    {
      id: "rock-columns",
      name: "岩柱陣列",
      category: "スキル",
      cooldown: 17,
      sharedCooldown: kiboSkillCooldown,
      hits: evenHits("earth", 0.6, 2.1, 11, 0.155, 0, 0.005),
    },
    {
      id: "rock-shot",
      name: "岩錐の散弾",
      category: "スキル",
      cooldown: 8,
      sharedCooldown: kiboSkillCooldown,
      hits: frameHits("earth", [45], 0.699, 0, 0.028),
    },
  ],
};

const greenBreath = "万緑の息吹";
const cloneckKibo: Kibo = {
  actor: developedKiboActor(
    {
      id: "cloneck",
      name: "クローネック",
      baseAttack: 698.775,
      baseDefense: 204.6312,
      baseHp: 7576.4898,
      baseExStrength: 226.5588,
      breakValue: 160,
      criticalRate: 0.3156,
      ...clearMindEffects,
    },
    criticalPulse,
    attackSurvey,
  ),
  jointAttack: {
    name: "クローネックの尻尾なぎ払い",
    hit: { element: "wood", multiplier: 6.529, breakMultiplier: 0.1 },
  },
  onBattleStart: addCheerful,
  planSupport: (combat) => ({
    special: combat.hasBuff(greenBreath) ? undefined : "requestFieldTime",
  }),
  special: {
    id: "special",
    name: greenBreath,
    category: "特殊スキル",
    cooldown: 24,
    hits: evenHits("wood", 0.5, 1.2, 3, 0.486, 0, 1.616),
    grantsMarks: { wood: 1 },
    partyBuffsOnStart: (_combat, actor) => [
      {
        id: greenBreath,
        duration: 16,
        bonuses: {
          criticalRate: Math.min(
            0.09,
            0.009 + 0.01157 * ((actor.bonuses?.criticalRate ?? 0) / 0.1),
          ),
        },
      },
      {
        id: "豪奢な毛皮",
        duration: 15,
        bonuses: { criticalDamageBonus: 0.065, exCriticalRate: 0.065 },
      },
    ],
  },
  skills: [
    {
      id: "solar-laser",
      name: "烈日レーザー",
      category: "スキル",
      cooldown: 17,
      sharedCooldown: kiboSkillCooldown,
      hits: evenHits("wood", 1, 2.5, 4, 0.341, 0, 0.01),
    },
    {
      id: "seed-burst",
      name: "種バースト",
      category: "スキル",
      cooldown: 10,
      sharedCooldown: kiboSkillCooldown,
      hits: evenHits(
        "wood",
        43 / framesPerSecond,
        133 / framesPerSecond,
        12,
        0.087,
        0,
        0.003,
      ),
    },
  ],
};

const thunderFlash = "雷霆の閃撃";
const majorDamageTaken = "被ダメージ増加・大";
const radivaKibo: Kibo = {
  actor: developedKiboActor(
    {
      id: "radiva",
      name: "ラディーバ",
      baseAttack: 698.775,
      baseDefense: 240.2496,
      baseHp: 7168.8309,
      baseExStrength: 226.5588,
      breakValue: 160,
      criticalRate: 0.3156,
      bonuses: { damageBonus: 0.07 },
      ...clearMindEffects,
    },
    criticalPulse,
    attackSurvey,
  ),
  jointAttack: {
    name: "ラディーバの突撃",
    hit: { element: "lightning", multiplier: 6.529, breakMultiplier: 0.1 },
  },
  onBattleStart: addCheerful,
  planSupport: (combat) => ({
    special: combat.hasBuff(majorDamageTaken) ? undefined : "requestFieldTime",
  }),
  special: {
    id: "special",
    name: thunderFlash,
    category: "特殊スキル",
    cooldown: 24,
    hits: [
      ...frameHits("lightning", [28, 41, 54], 230.2 / 100, 0, 0.162),
      ...frameHits("lightning", [161], 4.604, 0, 0.323),
      ...frameHits("lightning", [168, 170, 172], 3.837, 0, 0.269),
    ],
    grantsMarks: { lightning: 1 },
    partyBuffOnEnd: {
      id: majorDamageTaken,
      duration: 16,
      bonuses: { damageTaken: 0.04 },
    },
  },
  skills: [
    {
      id: "thunderstorm",
      name: "サンダーストーム",
      category: "スキル",
      cooldown: 17,
      sharedCooldown: kiboSkillCooldown,
      hits: evenHits("lightning", 0.6, 1.4, 4, 0.852, 0, 0.026),
    },
    {
      id: "call-lightning",
      name: "召雷",
      category: "スキル",
      cooldown: 4,
      sharedCooldown: kiboSkillCooldown,
      hits: evenHits("lightning", 0.15, 0.4, 2, 0.219, 0, 0.009),
    },
  ],
};

const guardianField = "守護の領域";
const guardianFieldBuff = (actor: Actor): PartyBuff => ({
  id: guardianField,
  duration: 15,
  bonuses: {
    defenseRate: Math.min(
      0.36,
      0.036 + 0.0405 * ((actor.baseDefense ?? 0) / 100),
    ),
  },
});
const gayakuKibo: Kibo = {
  actor: developedKiboActor(
    {
      id: "gayaku",
      name: "ガヤック",
      baseAttack: 303.6,
      baseDefense: 360.4714,
      baseHp: 11686.5231,
      baseExStrength: 203.8988,
      breakValue: 160,
      criticalRate: 0.1275,
      ...clearMindEffects,
    },
    criticalPulse,
    defenseSurvey,
  ),
  jointAttack: {
    name: "ガヤックの突進",
    hit: { element: "earth", multiplier: 6.529, breakMultiplier: 0.1 },
  },
  onBattleStart: addCheerful,
  planSupport: () => ({ special: "whenActive" }),
  special: {
    id: "special",
    name: guardianField,
    category: "特殊スキル",
    cooldown: 24,
    grantsMarks: { earth: 1 },
    supportEffects: (_combat, actor) => [
      { buff: guardianFieldBuff(actor), target: "field", scaledDefense: true },
    ],
    onStart: (combat, actor) => combat.buffOnField(guardianFieldBuff(actor)),
  },
  skills: [
    {
      id: "tremor",
      name: "多重地揺らし",
      category: "スキル",
      cooldown: 10,
      sharedCooldown: kiboSkillCooldown,
      hits: evenHits("earth", 0.6, 2.1, 6, 0.175, 0, 0.006),
    },
    {
      id: "stone-throw",
      name: "連続投石",
      category: "スキル",
      cooldown: 10,
      sharedCooldown: kiboSkillCooldown,
      hits: evenHits("earth", 0.4, 0.8, 3, 0.21, 0, 0.007),
    },
  ],
};

const fadingLight = "滅びゆく光";
const starlight = "星灯り";
const burnout = "全焼";
const goodFierceFactor = {
  name: "猛烈・優良",
  description:
    "自身がキボ特殊スキルを発動した時、攻撃力が15%上昇する（効果時間：8秒）。",
};
const burnoutBuff: PartyBuff = {
  id: burnout,
  duration: 16,
  maxStacks: 10,
  bonuses: { defenseReduction: 0.016 },
};
const goodFierceBuff: PartyBuff = {
  id: goodFierceFactor.name,
  duration: 8,
  bonuses: { attackRate: 0.15 },
};
const dyingLightStarmieKibo: Kibo = {
  actor: developedKiboActor(
    {
      id: "dying-light-starmie",
      name: "滅びゆく光のスターミィ",
      baseAttack: 673.53,
      baseDefense: 228.241,
      baseHp: 6946.4715,
      baseExStrength: 215.2288,
      breakValue: 160,
      criticalRate: 0.3042,
      ...clearMindEffects,
    },
    criticalPulse,
    defenseSurvey,
  ),
  jointAttack: {
    name: "滅びゆく光のスターミィ",
    hit: { element: "dark", multiplier: 6.529, breakMultiplier: 0.1 },
  },
  onBattleStart: (combat, actor) => {
    const id = `${actor.id}/${starlight}`;
    combat.scheduleEvery(20, (combat) =>
      combat.setResource(id, Math.min(2, combat.resource(id) + 1)),
    );
  },
  planSupport: (combat) => ({
    special: combat.hasBuff(burnout) ? undefined : "requestFieldTime",
  }),
  special: {
    id: "special",
    name: fadingLight,
    category: "特殊スキル",
    cooldown: 18,
    hits: (combat, actor) => {
      const count = 6 * (combat.resource(`${actor.id}/${starlight}`) + 1);
      return [
        ...intervalHits("dark", 0.5, 0.15, count, 0.892, 0, 0.057).map(
          (hit) => ({
            ...hit,
            partyBuff: burnoutBuff,
          }),
        ),
        {
          at: 0.5 + 0.15 * count,
          element: "dark",
          multiplier: 2.833,
          breakMultiplier: 0.182,
        },
      ];
    },
    supportEffects: (_combat, actor) =>
      hasFactor(actor, goodFierceBuff.id)
        ? [{ buff: goodFierceBuff, target: "self" }]
        : [],
    onStart: (combat, actor) => {
      combat.setResource(`${actor.id}/${starlight}`, 0);
      if (hasFactor(actor, goodFierceBuff.id))
        combat.buff({ ...goodFierceBuff, target: actor.id });
    },
  },
  skills: [
    {
      id: "ghostfire-barrage",
      name: "幽火連射",
      category: "スキル",
      cooldown: 5,
      sharedCooldown: kiboSkillCooldown,
      hits: evenHits("dark", 0.4, 1.4, 6, 0.07, 0, 0.002),
      onEnd: (combat, actor) => {
        const curse = `${actor.id}/鬼火`;
        const application = combat.resource(curse) + 1;
        combat.setResource(curse, application);
        combat.schedule(intervalTimes(1, 1, 6), (combat) => {
          if (combat.resource(curse) === application)
            combat.hit({
              element: "dark",
              multiplier: 0.07,
              breakMultiplier: 0.002,
            });
        });
        combat.schedule(6, (combat) => {
          if (combat.resource(curse) === application)
            combat.hit({
              element: "dark",
              multiplier: 0.21,
              breakMultiplier: 0.007,
            });
        });
      },
    },
    {
      id: "shadow-barrage",
      name: "暗影連射",
      category: "スキル",
      cooldown: 3,
      sharedCooldown: kiboSkillCooldown,
      hits: evenHits("dark", 0.3, 0.7, 3, 0.146, 0, 0.006),
    },
  ],
};

const burnedOut = "燃え尽きた";
const fieryBuff: PartyBuff = {
  id: fierceFactor.name,
  duration: 8,
  bonuses: { attackRate: 0.2 },
};
const burnedOutBuff = (actor: Actor): PartyBuff => ({
  id: burnedOut,
  duration: 16,
  elements: ["fire"],
  bonuses: {
    elementDamageTaken: Math.min(
      0.15,
      0.015 + 0.009 * ((actor.baseExStrength ?? 0) / 100),
    ),
  },
});
const karabirdKibo: Kibo = {
  actor: developedKiboActor(
    {
      id: "karabird",
      name: "カラバード",
      baseAttack: 648.23,
      baseDefense: 216.2324,
      baseHp: 6723.2082,
      baseExStrength: 203.8988,
      breakValue: 160,
      criticalRate: 0.2928,
    },
    criticalPulse,
    defenseSurvey,
    nonordinaryStats,
  ),
  jointAttack: {
    name: "カラバードの突進",
    hit: { element: "fire", multiplier: 6.529, breakMultiplier: 0.1 },
  },
  planSupport: (combat) => ({
    special: combat.hasBuff(burnedOut) ? undefined : "requestFieldTime",
  }),
  special: {
    id: "special",
    name: burnedOut,
    category: "特殊スキル",
    cooldown: 18,
    hits: frameHits("fire", [120], 19.731, 0, 1.212),
    supportEffects: (_combat, actor) => [
      ...(hasFactor(actor, fieryBuff.id)
        ? [{ buff: fieryBuff, target: "self" } as const]
        : []),
      { buff: burnedOutBuff(actor), at: "end" },
    ],
    onStart: (combat, actor) => {
      if (hasFactor(actor, fieryBuff.id))
        combat.buff({ ...fieryBuff, target: actor.id });
    },
    onEnd: (combat, actor) =>
      combat.buff({ ...burnedOutBuff(actor), target: partyTarget }),
  },
  skills: [
    {
      id: "explosive-fireball",
      name: "爆裂火球",
      category: "スキル",
      cooldown: 17,
      sharedCooldown: kiboSkillCooldown,
      hits: [
        ...frameHits("fire", [40, 41], 0.341, 0, 0.01),
        ...frameHits("fire", [65], 0.426, 0, 0.013),
        ...frameHits("fire", [85], 0.298, 0, 0.009),
      ],
    },
    {
      id: "fire-burst",
      name: "火炎爆発",
      category: "スキル",
      cooldown: 4,
      sharedCooldown: kiboSkillCooldown,
      hits: frameHits("fire", [41, 61, 81], 0.146, 0, 0.006),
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
      name: unstoppable,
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
      name: hedonism,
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
      name: overheat,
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
    shiny: nonordinaryFactor,
  },
  lulunefi: {
    kibo: lulunefiKibo,
    elements: ["lightning"],
    summary: "雷の刻印・味方の雷属性ダメージ",
    innate: cheerfulFactor,
    shiny: clearMindFactor,
  },
  amaltheia: {
    kibo: amaltheiaKibo,
    elements: waterLight,
    summary: "味方の水・光属性ダメージ",
    innate: {
      name: natureFriend,
      description: "自身の防御力が10%上昇する。",
    },
    shiny: clearMindFactor,
  },
  trango: {
    kibo: trangoKibo,
    elements: ["light"],
    summary: "光の刻印・味方の攻撃力と光属性EXダメージ",
    innate: {
      name: philanthropic,
      description:
        "自身がキボ特殊スキルを発動した時、味方全員のHPをそれぞれのHP上限の2%回復する。",
    },
    shiny: nonordinaryFactor,
  },
  "black-white-wuan": {
    kibo: blackWhiteWuanKibo,
    elements: ["dark"],
    summary: "闇の刻印・味方の会心率と会心ダメージ",
    innate: simpleFactor,
    shiny: clearMindFactor,
  },
  giganshaura: {
    kibo: giganshauraKibo,
    elements: ["earth"],
    summary: "地属性のパートナーの攻撃力",
    innate: {
      name: "鋼の魂",
      description: "自身のHPが50%未満の時、攻撃力が28.5%上昇する。",
    },
    shiny: shrewdFactor,
  },
  cloneck: {
    kibo: cloneckKibo,
    elements: ["wood"],
    summary: "木の刻印・味方の会心率と会心ダメージ",
    innate: cheerfulFactor,
    shiny: clearMindFactor,
  },
  radiva: {
    kibo: radivaKibo,
    elements: ["lightning"],
    summary: "雷の刻印・敵の被ダメージ増加",
    innate: cheerfulFactor,
    shiny: clearMindFactor,
  },
  gayaku: {
    kibo: gayakuKibo,
    elements: ["earth"],
    summary: "地の刻印・味方の会心率と会心ダメージ",
    innate: cheerfulFactor,
    shiny: clearMindFactor,
  },
  "dying-light-starmie": {
    kibo: dyingLightStarmieKibo,
    elements: ["dark", "fire"],
    summary: "敵の防御力低下",
    innate: goodFierceFactor,
    shiny: clearMindFactor,
  },
  karabird: {
    kibo: karabirdKibo,
    elements: ["fire"],
    summary: "敵の火属性被ダメージ増加",
    innate: fierceFactor,
    shiny: nonordinaryFactor,
  },
} satisfies Record<string, KiboOption>;

export type KiboId = keyof typeof kiboOptions;

export function equipKibo(id: KiboId, partner: Actor): Kibo {
  const { kibo, elements } = kiboOptions[id];
  const { actor } = kibo;
  const inherit = (stat: number) =>
    Math.floor(Math.max(0, stat) * maxKiboBondInheritance);
  return {
    ...kibo,
    elements,
    actor: {
      ...actor,
      id: `${partner.id}/${id}`,
      flatAttack:
        (actor.flatAttack ?? 0) +
        inherit(attackPower(partner, partner.bonuses ?? {})),
      defense: (actor.defense ?? 0) + inherit(partner.defense ?? 0),
      maxHp: (actor.maxHp ?? 0) + inherit(partner.maxHp ?? 0),
    },
  };
}

const factorStats: Readonly<Partial<Record<string, StatSource>>> = {
  [unstoppable]: unstoppableStats,
  [shrewdFactor.name]: shrewdStats,
  [hedonism]: hedonismStats,
  [overheat]: overheatStats,
  [nonordinaryFactor.name]: nonordinaryStats,
  [natureFriend]: natureFriendStats,
};

export function kiboFactorModel(id: KiboId, factor: string) {
  const { innate, shiny } = kiboOptions[id];
  if (Object.hasOwn(factorStats, factor)) return "stats";
  if (factor !== innate.name && factor !== shiny.name) return undefined;
  if (factor === simpleFactor.name || factor === "鋼の魂") return undefined;
  return "effect";
}

export function configureKibo(
  id: KiboId,
  actor: Actor,
  factors: readonly string[],
  applyStatFactors = true,
): Kibo {
  const { kibo, elements } = kiboOptions[id];
  const sources = applyStatFactors
    ? factors.flatMap((factor) => {
        const source = factorStats[factor];
        return source ? [source] : [];
      })
    : [];
  const stats = equipActor(actor, sources);
  const defenseRate = sources.reduce(
    (total, source) => total + (source.defenseRate ?? 0),
    0,
  );
  const hpRate = sources.reduce(
    (total, source) => total + (source.hpRate ?? 0),
    0,
  );
  const validationActor = {
    ...stats,
    defense:
      actor.defense === undefined
        ? stats.defense
        : actor.defense * (1 + defenseRate),
    maxHp: actor.maxHp === undefined ? stats.maxHp : actor.maxHp * (1 + hpRate),
    validationFactors: factors,
  };
  const skills =
    id === "mofline" && !factors.includes(kiboOptions.mofline.shiny.name)
      ? kibo.skills.map((skill) => ({
          ...skill,
          cooldown:
            skill.cooldown === undefined
              ? undefined
              : skill.cooldown * impatience,
        }))
      : kibo.skills;
  return { ...kibo, actor: validationActor, elements, skills };
}
