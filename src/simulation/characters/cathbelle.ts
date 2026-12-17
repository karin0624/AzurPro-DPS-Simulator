import { type Combat, second } from "../combat.ts";
import { frameHits } from "../hits.ts";
import {
  type Action,
  type Actor,
  type Character,
  partyTarget,
} from "../types.ts";
import { destructionMarks } from "./destruction.ts";
import { normalSequence } from "./normal-sequence.ts";

const ultimateBreakDeadline = "キャスベル/メイドのお見送り";
const lightningBuff = {
  id: "なにかお手伝いいたしましょうか？",
  duration: 15,
  maxStacks: 3,
  elements: ["lightning"],
  bonuses: { elementDamageBonus: 0.09 },
} as const;
const ultimateBuff = {
  id: "メイドのお見送り",
  duration: 15,
  bonuses: { attackRate: 0.32 },
};
const serveBuff = {
  id: "めしあがれ",
  duration: 24,
  bonuses: { criticalRate: 0.08, criticalDamageBonus: 0.16 },
};
const entryBuff = {
  id: "あなたにご挨拶を",
  duration: 15,
  bonuses: { breakEfficiency: 0.2 },
};
const overlimitBuff = {
  id: "後始末はわたしが",
  duration: 24,
  maxStacks: 3,
  bonuses: { breakTaken: 0.06 },
};

const chargedReduction = 3;

function enhanceLightningDamage(combat: Combat, actor: Actor): void {
  if (combat.characterStageFor(actor) < 2) return;
  combat.buff({ ...lightningBuff, target: actor.id });
}

function derivedCharge(form: 2 | 3): Action {
  return {
    id: `charged-${form}`,
    name: `特殊チャージ攻撃 ${form === 2 ? "第二形態" : "第三形態"}`,
    category: "チャージ攻撃",
    hits: [
      {
        at: form === 2 ? 0.85 : 1.13,
        element: "lightning",
        multiplier: form === 2 ? 4.095 : 6.09,
        charge: form === 2 ? 3.2 : 4.4,
        breakMultiplier: form === 2 ? 1.1 : 1.5,
        breakMultiplierOnConsume: form === 2 ? 0.399 : 0.2993,
        overlimitHitsPerMark: true,
        consumes: destructionMarks("lightning", "dark", form - 1),
        partyBuff: {
          id: "怪力",
          duration: 12,
          bonuses: { breakEfficiency: 0.3 },
        },
        onHit: (combat, actor) => {
          combat.reduceActionCooldown(actor, resonance, chargedReduction);
          enhanceLightningDamage(combat, actor);
        },
      },
    ],
  };
}

const secondCharge = derivedCharge(2);
const thirdCharge = derivedCharge(3);

const resonance: Action = {
  id: "resonance",
  name: "メイドの挨拶",
  category: "星響スキル",
  cooldown: 16,
  hits: [
    ...frameHits("lightning", [27, 33, 39, 55, 62], 0.84, 0.4799, 0.1194),
    {
      ...frameHits("lightning", [49], 2.31, 0.4799, 0.1194)[0],
      grantsMarks: { lightning: 1, dark: 1 },
      onHit: enhanceLightningDamage,
    },
  ],
};

const ultimate: Action = {
  id: "ultimate",
  name: ultimateBuff.id,
  category: "星極スキル",
  /** @see [Clock pauses](../../../docs/specs/mechanics.md#星極スキルの停止時間) */
  battleClockPause: 2.77,
  chargeCost: 100,
  hits: [
    {
      ...frameHits("lightning", [175], 2.1, 0, 0.2175)[0],
      onHit: (combat) =>
        combat.setResource(ultimateBreakDeadline, combat.time + 12 * second),
    },
    ...frameHits("lightning", [182, 189], 2.1, 0, 0.2175),
    ...frameHits("lightning", [209], 5.145, 0, 0.2175),
    {
      ...frameHits("lightning", [228], 5.145, 0, 0.2175)[0],
      consumes: destructionMarks("lightning", "dark", 2),
      breakMultiplierOnConsume: 1.0118,
      overlimitHitsPerMark: true,
      onConsumeMarks: (combat, actor) => {
        if (combat.characterStageFor(actor) < 6) return;
        combat.buff({ ...serveBuff, target: partyTarget });
      },
    },
    ...frameHits("lightning", [246, 253, 259], 1.89, 0, 0.2175),
  ],
};

