import { frameHits } from "../hits.ts";
import {
  type Action,
  type Actor,
  type Character,
  partyTarget,
} from "../types.ts";

const chargedMarkCount = 1;
const ultimateMarkCount = 3;
const entryMarkStage = 2;
const entryMarks = 2;
const chargedBuff = {
  id: "キラキラ",
  category: "チャージ攻撃",
  duration: 15,
  bonuses: { damageBonus: 0.15 },
} as const;
const entryBuff = {
  id: "ずっしり",
  duration: 15,
  bonuses: { breakEfficiency: 0.2 },
};
const overlimitBuff = {
  id: "キラキラの黄金",
  duration: 24,
  maxStacks: 3,
  bonuses: { attackRate: 0.05 },
};
const chargedReductionStage = 4;
const chargedReduction = 1;
const charged: Action = {
  id: "charged",
  name: "チャージ攻撃 3段階目",
  category: "チャージ攻撃",
  hits: (combat, actor) => {
    const factor = combat.characterStageFor(actor) >= 1 ? 1.2 : 1;
    return [
      ...frameHits("earth", [28], 0.63 * factor, 1.35, 0.3366),
      {
        ...frameHits("earth", [80], 1.26 * factor, 1.35, 0.3366)[0],
        consumes: { earth: chargedMarkCount },
        breakMultiplierOnConsume: 0.627,
        partyBuff: {
          id: "カンカンカン！",
          duration: 24,
          bonuses: { attackRate: 0.15 },
        },
      },
      ...frameHits("earth", [85, 90, 95], 0.735 * factor, 1.35, 0.3366),
    ];
  },
  onStart: (combat, actor) => {
    if (combat.characterStageFor(actor) < chargedReductionStage) return;
    combat.reduceActionCooldown(actor, resonance, chargedReduction);
    combat.buff({ ...chargedBuff, target: actor.id });
  },
};

const resonance: Action = {
  id: "resonance",
  name: "ヘビースマッシュ",
  category: "星響スキル",
  cooldown: 16,
  grantsMarks: { earth: 1 },
  hits: [
    ...frameHits("earth", [34, 62, 77, 92], 0.84, 0.8299, 0.2083),
    ...frameHits("earth", [122], 1.05, 0.8299, 0.2083),
  ],
};

const ultimate: Action = {
  id: "ultimate",
  name: "ドンドンハンマー",
  category: "星極スキル",
  /** @see [Clock pauses](../../../docs/specs/mechanics.md#星極スキルの停止時間) */
  battleClockPause: 1.1,
  chargeCost: 100,
  hits: [
    {
      ...frameHits("earth", [94], 1.575, 0, 0.2145)[0],
      consumes: { earth: ultimateMarkCount },
      breakMultiplierOnConsume: 2.8786,
    },
    ...frameHits("earth", [104, 113, 143, 156, 162], 1.575, 0, 0.2145),
    ...frameHits("earth", [127], 2.1, 0, 0.2145),
    ...frameHits("earth", [203], 3.15, 0, 0.2145),
  ],
};

const entry: Action = {
  id: "entry",
  name: "ドッカンハンマー",
  category: "星閃スキル",
  cooldown: 24,
  grantsMarks: (combat, actor) => ({
    earth: combat.characterStageFor(actor) >= entryMarkStage ? entryMarks : 0,
  }),
  hits: [
    ...frameHits("earth", [33], 0.525, 0.79, 0.1966),
    ...frameHits("earth", [88], 0.945, 0.79, 0.1966),
    ...frameHits("earth", [93, 98, 103], 0.315, 0.79, 0.1966),
  ],
  onStart: (combat, actor) => {
    if (combat.characterStageFor(actor) < entryMarkStage) return;
    combat.buff({ ...entryBuff, target: actor.id });
  },
};

const actor: Actor = {
  id: "nono",
  name: "ノノ",
  level: 100,
  baseAttack: 655,
  baseDefense: 162,
  baseHp: 3655,
  baseExStrength: 194,
  breakValue: 770,
  bonuses: { criticalRate: 0.05 },
  chargePerSecond: { active: 0.417, reserve: 0.2084 },
  onOverlimitDamage: (combat, actor) => {
    if (combat.characterStageFor(actor) < 6) return;
    combat.buff({ ...overlimitBuff, target: partyTarget });
  },
};

const normalAttack: Action = {
  id: "normal",
  name: "シュッシュッ！",
  category: "通常攻撃",
  hits: frameHits("earth", [11, 15], 0.21, 0.3499, 0.0875),
};

const entryCharges = Array<string>(entryMarks).fill(charged.id);

export const nono: Character = {
  combos: {
    inputBounds: {
      cooldownReduction: {
        actions: [charged.id],
        minimumStage: chargedReductionStage,
        seconds: chargedReduction,
      },
      charge: {},
    },
    normalStages: 5,
    optimalCombos: [
      ["charged"],
      {
        after: ["entry"],
        minStage: entryMarkStage,
        ids: entryCharges,
      },
      {
        after: ["entry"],
        minStage: entryMarkStage,
        ids: [...entryCharges, "resonance", "charged"],
      },
      ["resonance", "charged"],
      ["ultimate", "charged"],
      ["resonance", "ultimate", "charged"],
      ["resonance", "charged", "ultimate", "charged"],
    ],
  },
  resonance,
  chargedAttack: charged,
  actor,
  ultimate,
  elements: ["earth"],
  normalAttack,
  onEntry: entry,
  jointAttack: { element: "earth", multiplier: 12.6, breakMultiplier: 0.5416 },
  starBlessings: { baseAttack: 484, baseDefense: 87, baseHp: 1860 },
};
