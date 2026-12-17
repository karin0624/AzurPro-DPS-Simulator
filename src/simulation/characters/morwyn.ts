import type { Combat } from "../combat.ts";
import { evenHits, firstHitTime, frameHits, withFirstHit } from "../hits.ts";
import { second } from "../timing.ts";
import type { Action, Actor, Character } from "../types.ts";
import { normalSequence } from "./normal-sequence.ts";

const lightning = "lightning";
const wind = "wind";
const lightningMark = { lightning: 1 };
const sparkle = { id: "煌めき", duration: 8 };
const dazzling = {
  id: "幻惑",
  duration: 8,
  maxStacks: 3,
  bonuses: { exStrengthRate: 0.1 },
};

/** @see [Hit windows and multipliers](https://promilia.wiki/content/v2/details/hero/109001.json.gz) */
const fourthHits = [
  ...frameHits(wind, [7, 11, 15], 0.378, 0.3, 0.0761),
  ...frameHits(lightning, [29], 0.84, 0.3, 0.0761),
  ...frameHits(lightning, [45, 49, 53], 0.378, 0.3, 0.0761),
];
const fourthWithSparkle = withFirstHit(fourthHits, { consumes: lightningMark });
const normals = normalSequence("ハクオン剣舞", [
  [
    ...frameHits(lightning, [12], 0.294, 0.27, 0.0666),
    ...frameHits(wind, [13], 0.294, 0.27, 0.0666),
  ],
  [
    ...frameHits(lightning, [6, 10, 14], 0.21, 0.2599, 0.0645),
    ...frameHits(wind, [26], 0.609, 0.2599, 0.0645),
  ],
  [
    ...frameHits(wind, [12, 24, 36, 48, 60], 0.294, 0.2399, 0.0601),
    ...frameHits(lightning, [18, 30, 42, 54], 0.294, 0.2399, 0.0601),
  ],
  fourthHits,
  withFirstHit(
    [
      ...frameHits(lightning, [4, 12, 20], 0.378, 0.2599, 0.065),
      ...frameHits(wind, [8, 16], 0.378, 0.2599, 0.065),
      ...frameHits(lightning, [47, 56, 61, 66, 71], 0.483, 0.2599, 0.065),
    ],
    { grantsMarks: lightningMark },
  ),
]);
normals[3].hits = (combat, actor, inputAt) =>
  combat.hasBuff(
    sparkle.id,
    actor.id,
    inputAt + Math.round(fourthHits[0].at * second),
  )
    ? fourthWithSparkle
    : fourthHits;

const charged: Action = {
  id: "charged",
  name: "チャージ攻撃",
  category: "チャージ攻撃",
  hits: [
    ...frameHits(lightning, [5, 20], 0.567, 0.92, 0.2305),
    ...frameHits(lightning, [60], 2.835, 0.92, 0.2305),
  ].map((hit) => ({
    ...hit,
    onHit: (combat: Combat, actor: Actor) => {
      if (combat.countMarks(lightning)) combat.gainFixedCharge(actor, 1);
    },
  })),
};

const resonance = {
  id: "resonance",
  name: "躍動せし雷轟",
  category: "星響スキル",
  cooldown: 15,
  maxCharges: 2,
  hits: frameHits(lightning, [3, 8, 13, 29], 0.756, 0.33, 0.0833),
} satisfies Action;

const entry: Action = {
  id: "entry",
  name: "烈風旋",
  category: "星閃スキル",
  cooldown: 24,
  /** @see [Entry timing and charge](../../../docs/specs/mechanics.md#入力と着弾) */
  hits: evenHits(lightning, 0.25, 1, 4, 0.945, 0.9, 0.225),
};

const followUp: Action = {
  id: "follow-up",
  name: "追撃",
  category: "チャージ攻撃",
  hits: withFirstHit(frameHits(lightning, [13, 18, 23], 0.882, 0.37, 0.0916), {
    consumes: lightningMark,
  }),
  onStart: (combat, actor) => {
    combat.buff({ ...sparkle, target: actor.id });
    if (combat.characterStageFor(actor) >= 6)
      combat.buff({ ...dazzling, target: actor.id });
  },
};

