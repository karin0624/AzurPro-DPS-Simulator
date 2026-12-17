import { frameHits } from "../hits.ts";
import {
  type Action,
  type Actor,
  type Character,
  partyTarget,
} from "../types.ts";
import { destructionMarks } from "./destruction.ts";
import { normalSequence } from "./normal-sequence.ts";

const appetite = {
  id: "大食いアビィ",
  category: "チャージ攻撃",
  duration: 24,
  bonuses: { damageBonus: 0.18 },
} as const;
const pounce = {
  id: "アビィが飛びかかる",
  duration: 10,
  bonuses: { damageBonus: 0.12 },
};
const pounceCooldown = { id: pounce.id, duration: 15 };
const pounceStage = 2;
const pounceReduction = 3;
const spiritDragonBreath = {
  id: "霊竜の息吹",
  duration: 24,
  bonuses: { breakTaken: 0.3 },
};

const secondCharge: Action = {
  id: "charged-2",
  name: "特殊チャージ攻撃 第二形態",
  category: "チャージ攻撃",
  hits: (combat, actor) =>
    frameHits(
      "water",
      [28, 33, 38, 43],
      0.84 * (combat.characterStageFor(actor) >= 4 ? 1.1 : 1),
      0.43,
      0.1083,
    ).map((hit) => ({ ...hit, partyBuff: spiritDragonBreath })),
  onEnd: (combat, actor) => combat.gainFixedCharge(actor, 3),
};

const thirdCharge: Action = {
  id: "charged-3",
  name: "特殊チャージ攻撃 第三形態",
  category: "チャージ攻撃",
  hits: (combat, actor) => {
    const factor = combat.characterStageFor(actor) >= 4 ? 1.1 : 1;
    return [
      {
        ...frameHits("water", [26], 2.52 * factor, 0.43, 0.1062)[0],
        partyBuff: spiritDragonBreath,
      },
      ...frameHits("water", [72], 3.78 * factor, 0.43, 0.1062),
      ...frameHits("water", [104, 107, 109], 1.68 * factor, 0.43, 0.1062),
      {
        ...frameHits("water", [111], 1.68 * factor, 0.43, 0.1062)[0],
        consumes: destructionMarks("water", "wood", 2),
        minimumMarks: 2,
        breakMultiplierOnConsume: 1.1115,
      },
    ];
  },
};

const resonance: Action = {
  id: "resonance",
  name: "アビィダッシュ",
  category: "星響スキル",
  cooldown: 24,
  grantsMarks: { water: 2 },
  hits: frameHits(
    "water",
    [21, 35, 44, 55, 63, 94, 98, 103, 108],
    0.42,
    0.46,
    0.1148,
  ),
  onEnd: (combat, actor) => combat.gainFixedCharge(actor, 5),
};

const ultimate: Action = {
  id: "ultimate",
  name: "餓竜のブレス",
  category: "星極スキル",
  /** @see [Clock pauses](../../../docs/specs/mechanics.md#星極スキルの停止時間) */
  battleClockPause: 2.53,
  chargeCost: 100,
  hits: [
    {
      ...frameHits("water", [151], 1.47, 0, 0.184)[0],
      partyBuff: {
        id: "餓竜のブレス",
        duration: 20,
        bonuses: { damageTaken: 0.32 },
      },
    },
    ...frameHits(
      "water",
      [157, 164, 171, 179, 187, 193, 200, 205, 212, 218],
      1.47,
      0,
      0.184,
    ),
    {
      ...frameHits("water", [225], 8.4, 0, 0.184)[0],
      consumes: destructionMarks("water", "wood", 2),
      breakMultiplierOnConsume: 2.2516,
    },
  ],
};

const entry: Action = {
  id: "entry",
  name: "アビィの咆哮",
  category: "星閃スキル",
  cooldown: 24,
  hits: [
    ...frameHits("water", [58], 1.05, 0.6299, 0.1562),
    ...frameHits("water", [63, 68, 73], 0.525, 0.6299, 0.1562),
  ],
};

const actor: Actor = {
  id: "abby",
  name: "アビィ",
  level: 100,
  baseAttack: 786,
  baseDefense: 168,
  baseHp: 3794,
  baseExStrength: 190,
  breakValue: 770,
  bonuses: { criticalRate: 0.05 },
  chargePerSecond: { active: 0.417, reserve: 0.2084 },
  onCast: (combat, actor, action) => {
    if (
      combat.characterStageFor(actor) < 6 ||
      (action.category !== "チャージ攻撃" && action !== ultimate)
    )
      return;
    combat.buff({ ...appetite, target: partyTarget });
  },
  onDamage: (combat, actor) => {
    if (
      combat.characterStageFor(actor) >= 4 &&
      combat.tryEffectCooldown({
        id: "アビィのまんまるおなか",
        duration: 20,
      })
    )
      combat.gainCharge(actor, 15);
  },
  onOverlimitDamage: (combat, actor) => {
    if (
      combat.characterStageFor(actor) < pounceStage ||
      !combat.tryEffectCooldown(pounceCooldown)
    )
      return;
    combat.reduceActionCooldown(actor, resonance, pounceReduction);
    combat.buff({ ...pounce, target: actor.id });
  },
};

/** @see [Normal attack](https://promilia.wiki/content/v2/details/hero/107003.json.gz) */
const normals = normalSequence("アビィラッシュ", [
  frameHits("water", [9], 0.315, 0.34, 0.0861),
  [
    ...frameHits("water", [9, 13], 0.105, 0.17, 0.043),
    ...frameHits("water", [17], 0.147, 0.17, 0.043),
    ...frameHits("water", [23, 28], 0.105, 0.17, 0.043),
    ...frameHits("water", [33], 0.147, 0.17, 0.043),
  ],
  [
    ...frameHits("water", [17, 21], 0.42, 0.3899, 0.0972),
    ...frameHits("water", [24], 0.84, 0.3899, 0.0972),
  ],
]);

export const abby: Character = {
  combos: {
    inputBounds: {
      cooldownReduction: {
        interval: pounceCooldown.duration,
        minimumStage: pounceStage,
        seconds: pounceReduction,
      },
    },
    normalStages: 4,
    normalSequence: normals,
    actions: [secondCharge, thirdCharge],
    addChoices({ previous, add }) {
      if (previous === "resonance" || previous === "normal-2")
        add(secondCharge);
      if (previous === "entry" || previous === "normal-3") add(thirdCharge);
    },
    optimalCombos: [
      ["resonance", "charged-2"],
      ["ultimate"],
      ["resonance", "charged-2", "ultimate"],
      { after: ["entry"], ids: ["charged-3"] },
      { after: ["entry"], ids: ["charged-3", "ultimate"] },
      { after: ["entry"], ids: ["charged-3", "resonance", "charged-2"] },
      {
        after: ["entry"],
        ids: ["charged-3", "resonance", "charged-2", "ultimate"],
      },
      ["normal-1", "normal-2", "charged-2"],
      ["normal-1", "normal-2", "normal-3", "charged-3"],
    ],
  },
  actor,
  resonance,
  ultimate,
  elements: ["water", "wood"],
  normalAttack: normals[0],
  onEntry: entry,
  jointAttack: { element: "water", multiplier: 18.9, breakMultiplier: 0.4416 },
  starBlessings: { baseAttack: 484, baseDefense: 87, baseHp: 1860 },
  onBattleStart: (combat, actor) => {
    if (combat.characterStageFor(actor) < 1) return;
    combat.buff({
      id: "アビィがグルル",
      target: actor.id,
      duration: Infinity,
      bonuses: { breakEfficiency: 0.2 },
    });
  },
};
