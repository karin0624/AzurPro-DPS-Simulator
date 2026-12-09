import type { Combat } from "../combat.ts";
import { frameHits, withFirstHit } from "../hits.ts";
import { intervalTimes } from "../timing.ts";
import {
  type Action,
  type Actor,
  type Character,
  partyTarget,
} from "../types.ts";

const wisdom = "知恵のアウラ";
const runningWater = "流水のアウラ";
const courage = "勇気のアウラ";
const oath = "万霊の誓約";
const prayer = "シャーマンの祈り";
const exitHealTimes = intervalTimes(2, 2, 6);
const courageBuff = {
  id: courage,
  duration: 6,
  bonuses: { defenseReduction: 0.2 },
};
const oathBuff = {
  id: oath,
  duration: 24,
  bonuses: { criticalRate: 0.21 },
};
const prayerBuff = (actor: Actor, stage: number) => ({
  id: prayer,
  duration: 24,
  bonuses: {
    criticalDamageBonus:
      Math.min(0.3, (15 + Math.floor((actor.baseHp ?? 0) / 1000)) / 100) +
      (stage >= 6 ? 0.3 : 0),
  },
});

const waterMark = {
  grantsMarks: { water: 1 },
  partyBuff: {
    id: runningWater,
    duration: 24,
    bonuses: { defenseReduction: 0.21 },
  },
};

const charge: Action = {
  id: "charged-2",
  name: "チャージ攻撃（2段階）",
  category: "チャージ攻撃",
  hits: withFirstHit(
    [
      ...frameHits("water", [33], 1.47, 1.4299, 0.3562),
      ...frameHits("water", [39, 45, 51], 0.42, 1.4299, 0.3562),
    ],
    waterMark,
  ),
};
const fullCharge: Action = {
  id: "charged-3",
  name: "チャージ攻撃（3段階）",
  category: "チャージ攻撃",
  hits: [
    ...frameHits("water", [18, 24, 30, 36], 0.525, 0.7599, 0.1898),
    { ...frameHits("water", [42], 1.68, 0.7599, 0.1898)[0], ...waterMark },
    ...frameHits("water", [48, 54, 60, 66], 0.315, 0.7599, 0.1898),
  ],
};

const resonance: Action = {
  id: "resonance",
  name: "秘流の源",
  category: "星響スキル",
  cooldown: 24,
  maxCharges: 2,
  hits: frameHits("water", [30], 3.36),
  partyBuffsOnStart: (combat, actor) => {
    const buffs = [
      {
        id: wisdom,
        duration: 24,
        bonuses: {
          criticalRate: Math.min(
            0.2,
            (10 + Math.floor((actor.baseHp ?? 0) / 1600)) / 100,
          ),
        },
      },
    ];
    return combat.characterStageFor(actor) >= 1
      ? [
          ...buffs,
          {
            id: "大いなる神霊の加護",
            duration: 24,
            bonuses: { criticalDamageBonus: 0.2 },
          },
        ]
      : buffs;
  },
};

function hitWithCourage(
  combat: Combat,
  actor: Actor,
  multiplier: number,
): void {
  combat.hit({ element: "ice", multiplier });
  if (combat.characterStageFor(actor) >= 6)
    combat.buff({ ...courageBuff, target: partyTarget });
}

const ultimate: Action = {
  id: "ultimate",
  name: oath,
  category: "星極スキル",
  battleClockPause: 2.63,
  chargeCost: 100,
  hits: withFirstHit(frameHits("water", [192], 3.15, 0, 1.9416), {
    consumes: (marks) => (marks.water ? { water: 1 } : { ice: 1 }),
    supportEffects: [{ buff: oathBuff, consumes: true }],
    onConsumeMarks: (combat) =>
      combat.buff({ ...oathBuff, target: partyTarget }),
  }),
  grantsMarksOnEnd: { ice: 1 },
  supportEffects: (combat, actor) =>
    combat.characterStageFor(actor) >= 6
      ? [{ buff: courageBuff, at: "end" }]
      : [],
  onEnd: (combat, actor) => {
    const summonedAt = combat.time;
    combat.setResource(courage, summonedAt);
    hitWithCourage(combat, actor, 3.57);
    const attacks = [0.588, 0.735, 0.84];
    for (const [index, at] of intervalTimes(3, 3, 13).entries())
      combat.schedule(at, (combat) => {
        if (combat.resource(courage) === summonedAt)
          hitWithCourage(combat, actor, attacks[index % attacks.length]);
      });
  },
};

const exit: Action = {
  id: "exit",
  name: "幽浪の囁き",
  category: "星閃スキル",
  cooldown: 24,
  healsParty: exitHealTimes,
  supportEffects: (combat, actor) =>
    exitHealTimes.flatMap((at) => {
      const stage = combat.characterStageFor(actor);
      return [
        { buff: prayerBuff(actor, stage), at },
        ...(stage >= 2
          ? [
              {
                buff: { id: "幽浪の囁き", duration: 0 },
                at,
                target: "field" as const,
                charge: 5,
              },
            ]
          : []),
      ];
    }),
  onStart: (combat, actor) => {
    const stage = combat.characterStageFor(actor);
    combat.schedule(exitHealTimes, (combat) => {
      combat.healParty(actor, "星閃スキル");
      if (stage >= 2 && combat.active)
        combat.gainFixedCharge(combat.active.character.actor, 5);
      if (stage >= 4) combat.gainFixedCharge(actor, 1);
      combat.buff({ ...prayerBuff(actor, stage), target: partyTarget });
    });
  },
};

export const luruka: Character = {
  resonance,
  actor: {
    id: "luruka",
    name: "ルルカ",
    level: 100,
    baseAttack: 750,
    baseHp: 3947,
    baseDefense: 165,
    baseExStrength: 238,
    breakValue: 375,
    bonuses: { criticalRate: 0.05 },
    chargePerSecond: { active: 0.417, reserve: 0.2084 },
  },
  elements: ["water", "ice"],
  jointAttack: { element: "water", multiplier: 0.84, breakMultiplier: 0.5416 },
  starBlessings: { baseAttack: 420, baseHp: 2100, baseDefense: 91 },
  normalAttack: {
    id: "normal-1",
    name: "さざなみの舞 1段目",
    category: "通常攻撃",
    hits: frameHits("water", [12, 18], 0.21, 0.37, 0.0916),
  },
  onExit: exit,
  wantsFieldTime: (combat, { character: { actor } }) =>
    !combat.hasBuff(wisdom) || combat.ready(actor, ultimate),
  supportRotations: (combat, { character: { actor } }) =>
    combat.ready(actor, resonance) &&
    combat.hasBuff(wisdom) &&
    combat.hasBuff(runningWater)
      ? [[resonance, charge]]
      : [],
  rotation: (combat, { character: { actor } }, missing) => {
    const useUltimate = (combat: Combat): Action[] => {
      if (!combat.ready(actor, ultimate)) return [];
      return combat.characterStageFor(actor) >= 4
        ? [ultimate, fullCharge]
        : [ultimate];
    };
    if (
      combat.ready(actor, resonance) &&
      (!combat.hasBuff(wisdom) ||
        !combat.hasBuff(runningWater) ||
        missing?.water)
    )
      return [resonance, charge, useUltimate];
    return useUltimate(combat);
  },
};