const ultimateHits = withFirstHit(
  [
    ...frameHits(lightning, [135, 140, 145], 1.134, 0, 0.1631),
    ...frameHits(lightning, [183], 1.89, 0, 0.1631),
    ...frameHits(
      lightning,
      [189, 195, 201, 207, 213, 219, 225, 231],
      1.134,
      0,
      0.1631,
    ),
  ],
  { consumes: { lightning: 2, wind: 2 } },
);

const ultimate: Action = {
  id: "ultimate",
  name: "華麗なる剣舞楽章",
  category: "星極スキル",
  /** @see [Clock pauses](../../../docs/specs/mechanics.md#星極スキルの停止時間) */
  battleClockPause: firstHitTime(ultimateHits),
  chargeCost: 100,
  hits: ultimateHits,
  onStart: (combat, actor) => {
    combat.reduceActionCooldown(actor, resonance, Infinity);
    combat.reduceActionCooldown(actor, entry, Infinity);
    combat.removeBuff(dazzling.id, actor.id);
  },
};

const actor: Actor = {
  id: "morwyn",
  name: "モーレン",
  level: 100,
  baseAttack: 823,
  baseHp: 3780,
  baseDefense: 165,
  /** @see [Estimated EX strength](https://promilia.ennead.cc/ja/characters/morwyn) */
  baseExStrength: 435,
  breakValue: 375,
  bonuses: { criticalRate: 0.05, exDamageBonus: 0.2 },
  chargePerSecond: { active: 0.417, reserve: 0.2084 },
  onOverlimitDamage(combat, actor, element) {
    const stage = combat.characterStageFor(actor);
    if (stage < 2) return;
    const target = actor.id;
    combat.buff({
      id: "袈裟斬り",
      target,
      duration: 15,
      bonuses: { exStrengthRate: 0.2 },
    });
    combat.gainFixedCharge(actor, 3);
    if (stage >= 4 && (element === wind || element === lightning))
      combat.buff({
        id: `成形:${element}`,
        target,
        duration: 10,
        elements: [element],
        bonuses: { elementDamageBonus: 0.2 },
      });
    if (stage >= 6 && element === lightning)
      combat.buff({
        id: "幻惑（EX会心率）",
        target,
        duration: 12,
        bonuses: { exCriticalRate: 0.2 },
      });
  },
};

const afterFollowUp = [followUp.id, "normal-4", "normal-5"];
const resonanceCombo = [resonance.id, ...afterFollowUp];

export const morwyn: Character = {
  actor,
  elements: [lightning, wind],
  starBlessings: {
    baseAttack: 232,
    baseDefense: 82,
    baseHp: 1780,
    baseExStrength: 462,
  },
  onBattleStart(combat, actor) {
    if (combat.characterStageFor(actor) >= 1)
      combat.buff({
        id: "マーカー",
        target: actor.id,
        duration: Infinity,
        elements: [lightning],
        bonuses: { elementDamageBonus: 0.25 },
      });
  },
  jointAttack: {
    element: lightning,
    multiplier: 0.84,
    breakMultiplier: 0.4166,
  },
  normalAttack: normals[0],
  chargedAttack: charged,
  onEntry: entry,
  resonance,
  ultimate,
  combos: {
    inputBounds: {
      cooldownReduction: {
        actions: [ultimate.id],
        seconds: resonance.cooldown * resonance.maxCharges,
      },
    },
    normalSequence: normals,
    actions: [followUp],
    addChoices({ previous, add }) {
      if (previous === entry.id || previous === resonance.id) add(followUp);
      if (previous === followUp.id) add(normals[3]);
    },
    optimalCombos: [
      { after: [entry.id], ids: afterFollowUp },
      { after: [entry.id], ids: [...afterFollowUp, ...resonanceCombo] },
      resonanceCombo,
      [...resonanceCombo, ...resonanceCombo],
      ["ultimate"],
      ["ultimate", ...resonanceCombo],
      [...resonanceCombo, "ultimate", ...resonanceCombo],
      normals.map((action) => action.id),
      ["charged"],
    ],
  },
};
