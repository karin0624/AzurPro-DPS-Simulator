import { type Combat, second } from "../combat.ts";
import { evenHits, frameHits } from "../hits.ts";
import { framesPerSecond, intervalTimes } from "../timing.ts";
import type { Action, Actor, Character, Effect, Hit } from "../types.ts";

const bond = "縁結び";
const bondValue = "縁結び値";
const wind = "wind";
const chargeMotionDuration = 1.5;
const normalStageMotionDuration = 0.5;
const firstNormalHitFrame = 12;

function gainFlowerDance(combat: Combat, actor: Actor, stacks = 1): void {
  for (let stack = 0; stack < stacks; stack += 1) {
    combat.buff({
      id: "花舞",
      target: actor.id,
      duration: 4,
      maxStacks: 3,
      bonuses: { exCriticalRate: 0.065 },
    });
  }
}

function flowerDanceFromNormalAttacks(stages: number): Effect {
  return (combat, actor) =>
    combat.schedule(intervalTimes(0, normalStageMotionDuration, stages), () =>
      gainFlowerDance(combat, actor),
    );
}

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

function normalStageHits(
  stage: number,
  frames: readonly number[],
  multiplier: number,
  charge = 0,
): Hit[] {
  const startFrame = (stage - 1) * normalStageMotionDuration * framesPerSecond;
  return frameHits(
    wind,
    frames.map((frame) => startFrame + frame),
    multiplier,
    charge,
  );
}

const normalAttackHits = [
  ...normalStageHits(1, [firstNormalHitFrame], 0.42, 0.67),
  ...normalStageHits(2, [firstNormalHitFrame], 0.42, 0.2899),
  ...normalStageHits(2, [23, 28, 33], 0.21, 0.2899),
  ...normalStageHits(5, [31, 37, 43, 49, 55, 61, 67, 73], 0.336, 0.15).map(
    (hit, index) =>
      index === 0
        ? { ...hit, onHit: (combat: Combat) => combat.gainMarks(wind, 1) }
        : hit,
  ),
];
const normalAttack: Action = {
  id: "normal",
  name: "通常攻撃（5段）",
  category: "通常攻撃",
  motionDuration: normalStageMotionDuration * 5,
  onStart: flowerDanceFromNormalAttacks(5),
  hits: [
    ...normalAttackHits,
    ...normalStageHits(
      4,
      [firstNormalHitFrame],
      7.52 - normalAttackHits.reduce((total, hit) => total + hit.multiplier, 0),
    ),
  ],
};

const bondedNormalAttack: Action = {
  id: "bonded-normal",
  name: "通常攻撃（縁結び・3段）",
  category: "通常攻撃",
  motionDuration: normalStageMotionDuration * 3,
  onStart: flowerDanceFromNormalAttacks(3),
  hits: [
    ...normalStageHits(1, [13, 18, 23, 28, 33, 38], 0.21, 0.27),
    ...normalStageHits(1, [55, 60, 65], 0.42, 0.27),
    ...normalStageHits(2, [8, 13, 27, 32], 0.63, 0.2099),
    ...normalStageHits(2, [57, 63, 69, 75, 81, 87, 93, 99], 0.105, 0.2099),
    ...normalStageHits(3, [32, 38, 44, 50, 56], 0.42, 0.27),
  ],
};

const chargeHits = [
  ...frameHits(wind, [43, 48, 53, 58, 63], 0.315, 0.36),
  ...evenHits(wind, 1.15, 1.35, 2, 0.735, 0.36),
].map((hit) => ({ ...hit, onHit: gainBondValue }));

const chargedAttack: Action = {
  id: "charged",
  name: "チャージ攻撃",
  category: "チャージ攻撃",
  motionDuration: chargeMotionDuration,
  hits: chargeHits,
};

const enhancedChargedAttack: Action = {
  id: "enhanced-charged",
  name: "強化チャージ攻撃",
  category: "チャージ攻撃",
  motionDuration: chargeMotionDuration,
  hits: frameHits(wind, [20, 31, 36, 41, 46], 0.567, 0.43),
};

const specialChargedAttack: Action = {
  id: "special-charged",
  name: "特殊チャージ攻撃",
  category: "チャージ攻撃",
  motionDuration: 2,
  hits: evenHits(wind, 0.3, 1.8, 8, 0.42, 0.37).map((hit, index) => ({
    ...hit,
    consumes: index === 0 ? { wind: 1 } : undefined,
    onHit: gainBondValue,
  })),
};

