import type { Combat } from "../combat.ts";
import { healWithEquipment } from "../equipment.ts";
import { frameHits, lastHitTime, withFirstHit } from "../hits.ts";
import type { Action, Actor, Character } from "../types.ts";
import { normalSequence } from "./normal-sequence.ts";

const burning = "燃焼";
const hunterCharge = 3;
const fireMark = { fire: 1 };

function gainBurning(combat: Combat, actor: Actor): void {
  const stage = combat.characterStageFor(actor);
  const target = actor.id;
  combat.buff({ id: burning, target, duration: 15 });
  combat.gainFixedCharge(actor, hunterCharge);
  combat.buff({
    id: "最強のハンター",
    target,
    duration: 15,
    bonuses: { defenseRate: 0.3 },
  });
  if (stage >= 2)
    combat.buff({
      id: "森の息吹",
      target,
      duration: 15,
      bonuses: { attackRate: 0.08 },
    });
  if (stage >= 6)
    combat.buff({
      id: "シャルルの牙",
      target,
      duration: 24,
      maxStacks: 3,
      bonuses: { exStrengthRate: 0.04 },
    });
}

/** @see [Hit timing](../../../docs/specs/mechanics.md#攻撃の時刻と命中数) */
const normals = normalSequence("火狼の疾駆", [
  frameHits("fire", [11, 15], 0.21, 0.28, 0.0708),
  [
    ...frameHits("fire", [6, 10], 0.168, 0.2599, 0.0645),
    ...frameHits("fire", [26, 30], 0.252, 0.2599, 0.0645),
  ],
  [
    ...frameHits("fire", [7, 12, 17, 22], 0.126, 0.2399, 0.0595),
    ...frameHits("fire", [38, 42, 46], 0.336, 0.2399, 0.0595),
  ],
  [
    ...frameHits("fire", [10, 18, 24, 28], 0.231, 0.25, 0.0625),
    ...frameHits("fire", [32, 41, 48, 55], 0.252, 0.25, 0.0625),
  ],
  withFirstHit(
    [
      ...frameHits("fire", [31, 36, 41], 0.42, 0.5299, 0.1312),
      ...frameHits("fire", [46], 1.05, 0.5299, 0.1312),
    ],
    { consumes: fireMark, onHit: gainBurning },
  ),
]);

const charged: Action = {
  id: "charged",
  name: "チャージ攻撃",
  category: "チャージ攻撃",
  hits: [
    ...frameHits("fire", [9, 16, 23, 30], 0.42, 0.43, 0.1083),
    ...frameHits("fire", [51], 1.26, 0.43, 0.1083),
  ],
};

const thrusts = frameHits(
  "fire",
  [19, 28, 37, 46, 55, 64, 73, 82, 91, 100, 109, 118],
  0.42,
  0.33,
  0.0833,
);

/** @see [Full charge](../../../docs/specs/mechanics.md#攻撃の時刻と命中数) */
const derived: Action = {
  id: "derived-charged",
  name: "派生チャージ攻撃",
  category: "チャージ攻撃",
  transitionReference: lastHitTime(thrusts),
  hits: [
    ...thrusts,
    ...withFirstHit(frameHits("fire", [153], 1.26, 0.56, 0.1395), {
      consumes: fireMark,
    }),
    ...frameHits("fire", [159, 163, 167], 0.42, 0.56, 0.1395),
  ].map((hit, index) => ({
    ...hit,
    onHit: (combat: Combat, actor: Actor) => {
      healWithEquipment(combat, actor, actor);
      if (index < thrusts.length && combat.characterStageFor(actor) >= 4)
        combat.gainFixedCharge(actor, 1);
    },
  })),
  onStart: (combat, actor) => combat.removeBuff(burning, actor.id),
  onEnd: (combat, actor) => {
    if (combat.characterStageFor(actor) >= 4)
      combat.buff({
        id: "山地の地勢",
        target: actor.id,
        duration: 24,
        bonuses: { defensePenetration: 0.2 },
      });
  },
};

