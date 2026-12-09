import type { Combat } from "../combat.ts";
import { frameHits } from "../hits.ts";
import type { Action, Actor, Character } from "../types.ts";

const radiance = "輝映";
const starResonance = "星の鳴響";
const starbornMoment = "星臨の刻";
const starRing = "星輝の環";
const momentBuff = {
  id: starbornMoment,
  duration: 24,
  bonuses: { elementDamageBonus: 0.15 },
};

function grantStarbornMoment(combat: Combat, actor: Actor): void {
  combat.buff({ ...momentBuff, target: actor.id });
}

const resonance: Action = {
  id: "resonance",
  name: "明耀たる光",
  category: "星響スキル",
  cooldown: 24,
  hits: (combat, actor) => {
    const stage = combat.characterStageFor(actor);
    return frameHits(
      "neutral",
      [16, 22, 28, 34, 40, 46, 52, 58, 64],
      0.315,
      0.2,
      0.05,
    ).map((hit, index) => ({
      ...hit,
      grantsMarks: index === 0 ? "repeatLast" : undefined,
      onHit:
        stage >= 1
          ? (combat, actor) => combat.gainFixedCharge(actor, 1)
          : undefined,
      partyBuff:
        index === 0
          ? {
              id: starResonance,
              duration: 24,
              bonuses: { damageTaken: stage >= 4 ? 0.2 : 0.1 },
            }
          : undefined,
    }));
  },
  partyBuffsOnStart: (combat, actor) => [
    {
      id: radiance,
      duration: 24,
      bonuses: {
        defensePenetration: combat.characterStageFor(actor) >= 4 ? 0.15 : 0.1,
      },
    },
  ],
  supportEffects: (combat, actor) =>
    combat.characterStageFor(actor) >= 2
      ? [{ buff: momentBuff, target: "self" }]
      : [],
  onStart: (combat, actor) => {
    if (combat.characterStageFor(actor) >= 2)
      grantStarbornMoment(combat, actor);
  },
};

const ultimateHits = [
  ...frameHits("neutral", [103], 1.365, 0, 0.2083),
  ...frameHits("neutral", [118], 2.625, 0, 0.2083),
  ...frameHits("neutral", [125, 130, 135, 140], 1.05, 0, 0.2083),
];
const ultimate: Action = {
  id: "ultimate",
  name: "遥かなる星の導き",
  category: "星極スキル",
  battleClockPause: 0.6,
  chargeCost: 100,
  hits: (combat, actor) => {
    const stage = combat.characterStageFor(actor);
    return ultimateHits.map((hit, index) => ({
      ...hit,
      multiplier: hit.multiplier * (stage >= 6 ? 1.25 : stage >= 1 ? 1.1 : 1),
      grantsMarks: index === ultimateHits.length - 1 ? "repeatLast" : undefined,
      onHit:
        index === 0 && stage >= 6
          ? (combat, actor) => combat.gainFixedCharge(actor, 5)
          : undefined,
    }));
  },
  supportEffects: (combat, actor) =>
    combat.characterStageFor(actor) >= 6
      ? [
          {
            buff: momentBuff,
            targets: combat.members.flatMap(({ character, kibo }) => [
              character.actor.id,
              kibo.actor.id,
            ]),
          },
        ]
      : [],
  onStart: (combat, actor) => {
    if (combat.characterStageFor(actor) < 6) return;
    for (const { character, kibo } of combat.members) {
      grantStarbornMoment(combat, character.actor);
      grantStarbornMoment(combat, kibo.actor);
    }
  },
};

export const starborn: Character = {
  resonance,
  actor: {
    id: "starborn",
    name: "星臨者",
    level: 100,
    baseAttack: 646,
    baseHp: 3572,
    baseDefense: 155,
    baseExStrength: 280,
    breakValue: 375,
    bonuses: { criticalRate: 0.05 },
    chargePerSecond: { active: 0.417, reserve: 0.2084 },
  },
  starBlessings: {
    baseAttack: 220,
    baseHp: 1820,
    baseDefense: 89,
    baseExStrength: 423,
  },
  elements: ["neutral"],
  jointAttack: {
    element: "neutral",
    multiplier: 0.84,
    breakMultiplier: 0.3333,
  },
  normalAttack: {
    id: "normal-1",
    name: "躍動する星 1段目",
    category: "通常攻撃",
    hits: frameHits("neutral", [9], 0.315, 0.67, 0.1666),
  },
  onBattleStart: (combat, actor) => {
    if (combat.characterStageFor(actor) >= 2)
      combat.scheduleEvery(5, (combat) => combat.gainFixedCharge(actor, 2));
  },
  onExit: {
    id: "exit",
    name: starRing,
    category: "星閃スキル",
    cooldown: 24,
    grantsMarksOnEnd: "repeatLast",
    partyBuffOnEnd: {
      id: starRing,
      duration: 24,
      bonuses: { attackRate: 0.105 },
    },
  },
  wantsFieldTime: (combat, { character: { actor } }) =>
    !combat.hasBuff(radiance) || combat.ready(actor, ultimate),
  rotation: (combat, { character: { actor } }) => {
    if (combat.ready(actor, resonance))
      return [
        resonance,
        (combat) => (combat.ready(actor, ultimate) ? ultimate : []),
      ];
    return combat.ready(actor, ultimate) ? [ultimate] : [];
  },
};
