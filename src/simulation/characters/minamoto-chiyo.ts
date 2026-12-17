import type { Combat } from "../combat.ts";
import { frameHits, withFirstHit } from "../hits.ts";
import { framesPerSecond, frameTimes } from "../timing.ts";
import type { Action, Actor, Character } from "../types.ts";
import { normalSequence } from "./normal-sequence.ts";

const hellfire = "業火";
const quickCharge = "minamoto-chiyo:チャージ時間短縮";
const hellfireLimit = 6;
const darkMarks = { dark: 2 };

function gainHellfire(combat: Combat, actor: Actor, amount: number) {
  const current = combat.resource(hellfire);
  const gained = Math.min(hellfireLimit - current, amount);
  combat.setResource(hellfire, current + gained);
  if (combat.characterStageFor(actor) >= 1)
    combat.buff(
      {
        id: "第一歩：決意を固める",
        target: actor.id,
        duration: 15,
        maxStacks: 6,
        bonuses: { criticalRate: 0.05 },
      },
      gained,
    );
}

function consumeHellfire(combat: Combat, actor: Actor, limit: number) {
  const current = combat.resource(hellfire);
  const spent = Math.min(current, limit);
  combat.setResource(hellfire, current - spent);
  if (combat.characterStageFor(actor) >= 4)
    combat.buff(
      {
        id: "第四歩：騒がしい出会い",
        target: actor.id,
        duration: 15,
        maxStacks: 6,
        elements: ["dark"],
        bonuses: { elementDamageBonus: 0.08 },
      },
      spent,
    );
}

function shortenCharge(combat: Combat) {
  combat.setResource(quickCharge, 1);
}

/** @see [Hit estimates](../../../docs/specs/mechanics.md#攻撃の時刻と命中数) */
const normalHits = [
  frameHits("dark", [9], 0.42, 0.5, 0.125),
  [
    ...frameHits("dark", [8, 23], 0.315, 0.33, 0.0833),
    ...frameHits("dark", [28], 0.42, 0.33, 0.0833),
  ],
  [
    ...frameHits("dark", [8], 0.315, 0.25, 0.0625),
    ...frameHits("dark", [22, 37], 0.42, 0.25, 0.0625),
    ...frameHits(
      "dark",
      [43, 57, 71, 89, 110, 120, 123, 128, 134, 142],
      0.525,
      0.25,
      0.0625,
    ),
  ],
  frameHits("dark", [8, 13, 18, 23, 28, 33, 38, 43], 0.252, 0.25, 0.0625),
  frameHits("dark", [8, 23, 57, 66, 74, 81], 0.42, 0.25, 0.0625),
];
/** @see [Input timing](../../../docs/specs/mechanics.md#攻撃の時刻と命中数) */
const normalDelays = frameTimes([21, 36, 148, 66, 105]);
const normals = normalSequence("乱刀・断界", normalHits).map(
  (action, index) => ({
    ...action,
    attackInputDelay: normalDelays[index],
  }),
);

/** @see [Hit estimates](../../../docs/specs/mechanics.md#攻撃の時刻と命中数) */
const demonHandFrames = [
  [3, [[31], [70], [91], [126, 132, 138]]],
  [4, [[34, 40, 46]]],
  [5, [[86, 93, 100]]],
] as const;

for (const [step, frames] of demonHandFrames) {
  const attacks = normalHits[step - 1];
  normals[step - 1] = {
    ...normals[step - 1],
    heldMarkAlternatives: darkMarks,
    hits(combat, actor) {
      const stage = combat.characterStageFor(actor);
      const hits =
        stage >= 6
          ? attacks.map((hit) => ({ ...hit, multiplier: hit.multiplier * 2 }))
          : [...attacks];
      const multiplier =
        combat.countMarks("dark") >= darkMarks.dark ? 2.835 : 1.89;
      for (const group of frames.slice(0, combat.resource(hellfire))) {
        const hand = frameHits("dark", group, multiplier / group.length);
        if (step === 5 && stage >= 2)
          hand[0].onHit = (combat, actor) => gainHellfire(combat, actor, 2);
        hits.push(...hand);
      }
      return hits.sort((a, b) => a.at - b.at);
    },
    onStart(combat, actor) {
      consumeHellfire(combat, actor, frames.length);
      if (step === 5) shortenCharge(combat);
    },
  };
}

/** @see [Hit estimates](../../../docs/specs/mechanics.md#攻撃の時刻と命中数) */
const chargedHits = [
  ...frameHits("dark", [0], 0.945, 0.2, 0.05),
  ...frameHits("dark", [22, 30], 0.42, 0.2, 0.05),
  ...frameHits("dark", [80, 86, 92, 98, 104, 110], 0.63, 0.2, 0.05),
];