const resonance: Action = {
  id: "resonance",
  name: "奔る槍閃",
  category: "星響スキル",
  cooldown: 16,
  grantsMarks: (combat, actor) => ({
    wind: combat.characterStageFor(actor) >= 2 ? 1 : 0,
  }),
  hits: withFirstHit(
    frameHits(
      "fire",
      [19, 23, 27, 31, 52, 57, 62, 67, 72],
      0.336,
      0.31,
      0.0768,
    ),
    { grantsMarks: fireMark },
  ),
  onStart: gainBurning,
};

/** @see [Hit timing](../../../docs/specs/mechanics.md#攻撃の時刻と命中数) */
const ultimate: Action = {
  id: "ultimate",
  name: "灼熱の炎舞",
  category: "星極スキル",
  /** @see [Clock pauses](../../../docs/specs/mechanics.md#星極スキルの停止時間) */
  battleClockPause: 1.95,
  chargeCost: 100,
  hits: [
    ...withFirstHit(frameHits("fire", [128], 1.05, 0, 0.1296), {
      consumes: { fire: 2 },
    }),
    ...withFirstHit(
      frameHits(
        "wind",
        [138, 148, 158, 168, 178, 188, 198, 208],
        0.42,
        0,
        0.1296,
      ),
      { consumes: { wind: 2 } },
    ),
  ],
  onEnd: (combat, actor) => {
    gainBurning(combat, actor);
    combat.buff({
      id: ultimate.name,
      target: actor.id,
      duration: 15,
      bonuses: { exStrengthRate: 0.2 },
    });
  },
};

const actor: Actor = {
  id: "terara",
  name: "テララ",
  level: 100,
  baseAttack: 679,
  baseHp: 3572,
  baseDefense: 157,
  /** @see [Estimated EX strength](https://promilia.ennead.cc/ja/characters/terara) */
  baseExStrength: 431,
  breakValue: 375,
  chargePerSecond: { active: 0.417, reserve: 0.2084 },
  bonuses: { criticalRate: 0.05 },
};

export const terara: Character = {
  actor,
  elements: ["fire", "wind"],
  starBlessings: {
    baseAttack: 232,
    baseHp: 1800,
    baseDefense: 81,
    baseExStrength: 462,
  },
  normalAttack: normals[0],
  chargedAttack: (combat) =>
    combat.hasBuff(burning, actor.id) ? derived : charged,
  resonance,
  ultimate,
  onEntry: {
    id: "entry",
    name: "荒野の狼",
    category: "星閃スキル",
    cooldown: 24,
    grantsMarks: fireMark,
    hits: frameHits(
      "fire",
      [25, 29, 33, 37, 66, 74, 79, 84, 89],
      0.336,
      0.3499,
      0.087,
    ),
    onStart: gainBurning,
  },
  onBattleStart: (combat, actor) => {
    if (combat.characterStageFor(actor) >= 1)
      combat.buff({
        id: "平原の風",
        target: actor.id,
        duration: Infinity,
        bonuses: { attackRate: 0.12 },
      });
  },
  jointAttack: { element: "fire", multiplier: 0.84, breakMultiplier: 0.4166 },
  combos: {
    inputBounds: {
      charge: {
        fixed: { resonance: hunterCharge, [derived.id]: thrusts.length },
        pending: { onHit: hunterCharge },
      },
    },
    normalSequence: normals,
    actions: [charged, derived],
    optimalCombos: [
      ["charged"],
      [derived.id],
      [...normals.map((action) => action.id), derived.id],
      ["resonance", derived.id],
      ["ultimate", derived.id],
      ["resonance", "ultimate", derived.id],
      ["resonance", derived.id, "ultimate", derived.id],
      { after: ["entry"], ids: [derived.id, "resonance", derived.id] },
      { after: ["entry"], ids: [derived.id, "ultimate", derived.id] },
    ],
  },
};