const enhancedSpecialChargedAttack: Action = {
  id: "enhanced-special-charged",
  name: "強化特殊チャージ攻撃",
  category: "チャージ攻撃",
  motionDuration: 2,
  hits: evenHits(wind, 0.3, 1.8, 12, 0.378, 0.17).map((hit, index) =>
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
  motionDuration: 1,
  cooldown: 16,
  hits: [
    ...frameHits(wind, [15, 21, 27], 1.05, 0.36),
    ...frameHits(wind, [50, 55, 60, 65, 70], 0.63, 0.36),
  ].map((hit, index) =>
    index === 0 ? { ...hit, consumes: { light: 1 } } : hit,
  ),
};

const ultimateHits: Hit[] = [
  ...frameHits(wind, [136, 145, 151, 157, 163], 0.84),
  ...frameHits(wind, [219, 225, 231, 237], 1.68),
  ...frameHits(wind, [272, 278, 284], 1.68),
];
for (const index of [0, 5, 9])
  ultimateHits[index].consumes = { wind: 1, light: 1 };

const ultimate: Action = {
  id: "ultimate",
  name: "俗世の縁",
  category: "星極スキル",
  motionDuration: 3,
  chargeCost: 100,
  onStart: grantBond,
  hits: ultimateHits,
};

const entry: Action = {
  id: "entry",
  name: "仙風御さん",
  category: "星閃スキル",
  motionDuration: 1,
  cooldown: 24,
  hits: evenHits(wind, 0.25, 1, 8, 0.525, 0.4).map((hit, index) =>
    index === 7 ? { ...hit, consumes: { wind: 1 } } : hit,
  ),
};

const actor: Actor = {
  id: "tushan-xiaoyu",
  name: "塗山小玉",
  level: 100,
  chargePerSecond: { active: 0.417, reserve: 0.2084 },
  baseAttack: 795 + 352 + 650,
  flatAttack: 70,
  elementBonuses: { wind: 1.08 },
  actionBonuses: {
    通常攻撃: 0.2,
    チャージ攻撃: 0.2,
    星響スキル: 0.2,
    星極スキル: 0.2,
  },
  bonuses: {
    attackRate: 0.6,
    criticalRate: 0.05,
    exStrength: 466 + 462 + 270 + 120 + 320 + 330,
    exCriticalRate: 0.19,
  },
  onCast: (combat, actor, action) => {
    const isChargedAttack = action.category === "チャージ攻撃";
    if (action === resonance || action === ultimate) {
      gainFlowerDance(combat, actor, 3);
    }
    if (isChargedAttack) {
      const stacks = combat.buff({
        id: "超限·重锋",
        target: actor.id,
        duration: 15,
        maxStacks: 4,
        bonuses: { exStrength: 55 },
      });
      if (stacks === 4) {
        combat.buff({
          id: "超限·重锋 会心",
          target: actor.id,
          duration: 15,
          bonuses: { exCriticalRate: 0.1 },
        });
      }
    }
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
  onConsumeMarks: (combat, actor) => {
    combat.buff({
      id: "大空の調べ",
      target: actor.id,
      duration: 15,
      maxStacks: 3,
      bonuses: { exDamageBonus: 0.08 },
    });
  },
  onOverlimit: (combat, actor) => {
    combat.buff({
      id: "EX強度",
      target: actor.id,
      duration: 15,
      bonuses: { exCriticalRate: 0.1 },
    });
    combat.buff({
      id: "花ノ舞",
      target: actor.id,
      duration: 8,
      bonuses: { exStrengthRate: 0.2 },
    });
  },
};

export const tushanXiaoyu: Character = {
  actor,
  elements: [wind, "light"],
  normalAttack: (combat) =>
    combat.hasBuff(bond, actor.id) ? bondedNormalAttack : normalAttack,
  onEntry: entry,
  rotation: (combat) => {
    if (combat.ready(actor, ultimate))
      return [ultimate, specialChargedFollowUp];
    if (!combat.hasBuff(bond, actor.id)) return [chargedAttack];
    if (combat.ready(actor, resonance))
      return [resonance, specialChargedFollowUp];
    if (
      combat.countMarks(wind) &&
      combat.hasBuff(
        bond,
        actor.id,
        combat.time + bondedNormalAttack.motionDuration * second,
      )
    ) {
      return [bondedNormalAttack, specialChargedFollowUp];
    }
    return [enhancedChargedAttack];
  },
  wantedMarks: (combat) => {
    if (combat.ready(actor, ultimate)) return { wind: 3, light: 3 };
    if (!combat.hasBuff(bond, actor.id)) return {};
    if (combat.ready(actor, resonance)) return { light: 1, wind: 1 };
    return { wind: 1 };
  },
};
