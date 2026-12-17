import { frameHits, withFirstHit } from "../hits.ts";
import type { Action, Character } from "../types.ts";
import { normalSequence } from "./normal-sequence.ts";

const elements = ["wind"] as const;
const normals = normalSequence("皇家の槍術", [
  frameHits("wind", [6, 11, 16], 0.105, 0.2099, 0.0527),
  [
    ...frameHits("wind", [8, 11, 15], 0.105, 0.28, 0.0687),
    ...frameHits("wind", [24], 0.21, 0.28, 0.0687),
  ],
  [
    ...frameHits("wind", [4, 8, 12, 16, 20], 0.105, 0.2199, 0.0555),
    ...frameHits("wind", [30], 0.42, 0.2199, 0.0555),
  ],
  [
    ...frameHits("wind", [13], 0.21, 0.28, 0.07),
    ...frameHits("wind", [18, 23, 29, 34], 0.315, 0.28, 0.07),
  ],
  [
    ...frameHits("wind", [20], 0.315, 0.55, 0.1366),
    ...frameHits("wind", [24], 0.63, 0.55, 0.1366),
    ...frameHits("wind", [28, 32, 36], 0.315, 0.55, 0.1366),
  ],
]);

const will: NonNullable<Action["partyBuffsOnStart"]> = (combat, actor) => [
  {
    id: "意志",
    duration: combat.characterStageFor(actor) >= 1 ? Infinity : 24,
  },
];

const resonance: Action = {
  id: "resonance",
  name: "不屈の心",
  category: "星響スキル",
  cooldown: 18,
  partyBuffsOnStart: will,
  hits: (combat, actor) => {
    const stage = combat.characterStageFor(actor);
    const tuning = stage >= 6 ? 1.4 : stage >= 4 ? 1.2 : 1;
    return withFirstHit(
      [
        ...frameHits("wind", [32, 37, 42, 48], 0.525 * tuning, 0.62, 0.155),
        ...frameHits("wind", [54], 2.1 * tuning, 0.62, 0.155),
      ],
      {
        grantsMarks: { wind: 1 },
        partyBuff: {
          id: "不屈の心",
          duration: 24,
          elements,
          bonuses: { elementDamageBonus: 0.2 },
        },
      },
    );
  },
};

export const lily: Character = {
  actor: {
    id: "lily",
    name: "リリィ",
    level: 100,
    baseAttack: 626,
    baseHp: 3624,
    baseDefense: 175,
    baseExStrength: 277,
    breakValue: 375,
    bonuses: { criticalRate: 0.05 },
    chargePerSecond: { active: 0.417, reserve: 0.2084 },
  },
  elements,
  starBlessings: {
    baseAttack: 224,
    baseDefense: 89,
    baseHp: 1820,
    baseExStrength: 416,
  },
  combos: {
    inputBounds: {},
    normalSequence: normals,
    optimalCombos: [["resonance"], ["ultimate"], ["resonance", "ultimate"]],
  },
  normalAttack: normals[0],
  chargedAttack: {
    id: "charged",
    name: "チャージ攻撃",
    category: "チャージ攻撃",
    hits: [
      ...frameHits("wind", [5], 0.21, 0.49, 0.1233),
      ...frameHits("wind", [22], 0.42, 0.49, 0.1233),
      ...frameHits("wind", [26, 30, 34], 0.21, 0.49, 0.1233),
    ],
  },
  resonance,
  ultimate: {
    id: "ultimate",
    name: "絶境の高壁",
    category: "星極スキル",
    /** @see [Clock pauses](../../../docs/specs/mechanics.md#星極スキルの停止時間) */
    battleClockPause: 2.5,
    chargeCost: 100,
    partyBuffsOnStart: will,
    hits: withFirstHit(
      [
        ...frameHits("wind", [150, 172, 182, 193], 0.525, 0, 0.1916),
        ...frameHits("wind", [206], 2.625, 0, 0.1916),
        ...frameHits(
          "wind",
          [211, 216, 220, 226, 230, 236, 241],
          0.525,
          0,
          0.1916,
        ),
      ],
      { grantsMarks: { wind: 3 } },
    ),
  },
  onExit: {
    id: "exit",
    name: "騎士の加護",
    category: "星閃スキル",
    cooldown: 24,
    partyBuffsOnStart: (combat, actor) => {
      const guard = { id: "守護", duration: 6 };
      if (combat.characterStageFor(actor) < 2) return [guard];
      return [
        guard,
        {
          id: "風に舞う綿羽",
          duration: 15,
          elements,
          bonuses: { elementDamageBonus: 0.15 },
        },
      ];
    },
  },
  jointAttack: { element: "wind", multiplier: 0.84, breakMultiplier: 0.5583 },
};
