import { gainFlowerDance } from "../anima.ts";
import type { Combat } from "../combat.ts";
import { castEquipment } from "../equipment.ts";
import {
  evenHits,
  firstHitTime,
  frameHits,
  lastHitTime,
  withFirstHit,
} from "../hits.ts";
import { attackInputDelay, framesPerSecond } from "../timing.ts";
import type { Action, Actor, Character, Hit, SupportEffect } from "../types.ts";

const bond = "縁結び";
const bondValue = "縁結び値";
const wind = "wind";
const firstNormalHitFrame = 12;
const overlimitBuff = {
  id: "千里の彼方に想い寄せ",
  duration: 15,
  bonuses: { exCriticalRate: 0.15 },
};
const attackBuff = (tuned: boolean) => ({
  id: "玉光尽きず",
  duration: 8,
  maxStacks: 4,
  bonuses: { attackRate: tuned ? 0.12 : 0.04 },
});
const bondBuff = (stage: number) => ({
  id: bond,
  duration: 10,
  bonuses: {
    exStrengthRate: 0.25,
    damageBonus: stage >= 1 ? 0.2 : 0,
    exDamageBonus: stage >= 6 ? 0.3 : 0,
  },
});

function attackEffect(stage: number, entry = false): SupportEffect {
  const tuned = stage >= 2;
  return {
    buff: attackBuff(tuned),
    target: "self",
    stacks: tuned && entry ? 4 : 1,
  };
}

const chargedEffects: NonNullable<Action["supportEffects"]> = (
  combat,
  actor,
) => [attackEffect(combat.characterStageFor(actor))];

function chargeWithBond(
  combat: Combat,
  actor: Actor,
  hits: readonly Hit[],
  amount: number,
): readonly Hit[] {
  if (combat.hasBuff(bond, actor.id)) return hits;
  const index = Math.ceil((100 - combat.resource(bondValue)) / amount) - 1;
  if (index < 0 || index >= hits.length) return hits;
  return hits.map((hit, hitIndex) =>
    hitIndex === index
      ? {
          ...hit,
          supportEffects: [
            { buff: bondBuff(combat.characterStageFor(actor)), target: "self" },
          ],
        }
      : hit,
  );
}

function grantBond(combat: Combat, actor: Actor): void {
  const stage = combat.characterStageFor(actor);
  const wasBonded = combat.hasBuff(bond, actor.id);
  combat.setResource(bondValue, 0);
  combat.buff({
    ...bondBuff(stage),
    target: actor.id,
  });
  if (stage >= 4 && !wasBonded) {
    const start = combat.time;
    combat.setResource(bond, start);
    const recover = (combat: Combat): void => {
      if (
        combat.resource(bond) !== start ||
        !combat.hasBuff(bond, actor.id, combat.time - 1)
      )
        return;
      combat.gainFixedCharge(actor, 3);
      if (combat.hasBuff(bond, actor.id)) combat.schedule(1, recover);
    };
    combat.schedule(1, recover);
  }
}

