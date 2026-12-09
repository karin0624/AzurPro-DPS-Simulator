import type { Combat } from "../combat.ts";
import { evenHits, frameHits, intervalHits } from "../hits.ts";
import {
  type Action,
  type Actor,
  type Character,
  partyTarget,
  type SupportEffect,
} from "../types.ts";

const rush = "ニャンニャンラッシュ";
const encore = "躍動！夢幻の舞台";
const ultimateBuff = {
  id: "肉球インパクト",
  duration: 10,
  bonuses: { exStrengthRate: 0.06 },
};
const exitBuff = {
  id: "にゃにゃ！しっぽのメロディ",
  duration: 24,
  elements: ["light"],
  bonuses: { elementDamageTaken: 0.08 },
} as const;
const resonanceBuff = {
  id: "繋がれ！星々の絆",
  duration: 20,
  maxStacks: 2,
  bonuses: { exStrengthRate: 0.06 },
};
const fightingSpirit = {
  id: "ニャオの闘志",
  duration: 24,
  maxStacks: 3,
  elements: ["light", "wood"],
  bonuses: { elementDamageBonus: 0.06 },
} as const;
const fightingSpiritEffect: SupportEffect = {
  buff: fightingSpirit,
  requiresBuff: { id: rush, target: "self" },
};

function rushBuff(combat: Combat, actor: Actor) {
  const stage = combat.characterStageFor(actor);
  return {
    id: rush,
    duration: stage >= 1 ? 24 : 10,
    bonuses:
      stage >= 2
        ? { flatAttack: combat.attackPower(actor, rush) * 0.08 }
        : undefined,
    onDamage: (combat: Combat) => {
      combat.fixedDamage(actor, stage >= 1 ? 0.03 : 0.02, rush);
      if (stage >= 2 && combat.tryEffectCooldown({ id: encore, duration: 10 }))
        combat.fixedDamage(actor, 2.5, encore);
    },
  };
}

function rushEffect(combat: Combat, actor: Actor): SupportEffect {
  return {
    buff: rushBuff(combat, actor),
    target: combat.characterStageFor(actor) >= 1 ? "field" : "self",
  };
}

function grantRush(combat: Combat, actor: Actor): void {
  const { buff, target } = rushEffect(combat, actor);
  if (target === "field") combat.buffOnField(buff);
  else combat.buff({ ...buff, target: actor.id });
}

function resonanceEffects(combat: Combat, actor: Actor): SupportEffect[] {
  return combat.characterStageFor(actor) >= 6
    ? [fightingSpiritEffect, { buff: resonanceBuff }]
    : [fightingSpiritEffect];
}

const charge: Action = {
  id: "charged",
  name: "チャージ攻撃",
  category: "チャージ攻撃",
  hits: evenHits("light", 1.1, 1.4, 5, 0.126, 0.43, 0.05),
  supportEffects: (combat, actor) => [rushEffect(combat, actor)],
  onStart: grantRush,
};

const resonance: Action = {
  id: "resonance",
  name: "キラキラ旋風 1段目",
  category: "星響スキル",
  effectDuration: 1,
  transitionReference: 0,
  cooldown: 24,
  grantsMarks: { light: 1 },
  supportEffects: resonanceEffects,
  partyBuffOnEnd: {
    id: "キラキラ旋風 1段目",
    duration: 24,
    bonuses: { attackRate: 0.05 },
  },
};

const secondResonance: Action = {
  id: "resonance-follow-up",
  name: "キラキラ旋風 2段目",
  category: "星響スキル",
  hits: frameHits("light", [18, 23, 28, 33, 38, 43, 53], 0.735, 0.7599, 0.1904),
  grantsMarks: { light: 1 },
  supportEffects: resonanceEffects,
  partyBuffOnEnd: {
    id: "キラキラ旋風 2段目",
    duration: 24,
    bonuses: { damageBonus: 0.05 },
  },
};

const ultimate: Action = {
  id: "ultimate",
  name: ultimateBuff.id,
  category: "星極スキル",
  battleClockPause: 1.84,
  chargeCost: 100,
  hits: [
    ...frameHits("light", [120, 123, 126, 129, 132, 135], 0.63, 0, 0.2261),
    ...frameHits("light", [138], 2.1, 0, 0.2261),
  ],
  hitsAfterEnd: intervalHits("light", 0.3, 1, 10, 0.2, 0, 0.1583),
  grantsMarks: { light: 2, wood: 1 },
  supportEffects: (combat, actor) => [
    fightingSpiritEffect,
    { ...rushEffect(combat, actor), at: "end" },
    { buff: ultimateBuff, target: "field", at: "end" },
  ],
  onEnd: (combat, actor) => {
    grantRush(combat, actor);
    combat.buffOnField(ultimateBuff, 10);
  },
};

const exit: Action = {
  id: "exit",
  name: "元気鼓舞",
  category: "星閃スキル",
  cooldown: 24,
  hits: evenHits("light", 0.45, 0.9, 10, 0.105, 0.2, 0.1083).map((hit) => ({
    ...hit,
    supportEffects: (combat, actor) =>
      combat.characterStageFor(actor) >= 4 ? [{ buff: exitBuff }] : [],
    onHit: (combat, actor) => {
      if (combat.characterStageFor(actor) < 4) return;
      combat.buff({ ...exitBuff, target: partyTarget });
    },
  })),
  grantsMarks: { light: 1 },
};

const actor: Actor = {
  id: "maple",
  name: "メイプル",
  level: 100,
  chargePerSecond: { active: 0.417, reserve: 0.2084 },
  baseAttack: 726,
  baseHp: 3655,
  baseExStrength: 280,
  breakValue: 375,
  bonuses: { criticalRate: 0.05 },
  onCast: (combat, actor, action) => {
    if (
      action.category === "星響スキル" &&
      combat.characterStageFor(actor) >= 6
    )
      combat.buff({ ...resonanceBuff, target: partyTarget });
    if (
      ![resonance, secondResonance, ultimate].includes(action) ||
      !combat.hasBuff(rush, actor.id)
    )
      return;
    combat.buff({ ...fightingSpirit, target: partyTarget });
  },
};

export const maple: Character = {
  resonance,
  chargedAttack: charge,
  jointAttack: { element: "light", multiplier: 0.84, breakMultiplier: 0.3333 },
  actor,
  ultimate,
  starBlessings: {
    baseAttack: 224,
    baseHp: 1820,
    baseExStrength: 416,
  },
  elements: ["light", "wood"],
  normalAttack: {
    id: "normal",
    name: "通常攻撃",
    hits: [
      ...frameHits("light", [12, 16], 0.105, 0.23, 0.0583),
      ...frameHits("light", [22, 28], 0.126, 0.23, 0.0583),
    ],
  },
  onExit: exit,
  rotation: (combat) => {
    if (!combat.ready(actor, resonance)) return [];
    return [
      combat.ready(actor, ultimate) ? ultimate : charge,
      resonance,
      secondResonance,
    ];
  },
};
