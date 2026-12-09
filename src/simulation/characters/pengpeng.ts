import type { Combat } from "../combat.ts";
import { frameHits, withFirstHit } from "../hits.ts";
import {
  type Action,
  type Actor,
  type Character,
  type Hit,
  partyTarget,
} from "../types.ts";

const elements = ["fire", "earth"] as const;
const earthMark = { earth: 1 };
const enhancedResonance = "ポンポン/蛟龍戯珠";
const chargedAttackBuff = "連珠拳！";
const buffDuration = 24;
const comboBuff = {
  id: chargedAttackBuff,
  category: "チャージ攻撃",
  duration: buffDuration,
  maxStacks: 3,
  bonuses: { damageBonus: 0.06 },
} as const;
const comboDebuff = {
  id: "進退自在",
  elements,
  duration: buffDuration,
  maxStacks: 8,
  bonuses: { elementDamageTaken: 0.02 },
};
const ultimateBuff = {
  id: "陰陽調和",
  duration: buffDuration,
  bonuses: { attackRate: 0.15 },
};

function normalFourthHit(combat: Combat, actor: Actor): void {
  const stage = combat.characterStageFor(actor);
  combat.buff({ ...comboBuff, target: partyTarget }, stage >= 1 ? 2 : 1);
  if (stage >= 4) combat.buff({ ...comboDebuff, target: partyTarget });
}

const normalCombo = [
  [
    ...frameHits("fire", [14], 0.336, 0.73, 0.1833),
    ...frameHits("fire", [35, 38, 41], 0.21, 0.36, 0.0888),
  ],
  frameHits("fire", [14], 0.63, 1.07, 0.2666),
  [
    ...frameHits("fire", [7, 10], 0.063, 0.2199, 0.0541),
    ...frameHits("fire", [18, 24, 30, 36, 42, 45], 0.105, 0.2199, 0.0541),
  ].map(
    (hit): Hit => ({
      ...hit,
      supportEffects: (combat, actor) => {
        const stage = combat.characterStageFor(actor);
        return [
          { buff: comboBuff, stacks: stage >= 1 ? 2 : 1 },
          ...(stage >= 4 ? [{ buff: comboDebuff }] : []),
        ];
      },
      onHit: normalFourthHit,
    }),
  ),
].map(
  (hits, index): Action => ({
    id: `normal-${index + 1}`,
    name: ["ポン流截拳 1・2段目", "ポン流截拳 3段目", "ポン流截拳 4段目"][
      index
    ],
    category: "通常攻撃",
    hits,
    transitionReference: hits.at(-1)?.at,
  }),
);

function resonanceHits(strengthened: boolean): readonly Hit[] {
  const frames = strengthened
    ? [7, 10, 14, 18, 22, 27, 31, 38, 58]
    : [28, 39, 51, 63, 73, 85, 97, 104, 127];
  return [
    ...frameHits("fire", frames.slice(0, 7), 0.315, 0.7599, 0.1888),
    ...frameHits("fire", frames.slice(7), 0.63, 0.7599, 0.1888),
  ];
}

const regularResonanceHits = resonanceHits(false);
const enhancedResonanceHits = resonanceHits(true);

const resonance: Action = {
  id: "resonance",
  name: "蛟龍戯珠",
  category: "星響スキル",
  cooldown: 20,
  grantsMarks: earthMark,
  hits: (combat, actor) =>
    combat.characterStageFor(actor) >= 1
      ? regularResonanceHits.map((hit) => ({
          ...hit,
          multiplier: hit.multiplier * 1.08,
        }))
      : regularResonanceHits,
};

const strengthenedResonance: Action = {
  ...resonance,
  name: "蛟龍戯珠（強化）",
  grantsMarks: { earth: 2 },
  hits: (combat, actor) => {
    const stage = combat.characterStageFor(actor);
    const hits = enhancedResonanceHits.map((hit) => ({
      ...hit,
      multiplier: hit.multiplier * (stage >= 1 ? 1.08 : 1),
    }));
    return withFirstHit(hits, {
      partyBuff: {
        id: resonance.name,
        elements,
        duration: buffDuration,
        bonuses: { elementDamageBonus: stage >= 2 ? 0.18 : 0.1 },
      },
    });
  },
  onStart: (combat) => combat.setResource(enhancedResonance, 0),
};