const charged: Action = {
  id: "charged",
  name: "チャージ攻撃（2段階）",
  category: "チャージ攻撃",
  hits(combat, actor) {
    const tuned = combat.characterStageFor(actor) >= 2;
    const hold = combat.resource(quickCharge) ? 39 : 78;
    const hits = chargedHits.map((hit) => ({
      ...hit,
      at: hit.at + hold / framesPerSecond,
      multiplier: hit.multiplier * (tuned ? 2 : 1),
    }));
    return withFirstHit(hits, {
      grantsMarks: tuned ? { dark: 1 } : undefined,
      onHit: (combat, actor) => gainHellfire(combat, actor, tuned ? 4 : 3),
    });
  },
  onStart: (combat) => combat.setResource(quickCharge, 0),
};

const resonance: Action = {
  id: "resonance",
  name: "刹那百連斬",
  category: "星響スキル",
  cooldown: 10,
  /** @see [Input timing](../../../docs/specs/mechanics.md#攻撃の時刻と命中数) */
  attackInputDelay: 1.4,
  hits: withFirstHit(
    [
      ...frameHits("dark", [16], 1.47, 0.4, 0.1),
      ...frameHits("dark", [22, 28, 34, 40, 46, 52], 1.05, 0.4, 0.1),
    ],
    {
      grantsMarks: { dark: 1 },
      onHit(combat, actor) {
        gainHellfire(combat, actor, 3);
        shortenCharge(combat);
      },
    },
  ),
};

const ultimate: Action = {
  id: "ultimate",
  name: "朧影抜刀",
  category: "星極スキル",
  /** @see [Clock pauses](../../../docs/specs/mechanics.md#星極スキルの停止時間) */
  battleClockPause: 1.95,
  /** @see [Input timing](../../../docs/specs/mechanics.md#攻撃の時刻と命中数) */
  effectDuration: 4.95,
  chargeCost: 100,
  hits: withFirstHit(
    [
      ...frameHits("dark", [117, 123, 129, 135, 141], 2.1, 0, 0.3),
      ...frameHits("dark", [147], 4.2, 0, 0.3),
      ...frameHits("dark", [153], 10.5, 0, 0.3),
    ],
    {
      grantsMarks: darkMarks,
      onHit(combat, actor) {
        gainHellfire(combat, actor, 4);
        shortenCharge(combat);
      },
    },
  ),
  onStart(combat, actor) {
    if (combat.characterStageFor(actor) < 6) return;
    consumeHellfire(combat, actor, hellfireLimit);
    gainHellfire(combat, actor, hellfireLimit);
  },
};

const fromThird = ["normal-3", "normal-4", "normal-5", "charged"];

export const minamotoChiyo: Character = {
  actor: {
    id: "minamoto-chiyo",
    name: "源千代",
    level: 100,
    baseAttack: 882,
    baseHp: 3794,
    baseDefense: 165,
    baseExStrength: 216,
    breakValue: 560,
    bonuses: { criticalRate: 0.05 },
    chargePerSecond: { active: 0.417, reserve: 0.2084 },
  },
  elements: ["dark"],
  starBlessings: { baseAttack: 480, baseHp: 1880, baseDefense: 87 },
  normalAttack: normals[0],
  chargedAttack: charged,
  resonance,
  ultimate,
  jointAttack: { element: "dark", multiplier: 0.84, breakMultiplier: 0.475 },
  onEntry: {
    id: "entry",
    name: "流刀・化影",
    category: "星閃スキル",
    cooldown: 24,
    hits: withFirstHit(
      [
        ...frameHits("dark", [15, 21, 27, 33], 0.42, 0.6, 0.15),
        ...frameHits("dark", [39, 45], 0.21, 0.6, 0.15),
      ],
      {
        onHit: (combat, actor) =>
          gainHellfire(
            combat,
            actor,
            combat.characterStageFor(actor) >= 1 ? 3 : 2,
          ),
      },
    ),
  },
  combos: {
    inputBounds: {
      charge: {},
      readsMarks: true,
      resources: { [hellfire]: [0, 1, 2, 3, 4, 5, 6], [quickCharge]: [0, 1] },
    },
    normalSequence: normals,
    addChoices({ previous, stage, add, choices }) {
      if (
        (previous === "resonance" && stage >= 1) ||
        (previous === "charged" && stage >= 2) ||
        (previous === "ultimate" && stage >= 6)
      ) {
        choices.delete(normals[0].id);
        add(normals[2]);
      }
    },
    optimalCombos: [
      ["resonance", "charged"],
      ["ultimate", "charged"],
      ["resonance", "charged", "ultimate", "charged"],
      ["ultimate", "charged", "resonance", "charged"],
      ["normal-1", "normal-2", ...fromThird],
      { minStage: 1, ids: ["resonance", ...fromThird] },
      { minStage: 2, ids: ["charged", ...fromThird] },
      { minStage: 2, after: ["charged"], ids: fromThird },
      { minStage: 6, ids: ["ultimate", ...fromThird] },
    ],
  },
};
