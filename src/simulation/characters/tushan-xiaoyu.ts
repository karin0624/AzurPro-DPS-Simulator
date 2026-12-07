import { gainFlowerDance } from "../anima.ts";
import type { Combat } from "../combat.ts";
import { castEquipment } from "../equipment.ts";
import { evenHits, firstHitTime, frameHits, lastHitTime } from "../hits.ts";
import { attackInputDelay, framesPerSecond } from "../timing.ts";
import type { Action, Actor, Character, Hit } from "../types.ts";

const bond = "縁結び";
const bondValue = "縁結び値";
const wind = "wind";
const firstNormalHitFrame = 12;

function grantBond(combat: Combat, actor: Actor): void {
  combat.setResource(bondValue, 0);
  combat.buff({
    id: bond,
    target: actor.id,
    duration: 10,
    bonuses: { exStrengthRate: 0.25 },
  });
}

function gainBondValue(combat: Combat, actor: Actor): void {
  if (combat.hasBuff(bond, actor.id)) return;
  const value = combat.resource(bondValue) + 5;
  combat.setResource(bondValue, value);
  if (value >= 100) {
    grantBond(combat, actor);
    combat.gainMarks(wind, 2);
  }
}

function continueNormalAttack(combat: Combat, actor: Actor): void {
  gainFlowerDance(combat, actor);
  castEquipment(combat, actor, "通常攻撃");
}

function normalCombo(
  id: string,
  name: string,
  stages: readonly (readonly Hit[] | number)[],
) {
  const hits: Hit[] = [];
  const nextStages: number[] = [];
  let offset = 0;
  let transitionReference = 0;
  for (const [stageIndex, stage] of stages.entries()) {
    if (stageIndex > 0) nextStages.push(offset);
    if (typeof stage === "number") {
      offset += stage;
      continue;
    }
    const first = firstHitTime(stage);
    transitionReference = offset + first;
    hits.push(...stage.map((hit) => ({ ...hit, at: offset + hit.at })));
    offset += attackInputDelay(first, lastHitTime(stage));
  }
  return {
    id,
    name,
    category: "通常攻撃",
    hits,
    transitionReference,
    onStart: (combat, actor) => {
      gainFlowerDance(combat, actor);
      combat.schedule(nextStages, () =>
        combat.schedule(0, () => continueNormalAttack(combat, actor)),
      );
    },
  } satisfies Action;
}

const normalFirst = frameHits(wind, [firstNormalHitFrame], 0.42, 0.67, 0.1666);
const normalSecond = [
  ...frameHits(wind, [firstNormalHitFrame], 0.42, 0.2899, 0.0729),
  ...frameHits(wind, [23, 28, 33], 0.21, 0.2899, 0.0729),
];
const normalFifth = frameHits(
  wind,
  [31, 37, 43, 49, 55, 61, 67, 73],
  0.336,
  0.15,
  0.0385,
).map((hit, index) =>
  index === 0 ? { ...hit, grantsMarks: { wind: 1 } } : hit,
);
const normalThirdAndFourthMultiplier =
  7.52 -
  [...normalFirst, ...normalSecond, ...normalFifth].reduce(
    (total, hit) => total + hit.multiplier,
    0,
  );
const normalAttack = normalCombo("normal", "通常攻撃（5段）", [
  normalFirst,
  normalSecond,
  firstNormalHitFrame / framesPerSecond,
  frameHits(
    wind,
    [firstNormalHitFrame],
    normalThirdAndFourthMultiplier,
    0,
    5 * 0.0391 + 6 * 0.0625,
  ),
  normalFifth,
]);

const bondedNormalAttack = normalCombo(
  "bonded-normal",
  "通常攻撃（縁結び・3段）",
  [
    [
      ...frameHits(wind, [13, 18, 23, 28, 33, 38], 0.21, 0.27, 0.0666),
      ...frameHits(wind, [55, 60, 65], 0.42, 0.27, 0.0666),
    ],
    [
      ...frameHits(wind, [8, 13, 27, 32], 0.63, 0.2099, 0.052),
      ...frameHits(
        wind,
        [57, 63, 69, 75, 81, 87, 93, 99],
        0.105,
        0.2099,
        0.052,
      ),
    ],
    frameHits(wind, [32, 38, 44, 50, 56], 0.42, 0.27, 0.0666),
  ],
);
const chargeHits = [
  ...frameHits(wind, [43, 48, 53, 58, 63], 0.315, 0.36, 0.0892),
  ...evenHits(wind, 1.15, 1.35, 2, 0.735, 0.36, 0.0892),
].map((hit) => ({ ...hit, onHit: gainBondValue }));