function gainBondValue(combat: Combat, actor: Actor, amount: number): void {
  if (combat.hasBuff(bond, actor.id)) return;
  const value = combat.resource(bondValue) + amount;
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
      combat.schedule(nextStages, (combat) =>
        combat.schedule(0, (combat) => continueNormalAttack(combat, actor)),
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
].map((hit) => ({
  ...hit,
  onHit: (combat: Combat, actor: Actor) =>
    gainBondValue(combat, actor, combat.characterStageFor(actor) >= 1 ? 8 : 5),
}));

const chargedAttack: Action = {
  id: "charged",
  name: "チャージ攻撃",
  category: "チャージ攻撃",
  supportEffects: chargedEffects,
  hits: (combat, actor) =>
    chargeWithBond(
      combat,
      actor,
      chargeHits,
      combat.characterStageFor(actor) >= 1 ? 8 : 5,
    ),
};

const enhancedChargedAttack: Action = {
  id: "enhanced-charged",
  name: "強化チャージ攻撃",
  category: "チャージ攻撃",
  supportEffects: chargedEffects,
  hits: frameHits(wind, [20, 31, 36, 41, 46], 0.567, 0.43, 0.1066),
};

function specialChargeHits(hits: Hit[], fillsBond = false): Action["hits"] {
  const baseHits = withFirstHit(hits, { consumes: { wind: 1 } });
  const tunedHits = withFirstHit(hits, {
    consumes: { wind: 2 },
    refundsMarks: { wind: 1 },
  });
  return (combat, actor) => {
    const selected =
      combat.characterStageFor(actor) >= 6 ? tunedHits : baseHits;
    return fillsBond ? chargeWithBond(combat, actor, selected, 5) : selected;
  };
}

const specialChargedAttack: Action = {
  id: "special-charged",
  name: "特殊チャージ攻撃",
  category: "チャージ攻撃",
  holdForBreak: true,
  supportEffects: chargedEffects,
  hits: specialChargeHits(
    evenHits(wind, 0.3, 1.8, 8, 0.42, 0.37, 0.0927).map((hit) => ({
      ...hit,
      onHit: (combat, actor) => gainBondValue(combat, actor, 5),
    })),
    true,
  ),
};

const enhancedSpecialChargedAttack: Action = {
  id: "enhanced-special-charged",
  name: "強化特殊チャージ攻撃",
  category: "チャージ攻撃",
  holdForBreak: true,
  supportEffects: chargedEffects,
  hits: specialChargeHits(evenHits(wind, 0.3, 1.8, 12, 0.378, 0.17, 0.0416)),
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
  battleClockPause: 2.12,
  chargeCost: 100,
  grantsMarks: (combat, actor) => ({
    light: combat.characterStageFor(actor) >= 4 ? 1 : 0,
  }),
  supportEffects: (combat, actor) => {
    const stage = combat.characterStageFor(actor);
    return [attackEffect(stage), { buff: bondBuff(stage), target: "self" }];
  },
  onStart: grantBond,
  hits: ultimateHits,
};

const entry: Action = {
  id: "entry",
  name: "仙風御さん",
  category: "星閃スキル",
  cooldown: 24,
  grantsMarks: (combat, actor) => ({
    wind: combat.characterStageFor(actor) >= 2 ? 1 : 0,
  }),
  supportEffects: (combat, actor) => [
    attackEffect(combat.characterStageFor(actor), true),
  ],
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
      const { buff, stacks } = attackEffect(
        combat.characterStageFor(actor),
        action === entry,
      );
      combat.buff({ ...buff, target: actor.id }, stacks);
    }
  },
  onOverlimitDamage: (combat, actor) => {
    if (combat.characterStageFor(actor) >= 6)
      combat.buff({ ...overlimitBuff, target: actor.id });
  },
  damageSupportEffects: (combat, actor) =>
    combat.characterStageFor(actor) >= 6
      ? [{ buff: overlimitBuff, target: "self", consumes: true }]
      : [],
};

export const tushanXiaoyu: Character = {
  resonance,
  chargedAttack: (combat) =>
    combat.hasBuff(bond, actor.id) ? enhancedChargedAttack : chargedAttack,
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
  protectsFollowUp: (previous, next) =>
    (next === specialChargedAttack || next === enhancedSpecialChargedAttack) &&
    (previous === ultimate ||
      previous === resonance ||
      previous === bondedNormalAttack),
  rotation: (combat, { character: { actor } }) => {
    if (
      combat.ready(actor, ultimate) &&
      !combat.shouldHoldForBreak(actor, ultimate)
    )
      return [ultimate, specialChargedFollowUp];
    const bonded = combat.hasBuff(bond, actor.id);
    const windMarks = combat.countMarks(wind);
    if (
      combat.ready(actor, resonance) &&
      (bonded ||
        (combat.characterStageFor(actor) >= 6 &&
          windMarks >= 2 &&
          combat.resource(bondValue) >= 60))
    )
      return [resonance, specialChargedFollowUp];
    if (!bonded) return [chargedAttack];
    if (windMarks) return [bondedNormalAttack, enhancedSpecialChargedAttack];
    return [enhancedChargedAttack];
  },
};
