import type { Combat } from "../combat.ts";
import { evenHits, frameHits } from "../hits.ts";
import {
  type Action,
  type Actor,
  type Character,
  partyTarget,
} from "../types.ts";

const rush = "ニャンニャンラッシュ";

function grantRush(combat: Combat, actor: Actor): void {
  combat.buff({ id: rush, target: actor.id, duration: 10 });
}

function buffAnima(combat: Combat): void {
  combat.buff({
    id: "未来のスター",
    target: partyTarget,
    duration: 15,
    maxStacks: 2,
    bonuses: { attackRate: 0.054 },
  });
}

const charge: Action = {
  id: "charged",
  name: "チャージ攻撃",
  category: "チャージ攻撃",
  motionDuration: 1.5,
  hits: evenHits("light", 1.1, 1.4, 5, 0.126, 0.43),
  onStart: grantRush,
};

const resonance: Action = {
  id: "resonance",
  name: "キラキラ旋風 1段目",
  category: "星響スキル",
  motionDuration: 1,
  cooldown: 24,
  onStart: buffAnima,
  onMotionEnd: (combat) => {
    combat.gainMarks("light", 1);
    combat.buff({
      id: "キラキラ旋風 1段目",
      target: partyTarget,
      duration: 24,
      bonuses: { attackRate: 0.05 },
    });
  },
};

const secondResonance: Action = {
  id: "resonance-follow-up",
  name: "キラキラ旋風 2段目",
  category: "星響スキル",
  motionDuration: 1,
  hits: frameHits("light", [18, 23, 28, 33, 38, 43, 53], 0.735, 0.7599),
  onStart: buffAnima,
  onMotionEnd: (combat) => {
    combat.gainMarks("light", 1);
    combat.buff({
      id: "キラキラ旋風 2段目",
      target: partyTarget,
      duration: 24,
      bonuses: { damageBonus: 0.05 },
    });
  },
};

const ultimate: Action = {
  id: "ultimate",
  name: "肉球インパクト",
  category: "星極スキル",
  motionDuration: 3,
  chargeCost: 100,
  hits: [
    ...frameHits("light", [120, 123, 126, 129, 132, 135], 0.63),
    ...frameHits("light", [138], 2.1),
    ...evenHits("light", 3.3, 12.3, 10, 0.2),
  ],
  onStart: (combat) => {
    combat.buff({
      id: "破陣の勇志",
      target: partyTarget,
      duration: 30,
      bonuses: { exDamageBonus: 0.2 },
    });
  },
  onMotionEnd: (combat, actor) => {
    grantRush(combat, actor);
    combat.gainMarks("light", 2);
    combat.gainMarks("wood", 1);
    combat.buffOnField(
      { id: "肉球インパクト", duration: 10, bonuses: { exStrengthRate: 0.06 } },
      10,
    );
  },
};

const exit: Action = {
  id: "exit",
  name: "元気鼓舞",
  category: "星閃スキル",
  motionDuration: 1,
  cooldown: 24,
  hits: evenHits("light", 0.45, 0.9, 10, 0.105, 0.2),
  onMotionEnd: (combat) => combat.gainMarks("light", 1),
};

const actor: Actor = {
  id: "maple",
  name: "メイプル",
  level: 100,
  chargePerSecond: { active: 0.417, reserve: 0.2084 },
  baseAttack: 1070 + 477,
  flatAttack: 450,
  actionBonuses: { 通常攻撃: 0.22, チャージ攻撃: 0.22 },
  elementBonuses: { light: 1.08 },
  bonuses: {
    attackRate: 0.3 + 0.25,
    criticalRate: 0.05,
    exStrength: 696 + 120,
    chargeRecovery: 0.6 + 0.17,
    exCriticalRate: 0.022,
  },
  onCast: (combat, actor, action) => {
    if (
      ![resonance, secondResonance, ultimate].includes(action) ||
      !combat.hasBuff(rush, actor.id)
    )
      return;
    combat.buff({
      id: "ニャオの闘志",
      target: partyTarget,
      duration: 24,
      maxStacks: 3,
      elements: ["light", "wood"],
      bonuses: { elementDamageBonus: 0.06 },
    });
  },
  onDamage: (combat, actor) => {
    combat.buff({
      id: "累勢",
      target: actor.id,
      duration: 15,
      maxStacks: 10,
      bonuses: { damageBonus: 0.012 },
    });
    if (combat.hasBuff(rush, actor.id)) {
      combat.fixedDamage(actor, 0.02);
    }
  },
};

export const maple: Character = {
  actor,
  elements: ["light", "wood"],
  normalAttack: {
    id: "normal",
    name: "通常攻撃",
    motionDuration: 0.5,
    hits: [
      ...frameHits("light", [12, 16], 0.105, 0.23),
      ...frameHits("light", [22, 28], 0.126, 0.23),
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
