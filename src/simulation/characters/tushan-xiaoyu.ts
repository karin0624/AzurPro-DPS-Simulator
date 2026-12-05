import type { Combat } from "../combat.ts";
import { evenHits, frameHits } from "../hits.ts";
import type { Action, Actor, Character, Hit } from "../types.ts";

const bond = "縁結び";
const bondValue = "縁結び値";
const wind = "wind";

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

const chargeHits = [
  ...frameHits(wind, [43, 48, 53, 58, 63], 0.315, 0.36),
  ...evenHits(wind, 1.15, 1.35, 2, 0.735, 0.36),
].map((hit) => ({ ...hit, onHit: gainBondValue }));

const chargedAttack: Action = {
  id: "charged",
  name: "チャージ攻撃",
  category: "チャージ攻撃",
  duration: 1.5,
  hits: chargeHits,
};

const enhancedChargedAttack: Action[] = [0.7, 0.5, 0.7, 1].map(
  (duration, index) => ({
    id: `enhanced-charged-${index + 1}`,
    name: `強化チャージ攻撃 ${index + 1}段目`,
    category: "チャージ攻撃",
    duration,
    hits: evenHits(
      wind,
      duration * 0.5,
      duration,
      index === 3 ? 2 : 1,
      0.567,
      0.43,
    ),
    onEnd: index === 3 ? (combat) => combat.gainMarks(wind, 2) : undefined,
  }),
);

const specialChargedAttack: Action = {
  id: "enhanced-special-charged",
  name: "強化特殊チャージ攻撃",
  category: "チャージ攻撃",
  duration: 2,
  hits: evenHits(wind, 0.3, 1.8, 12, 0.378, 0.17).map((hit, index) =>
    index === 0 ? { ...hit, consumes: { wind: 1 } } : hit,
  ),
};

const resonance: Action = {
  id: "resonance",
  name: "千重の花影",
  category: "星響スキル",
  duration: 1,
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
  duration: 4.8,
  chargeCost: 100,
  onStart: grantBond,
  hits: ultimateHits,
};

const entry: Action = {
  id: "entry",
  name: "仙風御さん",
  category: "星閃スキル",
  duration: 1,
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
    const increasesAttack =
      action === chargedAttack ||
      action === enhancedChargedAttack[0] ||
      action === specialChargedAttack ||
      action === ultimate ||
      action === entry;
    if (action === resonance || action === ultimate) {
      for (let stack = 0; stack < 3; stack += 1) {
        combat.buff({
          id: "花舞",
          target: actor.id,
          duration: 4,
          maxStacks: 3,
          bonuses: { exCriticalRate: 0.065 },
        });
      }
    }
    if (
      action === chargedAttack ||
      action === enhancedChargedAttack[0] ||
      action === specialChargedAttack
    ) {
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
    if (increasesAttack) {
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
  normalAttack: {
    id: "normal",
    name: "通常攻撃",
    duration: 0.5,
    hits: frameHits(wind, [20], 0.42, 0.67),
  },
  onEntry: entry,
  rotation: (combat) => {
    if (combat.ready(actor, ultimate)) return [ultimate, specialChargedAttack];
    if (!combat.hasBuff(bond, actor.id)) return [chargedAttack];
    if (combat.ready(actor, resonance))
      return [resonance, specialChargedAttack];
    return [...enhancedChargedAttack, specialChargedAttack];
  },
  wantedMarks: (combat) => {
    if (combat.ready(actor, ultimate)) return { wind: 3, light: 3 };
    if (!combat.hasBuff(bond, actor.id)) return {};
    if (combat.ready(actor, resonance)) return { light: 1 };
    return { wind: 1 };
  },
};
