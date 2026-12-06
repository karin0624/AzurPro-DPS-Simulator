import type { Combat } from "../combat.ts";
import { evenHits, frameHits, intervalHits } from "../hits.ts";
import {
  type Action,
  type Actor,
  type Character,
  partyTarget,
} from "../types.ts";

const rush = "ニャンニャンラッシュ";
const encore = "躍動！夢幻の舞台";
export const mapleStages = [0, 1, 2, 3, 4, 5, 6] as const;
export type MapleStage = (typeof mapleStages)[number];
export const defaultMapleStage = mapleStages[mapleStages.length - 1];

function grantRush(combat: Combat, actor: Actor): void {
  const stage = combat.characterStageFor(actor);
  const effect = {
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
  if (stage >= 1) combat.buffOnField(effect, 0);
  else combat.buff({ ...effect, target: actor.id });
}

function startResonance(combat: Combat): void {
  combat.gainMarks("light", 1);
}

const charge: Action = {
  id: "charged",
  name: "チャージ攻撃",
  category: "チャージ攻撃",
  hits: evenHits("light", 1.1, 1.4, 5, 0.126, 0.43),
  onStart: grantRush,
};

const resonance: Action = {
  id: "resonance",
  name: "キラキラ旋風 1段目",
  category: "星響スキル",
  effectDuration: 1,
  cooldown: 24,
  onStart: startResonance,
  onEnd: (combat) => {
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
  hits: frameHits("light", [18, 23, 28, 33, 38, 43, 53], 0.735, 0.7599),
  onStart: startResonance,
  onEnd: (combat) => {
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
  chargeCost: 100,
  hits: [
    ...frameHits("light", [120, 123, 126, 129, 132, 135], 0.63),
    ...frameHits("light", [138], 2.1),
  ],
  hitsAfterEnd: intervalHits("light", 0.3, 1, 10, 0.2),
  onStart: (combat) => {
    combat.gainMarks("light", 2);
    combat.gainMarks("wood", 1);
  },
  onEnd: (combat, actor) => {
    grantRush(combat, actor);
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
  cooldown: 24,
  hits: evenHits("light", 0.45, 0.9, 10, 0.105, 0.2).map((hit) => ({
    ...hit,
    onHit: (combat, actor) => {
      if (combat.characterStageFor(actor) < 4) return;
      combat.buff({
        id: "にゃにゃ！しっぽのメロディ",
        target: partyTarget,
        duration: 24,
        elements: ["light"],
        bonuses: { damageTaken: 0.08 },
      });
    },
  })),
  onStart: (combat) => combat.gainMarks("light", 1),
};

const actor: Actor = {
  id: "maple",
  name: "メイプル",
  level: 100,
  chargePerSecond: { active: 0.417, reserve: 0.2084 },
  baseAttack: 1070,
  baseHp: 6075,
  flatAttack: 450,
  actionBonuses: { 通常攻撃: 0.22, チャージ攻撃: 0.22 },
  elementBonuses: { light: 1.08 },
  bonuses: {
    attackRate: 0.3 + 0.25,
    criticalRate: 0.05,
    exStrength: 696,
    chargeRecovery: 0.6 + 0.17,
    exCriticalRate: 0.022,
  },
  onCast: (combat, actor, action) => {
    if (
      action.category === "星響スキル" &&
      combat.characterStageFor(actor) >= 6
    ) {
      combat.buff({
        id: "繋がれ！星々の絆",
        target: partyTarget,
        duration: 20,
        maxStacks: 2,
        bonuses: { exStrengthRate: 0.06 },
      });
    }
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
  },
};

export function tunedMapleActor(stage: MapleStage): Actor {
  return {
    ...actor,
    baseAttack: actor.baseAttack + (stage >= 3 ? 40 : 0),
    baseHp: (actor.baseHp ?? 0) + (stage >= 5 ? 600 : 0),
    bonuses: {
      ...actor.bonuses,
      chargeRecovery:
        (actor.bonuses?.chargeRecovery ?? 0) + (stage >= 3 ? 0.04 : 0),
    },
  };
}

export const maple: Character = {
  actor,
  elements: ["light", "wood"],
  normalAttack: {
    id: "normal",
    name: "通常攻撃",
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
