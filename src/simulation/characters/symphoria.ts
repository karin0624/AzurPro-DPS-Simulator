import type { Combat } from "../combat.ts";
import { frameHits, withFirstHit } from "../hits.ts";
import { framesPerSecond } from "../timing.ts";
import type { Action, Actor, Character } from "../types.ts";
import { normalSequence } from "./normal-sequence.ts";

const windWhisper = "風語";
const windBreath = "風の息吹";
const bloom = "開花";
const whisperOfWind = {
  id: "風の囁き",
  duration: 20,
  maxStacks: 4,
  bonuses: { exCriticalRate: 0.05 },
};

function gainWindWhisper(combat: Combat, actor: Actor): void {
  if (combat.hasBuff(windBreath, actor.id)) return;
  const stacks = combat.resource(windWhisper) + 1;
  combat.setResource(windWhisper, stacks % 10);
  if (stacks < 10) return;
  combat.buff({
    id: windBreath,
    target: actor.id,
    duration: 15,
    bonuses: {
      exDamageBonus: 0.18,
      exStrength: combat.characterStageFor(actor) >= 2 ? 150 : 0,
    },
  });
  combat.gainMarks("wind", 1);
}

/** @see [Arrow and Lumi timing](../../../docs/specs/mechanics.md#入力と着弾) */
const normals = normalSequence(
  "疾風の矢",
  [
    frameHits("wind", [12], 0.315, 0.67, 0.1666),
    frameHits("wind", [12, 18], 0.315, 0.3799, 0.0958),
    frameHits("wind", [12, 18, 24], 0.462, 0.67, 0.1666),
  ].map((hits) => hits.map((hit) => ({ ...hit, onHit: gainWindWhisper }))),
);
normals[0].hitsAfterEnd = frameHits("wind", [6, 12, 18], 0.084, 0, 0.1833);

const movingShot: Action = {
  id: "moving-shot",
  name: "移動射撃",
  category: "通常攻撃",
  hits: withFirstHit(frameHits("wind", [12], 0.672, 1.2, 0.3), {
    onHit: (combat, actor) => {
      if (combat.characterStageFor(actor) >= 2) gainWindWhisper(combat, actor);
    },
  }),
};

function hitChargedArrow(combat: Combat, actor: Actor): void {
  if (combat.characterStageFor(actor) >= 6)
    combat.buff({ ...whisperOfWind, target: actor.id });
  const stacks = combat.resource(bloom);
  if (stacks === 4) {
    combat.setResource(bloom, 0);
    combat.hit({
      element: "wood",
      multiplier: 1.68,
      charge: 0.6299,
      breakMultiplier: 0.1583,
      consumes: (marks) => (marks.wind ? { wind: 1 } : { wood: 1 }),
    });
  } else if (combat.hasBuff(windBreath, actor.id)) {
    combat.setResource(bloom, stacks + 1);
  }
}

/** @see [Charged shots](../../../docs/specs/mechanics.md#入力と着弾) */
const chargedAttack: Action = {
  id: "charged",
  name: "チャージ攻撃",
  category: "チャージ攻撃",
  hits: frameHits("wind", [27, 33], 0.504, 0.6299, 0.1583).map((hit) => ({
    ...hit,
    onHit: hitChargedArrow,
  })),
  hitsAfterEnd: frameHits("wind", [6, 12, 18, 24, 30], 0.105, 0, 0.1),
};

const resonanceHits = [
  ...frameHits("wood", [10, 21, 39, 57], 0.42, 0.43, 0.1083),
  ...frameHits("wind", [57, 63, 69, 75, 81], 0.315, 0.43, 0.1083),
  ...frameHits("wind", [80, 80, 80, 80, 80], 0.504, 0, 0.1),
];
const resonance: Action = {
  id: "resonance",
  name: "穿流の舞",
  category: "星響スキル",
  cooldown: 18,
  hits: (combat, actor) =>
    withFirstHit(resonanceHits, {
      consumes: { wood: 1 },
      grantsMarks:
        combat.characterStageFor(actor) >= 1 ? { wind: 1 } : undefined,
    }),
};

const ultimateFirstFrame = 133;
const ultimate: Action = {
  id: "ultimate",
  name: "烈風のロンド",
  category: "星極スキル",
  /** @see [Clock pauses](../../../docs/specs/mechanics.md#星極スキルの停止時間) */
  battleClockPause: ultimateFirstFrame / framesPerSecond,
  chargeCost: 100,
  hits: [
    {
      ...frameHits("wind", [ultimateFirstFrame], 1.575, 0, 0.1416)[0],
      consumes: { wind: 2 },
      onConsumeMarks: (combat, actor) => {
        if (combat.characterStageFor(actor) < 4) return;
        combat.gainMarks("wood", 1);
        combat.consumeMark("wood");
      },
    },
    ...withFirstHit(
      frameHits("wind", [141, 147, 153, 159, 165], 0.525, 0, 0.1416),
      {
        consumes: { wood: 2 },
      },
    ),
  ],
};

const normalCombo = normals.map((action) => action.id);
const movingCombo = ["normal-1", "normal-2", movingShot.id];
const chargedCombo = ["charged", "charged", "charged"];

export const symphoria: Character = {
  actor: {
    id: "symphoria",
    name: "シンフォーリア",
    level: 100,
    baseAttack: 740,
    baseDefense: 153,
    baseHp: 3544,
    /** @see [Estimated EX strength](https://promilia.ennead.cc/ja/characters/symphoria) */
    baseExStrength: 422,
    breakValue: 375,
    bonuses: { criticalRate: 0.05 },
    chargePerSecond: { active: 0.417, reserve: 0.2084 },
  },
  combos: {
    inputBounds: {},
    normalSequence: normals,
    actions: [movingShot],
    addChoices({ previous, add }) {
      if (previous === "normal-1" || previous === "normal-2") add(movingShot);
    },
    optimalCombos: [
      ["resonance"],
      ["ultimate"],
      ["resonance", "ultimate"],
      normalCombo,
      movingCombo,
      [...normalCombo, ...normalCombo, ...chargedCombo],
      { minStage: 2, ids: [...normalCombo, ...movingCombo, ...chargedCombo] },
      chargedCombo,
      ["charged"],
    ],
  },
  elements: ["wind", "wood"],
  starBlessings: {
    baseAttack: 232,
    baseDefense: 82,
    baseHp: 1780,
    baseExStrength: 462,
  },
  normalAttack: normals[0],
  chargedAttack,
  resonance,
  ultimate,
  onEntry: {
    id: "entry",
    name: "消えない余韻",
    category: "星閃スキル",
    cooldown: 24,
    grantsMarksOnEnd: { wood: 1 },
    hits: [
      ...frameHits("wind", [12], 0.315, 0.3499, 0.0883),
      ...frameHits("wind", [18], 0.42, 0.3499, 0.0883),
    ],
  },
  jointAttack: { element: "wind", multiplier: 0.84, breakMultiplier: 0.4166 },
  onBattleStart: (combat, actor) => {
    if (combat.characterStageFor(actor) >= 1)
      combat.buff({
        id: "若葉の芽吹き",
        target: actor.id,
        duration: Infinity,
        bonuses: { exDamageBonus: 0.12 },
      });
  },
};