const chargedAttack: Action = {
  id: "charged",
  name: "チャージ攻撃",
  category: "チャージ攻撃",
  hits: chargeHits,
};

const enhancedChargedAttack: Action = {
  id: "enhanced-charged",
  name: "強化チャージ攻撃",
  category: "チャージ攻撃",
  hits: frameHits(wind, [20, 31, 36, 41, 46], 0.567, 0.43, 0.1066),
};

const specialChargedAttack: Action = {
  id: "special-charged",
  name: "特殊チャージ攻撃",
  category: "チャージ攻撃",
  holdForBreak: true,
  hits: evenHits(wind, 0.3, 1.8, 8, 0.42, 0.37, 0.0927).map((hit, index) => ({
    ...hit,
    consumes: index === 0 ? { wind: 1 } : undefined,
    onHit: gainBondValue,
  })),
};

const enhancedSpecialChargedAttack: Action = {
  id: "enhanced-special-charged",
  name: "強化特殊チャージ攻撃",
  category: "チャージ攻撃",
  holdForBreak: true,
  hits: evenHits(wind, 0.3, 1.8, 12, 0.378, 0.17, 0.0416).map((hit, index) =>
    index === 0 ? { ...hit, consumes: { wind: 1 } } : hit,
  ),
};

function specialChargedFollowUp(combat: Combat): Action {
  return combat.hasBuff(bond, actor.id)
    ? enhancedSpecialChargedAttack
    : specialChargedAttack;
}

const resonance: Action = {
  id: "resonance",
  name: "千重の花影",
  category: "星響スキル",
  cooldown: 16,
  hits: [
    ...frameHits(wind, [15, 21, 27], 1.05, 0.36, 0.0895),
    ...frameHits(wind, [50, 55, 60, 65, 70], 0.63, 0.36, 0.0895),
  ].map((hit, index) =>
    index === 0 ? { ...hit, consumes: { light: 1 } } : hit,
  ),
};

const ultimateHits: Hit[] = [
  ...frameHits(wind, [136, 145, 151, 157, 163], 0.84, 0, 0.1909),
  ...frameHits(wind, [219, 225, 231, 237], 1.68, 0, 0.1909),
  ...frameHits(wind, [272, 278, 284], 1.68, 0, 0.1909),
];
for (const index of [0, 5, 9])
  ultimateHits[index].consumes = { wind: 1, light: 1 };

const ultimate: Action = {
  id: "ultimate",
  name: "俗世の縁",
  category: "星極スキル",
  chargeCost: 100,
  onStart: grantBond,
  hits: ultimateHits,
};

const entry: Action = {
  id: "entry",
  name: "仙風御さん",
  category: "星閃スキル",
  cooldown: 24,
  hits: evenHits(wind, 0.25, 1, 8, 0.525, 0.4, 0.0989).map((hit, index) =>
    index === 7 ? { ...hit, consumes: { wind: 1 } } : hit,
  ),
};

const actor: Actor = {
  id: "tushan-xiaoyu",
  name: "塗山小玉",
  level: 100,
  chargePerSecond: { active: 0.417, reserve: 0.2084 },
  baseAttack: 795,
  baseHp: 3752,
  baseExStrength: 466,
  breakValue: 375,
  bonuses: { criticalRate: 0.05 },
  onCast: (combat, actor, action) => {
    const isChargedAttack = action.category === "チャージ攻撃";
    if (isChargedAttack || action === ultimate || action === entry) {
      combat.buff({
        id: "玉光尽きず",
        target: actor.id,
        duration: 8,
        maxStacks: 4,
        bonuses: { attackRate: 0.04 },
      });
    }
  },
};

export const tushanXiaoyu: Character = {
  jointAttack: { element: "wind", multiplier: 0.84, breakMultiplier: 0.5 },
  actor,
  ultimate,
  starBlessings: {
    baseAttack: 232,
    baseHp: 1780,
    baseExStrength: 462,
  },
  elements: [wind, "light"],
  normalAttack: (combat) =>
    combat.hasBuff(bond, actor.id) ? bondedNormalAttack : normalAttack,
  onEntry: entry,
  rotation: (combat) => {
    if (
      combat.ready(actor, ultimate) &&
      !combat.shouldHoldForBreak(actor, ultimate)
    )
      return [ultimate, specialChargedFollowUp];
    if (!combat.hasBuff(bond, actor.id)) return [chargedAttack];
    if (combat.ready(actor, resonance))
      return [resonance, specialChargedFollowUp];
    if (combat.countMarks(wind))
      return [bondedNormalAttack, enhancedSpecialChargedAttack];
    return [enhancedChargedAttack];
  },
};