const entry: Action = {
  id: "entry",
  name: "メイドの心得",
  category: "星閃スキル",
  cooldown: 24,
  hits: [
    ...frameHits(
      "lightning",
      [13, 15, 17, 19, 21, 23, 25, 27, 29],
      0.462,
      0.15,
      0.05,
    ),
    {
      ...frameHits("lightning", [37], 1.26, 1.2, 0.37)[0],
      onHit: enhanceLightningDamage,
    },
  ],
  onStart: (combat, actor) => {
    if (combat.characterStageFor(actor) < 1) return;
    combat.buff({ ...entryBuff, target: actor.id });
  },
};

const actor: Actor = {
  id: "cathbelle",
  name: "キャスベル",
  level: 100,
  baseAttack: 655,
  baseDefense: 160,
  baseHp: 3600,
  baseExStrength: 202,
  breakValue: 770,
  bonuses: { criticalRate: 0.05 },
  chargePerSecond: { active: 0.417, reserve: 0.2084 },
  onOverlimitDamage: (combat, actor) => {
    if (combat.characterStageFor(actor) < 4) return;
    combat.buff({ ...overlimitBuff, target: partyTarget });
  },
  onBreak: (combat) => {
    if (combat.resource(ultimateBreakDeadline) <= combat.time) return;
    combat.setResource(ultimateBreakDeadline, 0);
    combat.buff({ ...ultimateBuff, target: partyTarget });
  },
};

/** @see [Normal attack](https://promilia.wiki/content/v2/details/hero/112001.json.gz) */
const normals = normalSequence("メイドの掃除", [
  frameHits("lightning", [15], 0.63, 1.83, 0.4583),
  frameHits("lightning", [16, 50], 0.525, 0.92, 0.2291),
  [
    ...frameHits("lightning", [19, 44], 0.525, 0.6999, 0.175),
    ...frameHits("lightning", [47], 1.197, 0.6999, 0.175),
  ],
  [
    ...frameHits("lightning", [12], 0.378, 0.4, 0.1),
    ...frameHits("lightning", [33], 0.63, 0.4, 0.1),
    ...frameHits("lightning", [35], 0.378, 0.4, 0.1),
  ],
]);

export const cathbelle: Character = {
  combos: {
    inputBounds: {
      cooldownReduction: {
        actions: [secondCharge.id, thirdCharge.id],
        seconds: chargedReduction,
        pending: true,
      },
      charge: {},
    },
    normalStages: 5,
    normalSequence: normals,
    actions: [secondCharge, thirdCharge],
    addChoices({ stage, previous, add }) {
      if (["entry", "resonance", "normal-2"].includes(previous))
        add(secondCharge);
      if (
        previous === "ultimate" ||
        previous === "normal-4" ||
        (stage >= 1 && previous === "resonance")
      )
        add(thirdCharge);
    },
    optimalCombos: [
      { ids: ["resonance", "charged-2"], maxStage: 0 },
      { ids: ["resonance", "charged-3"], minStage: 1 },
      ["ultimate", "charged-3"],
      { ids: ["resonance", "charged-2", "ultimate", "charged-3"], maxStage: 0 },
      { ids: ["resonance", "charged-3", "ultimate", "charged-3"], minStage: 1 },
      { after: ["entry"], ids: ["charged-2"] },
      {
        after: ["entry"],
        ids: ["charged-2", "resonance", "charged-2"],
        maxStage: 0,
      },
      {
        after: ["entry"],
        ids: ["charged-2", "resonance", "charged-3"],
        minStage: 1,
      },
      ["normal-1", "normal-2", "charged-2"],
      ["normal-1", "normal-2", "normal-3", "normal-4", "charged-3"],
    ],
  },
  resonance,
  actor,
  ultimate,
  elements: ["lightning", "dark"],
  normalAttack: normals[0],
  onEntry: entry,
  jointAttack: {
    element: "lightning",
    multiplier: 18.9,
    breakMultiplier: 0.3333,
  },
  starBlessings: { baseAttack: 480, baseDefense: 87, baseHp: 1880 },
};
