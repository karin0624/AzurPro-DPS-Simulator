import type { Combat } from "./combat.ts";
import { attackPower } from "./damage.ts";
import { evenHits, frameHits, intervalHits } from "./hits.ts";
import {
  type KiboFactorId,
  type KiboId,
  kiboCatalog,
  kiboFactors,
} from "./kibo-catalog.ts";
import { applyKiboFactors } from "./kibo-factors.ts";
import { buildCatalogKiboSkills, kiboSkillCooldown } from "./kibo-skills.ts";
import { applyCatalogKiboTraits } from "./kibo-traits.ts";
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
} from "./types.ts";

const burstingSweetness = "弾ける甘さ";
function applyTargetedBuffs(
  buffs: (combat: Combat, actor: Actor) => readonly Buff[],
): Effect {
  return (combat, actor) => {
    for (const buff of buffs(combat, actor)) combat.buff(buff);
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
function developedKiboActor(
  id: KiboId,
  traits?: Pick<Actor, "bonuses" | "onDamage">,
): Actor {
  const { name, growth, development } = kiboCatalog[id];
  const {
    baseAttack,
    baseDefense,
    baseHp,
    baseExStrength,
    breakValue,
    criticalRate,
  } = growth;
  return equipActor(
    {
      id,
      name,
      ...traits,
      level: 100,
      baseAttack: baseAttack * maxKiboPotential,
      baseDefense: baseDefense * maxKiboPotential,
      baseHp: baseHp * maxKiboPotential,
      baseExStrength: baseExStrength * maxKiboPotential,
      breakValue: (breakValue + development.breakValue) * maxKiboPotential,
    },
    [
      {
        flatAttack: development.flatAttack,
        flatHp: development.flatHp,
        flatDefense: development.flatDefense,
        bonuses: {
          criticalRate:
            criticalRate + maxKiboCriticalPotential + development.criticalRate,
          ...(development.exStrength
            ? { exStrength: development.exStrength * maxKiboPotential }
            : {}),
          ...(development.exCriticalRate
            ? { exCriticalRate: development.exCriticalRate }
            : {}),
        },
      },
    ],
  );
}

const morphoreKibo: Kibo = {
  jointAttack: {
    name: "霊蝶の舞",
    hit: { element: "wind", multiplier: 6.529, breakMultiplier: 0.1 },
  },
  actor: developedKiboActor("morphore"),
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
    onStart: applyTargetedBuffs((combat, actor) => {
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
  actor: developedKiboActor("froglemi"),
  planSupport: () => ({ special: "whenActive" }),
  special: {
    id: "special",
    name: "暴風の音域",
    category: "特殊スキル",
    cooldown: 24,
    grantsMarks: { wind: 1 },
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

const chargedLight = "チャージ耀星";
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
  actor: developedKiboActor("mofline"),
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
        combat.buff({ ...burstingSweetnessBuff, target: actor.id }),
    })),
    grantsMarks: { light: 2 },
  },
  skills: [
    {
      id: "charged-light",
      name: chargedLight,
      category: "スキル",
      cooldown: 1,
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
      cooldown: 5,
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
  actor: developedKiboActor("dragblaze"),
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
    onStart: applyTargetedBuffs((combat, actor) => {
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
  actor: developedKiboActor("dream-nine-tail"),
  planSupport: (combat) => ({
    special: combat.hasBuff(connectedFate) ? undefined : "requestFieldTime",
  }),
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
const lulunefiKibo: Kibo = {
  jointAttack: {
    name: "ルルネフィの突撃",
    hit: { element: "lightning", multiplier: 6.529, breakMultiplier: 0.1 },
  },
  actor: developedKiboActor("lulunefi"),
  planSupport: (combat, { character }) => ({
    special: combat.hasBuff(lulunefiMovement, character.actor.id)
      ? undefined
      : "requestFieldTime",
  }),
  special: {
    id: "special",
    name: lulunefiMovement,
    category: "特殊スキル",
    cooldown: 24,
    grantsMarks: { lightning: 1 },
    onStart: applyTargetedBuffs((combat, actor) => {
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
  actor: developedKiboActor("amaltheia", {
    onDamage: (combat) => {
      for (const target of heavyWaveTargets(combat))
        combat.buff({ ...heavyWaveBuff, target });
    },
  }),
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
const trangoKibo: Kibo = {
  actor: developedKiboActor("trango"),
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
  actor: developedKiboActor("black-white-wuan"),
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
  actor: developedKiboActor("giganshaura"),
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
    onStart: applyTargetedBuffs((combat, actor) => {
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
  actor: developedKiboActor("cloneck"),
  jointAttack: {
    name: "クローネックの尻尾なぎ払い",
    hit: { element: "wood", multiplier: 6.529, breakMultiplier: 0.1 },
  },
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
  actor: developedKiboActor("radiva", {
    bonuses: { damageBonus: 0.07 },
  }),
  jointAttack: {
    name: "ラディーバの突撃",
    hit: { element: "lightning", multiplier: 6.529, breakMultiplier: 0.1 },
  },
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
  actor: developedKiboActor("gayaku"),
  jointAttack: {
    name: "ガヤックの突進",
    hit: { element: "earth", multiplier: 6.529, breakMultiplier: 0.1 },
  },
  planSupport: () => ({ special: "whenActive" }),
  special: {
    id: "special",
    name: guardianField,
    category: "特殊スキル",
    cooldown: 24,
    grantsMarks: { earth: 1 },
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
const burnoutBuff: PartyBuff = {
  id: burnout,
  duration: 16,
  maxStacks: 10,
  bonuses: { defenseReduction: 0.016 },
};
const dyingLightStarmieKibo: Kibo = {
  actor: developedKiboActor("dying-light-starmie"),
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
    onStart: (combat, actor) => {
      combat.setResource(`${actor.id}/${starlight}`, 0);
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
        combat.applyDamageOverTime(6);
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
  actor: developedKiboActor("karabird"),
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

const existingKibos: Partial<Record<KiboId, { kibo: Kibo; summary: string }>> =
  {
    morphore: { kibo: morphoreKibo, summary: "風の刻印・風属性のEX強度" },
    froglemi: { kibo: froglemiKibo, summary: "風の刻印・味方のEX強化" },
    mofline: { kibo: moflineKibo, summary: "光の刻印を2つ供給" },
    dragblaze: {
      kibo: dragblazeKibo,
      summary: "火属性のパートナーの会心率・会心ダメージ",
    },
    "dream-nine-tail": {
      kibo: dreamNineTailKibo,
      summary: "火の刻印・味方の火属性ダメージ",
    },
    lulunefi: { kibo: lulunefiKibo, summary: "雷の刻印・味方の雷属性ダメージ" },
    amaltheia: { kibo: amaltheiaKibo, summary: "味方の水・光属性ダメージ" },
    trango: {
      kibo: trangoKibo,
      summary: "光の刻印・味方の攻撃力と光属性EXダメージ",
    },
    "black-white-wuan": {
      kibo: blackWhiteWuanKibo,
      summary: "闇の刻印・味方の会心率と会心ダメージ",
    },
    giganshaura: {
      kibo: giganshauraKibo,
      summary: "地属性のパートナーの攻撃力",
    },
    cloneck: {
      kibo: cloneckKibo,
      summary: "木の刻印・味方の会心率と会心ダメージ",
    },
    radiva: { kibo: radivaKibo, summary: "雷の刻印・敵の被ダメージ増加" },
    gayaku: {
      kibo: gayakuKibo,
      summary: "地の刻印・味方の会心率と会心ダメージ",
    },
    "dying-light-starmie": {
      kibo: dyingLightStarmieKibo,
      summary: "敵の防御力低下",
    },
    karabird: { kibo: karabirdKibo, summary: "敵の火属性被ダメージ増加" },
  };

export type { KiboId } from "./kibo-catalog.ts";

function catalogFactor(id: KiboFactorId) {
  return { id, ...kiboFactors[id] };
}

const existingSkills = new Map(
  Object.values(existingKibos).flatMap(({ kibo }) =>
    kibo.skills.map((skill) => [skill.name, skill] as const),
  ),
);

function kiboOption(id: KiboId) {
  const row = kiboCatalog[id];
  const original = existingKibos[id];
  const kibo: Kibo =
    original?.kibo ??
    applyCatalogKiboTraits(row.gameId, {
      actor: developedKiboActor(id),
      ...buildCatalogKiboSkills(row.gameId, existingSkills),
    });
  return {
    kibo,
    elements: row.elements,
    summary: original?.summary ?? row.battleEffects.join("・"),
    role: row.role,
    battleEffects: row.battleEffects,
    aliases: row.aliases,
    number: row.number,
    innate: catalogFactor(row.innate),
    shiny: catalogFactor(row.shiny),
    shinyFactors: row.shinyChoices.map(catalogFactor),
  };
}

export const kiboOptions = Object.fromEntries(
  (Object.keys(kiboCatalog) as KiboId[]).map((id) => [id, kiboOption(id)]),
) as Record<KiboId, ReturnType<typeof kiboOption>>;

export function resolveKiboShiny(id: KiboId, shinyId?: string | null) {
  const { shinyFactors, shiny } = kiboOptions[id];
  return shinyFactors.find((factor) => factor.id === shinyId) ?? shiny;
}

export function equipKibo(
  id: KiboId,
  partner: Actor,
  shinyId?: string | null,
): Kibo {
  const { kibo, elements, innate } = kiboOptions[id];
  const { actor } = kibo;
  const equipped = applyKiboFactors(
    { ...kibo, elements },
    { ...actor, id: `${partner.id}/${id}` },
    [innate.name, resolveKiboShiny(id, shinyId).name],
    { defense: actor.baseDefense, hp: actor.baseHp },
  );
  const inherit = (stat: number) =>
    Math.floor(Math.max(0, stat) * maxKiboBondInheritance);
  return {
    ...equipped,
    actor: {
      ...equipped.actor,
      flatAttack:
        (equipped.actor.flatAttack ?? 0) +
        inherit(attackPower(partner, partner.bonuses ?? {})),
      defense: (equipped.actor.defense ?? 0) + inherit(partner.defense ?? 0),
      maxHp: (equipped.actor.maxHp ?? 0) + inherit(partner.maxHp ?? 0),
    },
  };
}

export { factorModel as kiboFactorModel } from "./kibo-factors.ts";

export function configureKibo(
  id: KiboId,
  actor: Actor,
  factors: readonly string[],
  applyStatFactors = true,
): Kibo {
  const { kibo, elements } = kiboOptions[id];
  return applyKiboFactors(
    { ...kibo, elements },
    actor,
    factors,
    applyStatFactors ? { defense: actor.defense, hp: actor.maxHp } : undefined,
  );
}
