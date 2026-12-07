import { type Combat, second } from "../combat.ts";
import { frameHits } from "../hits.ts";
import { intervalTimes } from "../timing.ts";
import {
  type Action,
  type Actor,
  type Character,
  partyTarget,
} from "../types.ts";

const radiance = "輝映";
const starResonance = "星の鳴響";
const starbornMoment = "星臨の刻";
const starRing = "星輝の環";

function grantRadiance(combat: Combat, actor: Actor): void {
  combat.buff({
    id: radiance,
    target: partyTarget,
    duration: 24,
    bonuses: {
      defensePenetration: combat.characterStageFor(actor) >= 4 ? 0.15 : 0.1,
    },
  });
}

function grantStarbornMoment(combat: Combat, actor: Actor): void {
  combat.buff({
    id: starbornMoment,
    target: actor.id,
    duration: 24,
    bonuses: { elementDamageBonus: 0.15 },
  });
}

const resonance: Action = {
  id: "resonance",
  name: "明耀たる光",
  category: "星響スキル",
  cooldown: 24,
  hits: frameHits(
    "neutral",
    [16, 22, 28, 34, 40, 46, 52, 58, 64],
    0.315,
    0.2,
    0.05,
  ).map((hit, index) => ({
    ...hit,
    grantsMarks: index === 0 ? "repeatLast" : undefined,
    onHit: (combat, actor) => {
      const stage = combat.characterStageFor(actor);
      if (stage >= 1) combat.gainFixedCharge(actor, 1);
      if (index === 0)
        combat.buff({
          id: starResonance,
          target: partyTarget,
          duration: 24,
          bonuses: { damageTaken: stage >= 4 ? 0.2 : 0.1 },
        });
    },
  })),
  onStart: (combat, actor) => {
    grantRadiance(combat, actor);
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
      combat.schedule(
        intervalTimes(5, 5, Math.floor(combat.duration / (5 * second))),
        () => combat.gainFixedCharge(actor, 2),
      );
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