const derivedCharge: Action = {
  id: "derived-charge",
  name: "派生チャージ攻撃",
  category: "チャージ攻撃",
  supportEffects: [
    { buff: { id: "派生チャージ攻撃", duration: 0 }, charge: 2 },
  ],
  hits: [
    ...withFirstHit(frameHits("fire", [22], 0.63, 0.5699, 0.1433), {
      onHit: (combat, actor) =>
        combat.reduceActionCooldown(actor, resonance, 1),
    }),
    ...frameHits("fire", [41], 1.05, 0.5699, 0.1433),
    ...frameHits("fire", [45, 49, 53], 0.63, 0.5699, 0.1433),
  ],
  onStart: (combat) => {
    combat.setResource(enhancedResonance, 1);
    for (const { character } of combat.members)
      combat.gainFixedCharge(character.actor, 2);
  },
};

const ultimateHits = [
  ...withFirstHit(frameHits("fire", [157], 1.26, 0, 0.2981), {
    grantsMarks: { earth: 3 },
    partyBuff: {
      id: "猛虎撲食",
      elements,
      duration: buffDuration,
      bonuses: { elementDamageBonus: 0.2 },
    },
  }),
  ...frameHits("fire", [171, 187, 201, 214, 229, 240, 252], 1.26, 0, 0.2981),
];
const ultimateFinalHit = frameHits("fire", [261], 5.67, 0, 0.2981);
const tunedUltimateHits = [
  ...ultimateHits,
  ...withFirstHit(ultimateFinalHit, {
    grantsMarks: earthMark,
    supportEffects: [{ buff: ultimateBuff, target: "self" }],
    onHit: (combat, actor) =>
      combat.buff({ ...ultimateBuff, target: actor.id }),
  }),
];
const ultimate: Action = {
  id: "ultimate",
  name: "猛虎撲食",
  category: "星極スキル",
  battleClockPause: 2.5,
  chargeCost: 100,
  holdForBreak: true,
  hits: (combat, actor) =>
    combat.characterStageFor(actor) >= 6
      ? tunedUltimateHits
      : [...ultimateHits, ...ultimateFinalHit],
};

const normalToCharge = [...normalCombo, derivedCharge];

function supportsMain(combat: Combat): boolean {
  const mainElements = combat.main.character.elements;
  return elements.some((element) => mainElements.includes(element));
}

export const pengpeng: Character = {
  resonance,
  actor: {
    id: "pengpeng",
    name: "ポンポン",
    level: 100,
    baseAttack: 731,
    baseDefense: 162,
    baseHp: 3585,
    baseExStrength: 274,
    breakValue: 375,
    bonuses: { criticalRate: 0.05 },
    chargePerSecond: { active: 0.417, reserve: 0.2084 },
  },
  starBlessings: {
    baseAttack: 224,
    baseDefense: 89,
    baseHp: 1820,
    baseExStrength: 416,
  },
  elements,
  ultimate,
  jointAttack: { element: "fire", multiplier: 0.84, breakMultiplier: 0.4166 },
  normalAttack: normalCombo[0],
  onExit: {
    id: "exit",
    name: "かかってこい！",
    category: "星閃スキル",
    cooldown: 24,
    hits: withFirstHit(frameHits("fire", [23, 27, 31, 36], 0.63, 0.31, 0.077), {
      grantsMarks: earthMark,
    }),
  },
  wantsFieldTime: (combat, { character: { actor } }) =>
    (combat.ready(actor, resonance) &&
      (supportsMain(combat) || !combat.hasBuff(chargedAttackBuff))) ||
    (supportsMain(combat) &&
      combat.ready(actor, ultimate) &&
      !combat.hasBuff(ultimate.name)),
  rotation: (combat, { character: { actor }, isMain }, missingMarks) => {
    if (isMain && combat.readyDuringBreak(actor, ultimate)) return [ultimate];
    if (combat.ready(actor, resonance)) {
      if (combat.resource(enhancedResonance))
        return [strengthenedResonance, ultimate];
      if (!isMain && !supportsMain(combat) && missingMarks?.earth === 1)
        return [resonance];
      return [...normalToCharge, strengthenedResonance, ultimate];
    }
    if (combat.ready(actor, ultimate)) return [ultimate];
    return isMain ? normalToCharge : [];
  },
};
