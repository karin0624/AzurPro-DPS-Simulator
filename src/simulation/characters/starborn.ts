import type { Combat } from "../combat.ts";
import { frameHits } from "../hits.ts";
import type { Action, Actor, Character } from "../types.ts";
import { normalSequence } from "./normal-sequence.ts";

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

/** @see [Normal and charged attacks](https://promilia.wiki/content/v2/details/hero/199001.json.gz) */
const normals = normalSequence("躍動する星", [
  frameHits("neutral", [9], 0.315, 0.67, 0.1666),
  frameHits("neutral", [8, 23, 28, 33], 0.168, 0.33, 0.0812),
  [
    ...frameHits("neutral", [4, 9, 14], 0.105, 0.27, 0.0666),
    ...frameHits("neutral", [30, 35, 40], 0.21, 0.27, 0.0666),
  ],
  [
    ...frameHits("neutral", [8, 17], 0.21, 0.3799, 0.0937),
    ...frameHits("neutral", [26, 31], 0.315, 0.3799, 0.0937),
  ],
]);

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
  onStart: (combat, actor) => {
    if (combat.characterStageFor(actor) >= 2)
      grantStarbornMoment(combat, actor);
  },
};

const charged: Action = {
  id: "derived-charged",
  name: "派生チャージ攻撃",
  category: "チャージ攻撃",
  hits: frameHits(
    "neutral",
    [24, 30, 36, 42, 48, 54, 60, 66, 72],
    0.294,
    0.2199,
    0.0555,
  ).map((hit) => ({
    ...hit,
    onHit: (combat: Combat, actor: Actor) => {
      if (combat.characterStageFor(actor) >= 1)
        combat.gainFixedCharge(actor, 1);
    },
  })),
  partyBuffsOnStart: resonance.partyBuffsOnStart,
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
  /** @see [Clock pauses](../../../docs/specs/mechanics.md#星極スキルの停止時間) */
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
  onStart: (combat, actor) => {
    if (combat.characterStageFor(actor) < 6) return;
    for (const { character, kibo } of combat.members) {
      grantStarbornMoment(combat, character.actor);
      grantStarbornMoment(combat, kibo.actor);
    }
  },
};

export const starborn: Character = {
  ultimate,
  combos: {
    inputBounds: {},
    normalStages: 5,
    normalSequence: normals,
    actions: [charged],
    addChoices({ previous, add }) {
      if (previous === "normal-4") add(charged);
    },
    optimalCombos: [
      ["resonance"],
      ["ultimate"],
      ["resonance", "ultimate"],
      ["normal-1", "normal-2", "normal-3", "normal-4", "derived-charged"],
    ],
  },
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
  normalAttack: normals[0],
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
};
