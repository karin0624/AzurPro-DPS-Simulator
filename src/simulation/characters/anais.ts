import type { Combat } from "../combat.ts";
import { frameHits, intervalHits, withFirstHit } from "../hits.ts";
import { intervalTimes } from "../timing.ts";
import {
  type Action,
  type Actor,
  type Character,
  partyTarget,
} from "../types.ts";
import { normalSequence } from "./normal-sequence.ts";

const healingTime = "治療の時間";
const noMischief = "邪魔しちゃメッ！";
const secondForm = "チャージ攻撃の第二形態";
const ultimateHealTimes = intervalTimes(2, 2, 10);
const grassland = {
  id: "大草原のルビッツ",
  category: "チャージ攻撃",
  duration: 24,
  bonuses: { damageBonus: 0.1 },
} as const;
const detective = {
  id: "シィグナ探偵",
  elements: ["light"],
  duration: 24,
  bonuses: { elementDamageTaken: 0.08 },
} as const;
const attackBuff = (stage: number) => ({
  id: noMischief,
  duration: 24,
  bonuses: { attackRate: stage >= 1 ? 0.16 : 0.08 },
});
const healingBuff = (tuned: boolean) =>
  ({
    id: healingTime,
    category: "チャージ攻撃",
    duration: 24,
    bonuses: { damageBonus: tuned ? 0.3 : 0.15 },
  }) as const;
const exitBuff = {
  id: "後方支援",
  duration: 24,
  bonuses: { attackRate: 0.08 },
};

function heal(
  combat: Combat,
  actor: Actor,
  category: Action["category"],
): void {
  combat.healParty(actor, category);
  if (combat.characterStageFor(actor) >= 4)
    combat.buff({ ...grassland, target: partyTarget });
}

const ultimateMarkCharge = 8;

function chargeParty(combat: Combat, charge: number): void {
  for (const { character } of combat.members)
    combat.gainFixedCharge(character.actor, charge);
}

const resonance: Action = {
  id: "resonance",
  name: noMischief,
  category: "星響スキル",
  cooldown: 24,
  grantsMarks: { light: 1 },
  hits: [
    ...frameHits("light", [22], 0.315, 0.37, 0.0916),
    ...frameHits("light", [32], 0.84, 0.37, 0.0916),
    ...frameHits("light", [38, 44, 50], 0.567, 0.37, 0.0916),
  ],
  onStart: (combat, actor) => {
    heal(combat, actor, "星響スキル");
    combat.buff({
      ...attackBuff(combat.characterStageFor(actor)),
      target: partyTarget,
    });
  },
};
const tunedResonance: Action = { ...resonance, cooldown: 24 * 0.84 };

/** @see [Timing assumptions](../../../docs/specs/mechanics.md#入力と着弾) */
const normals = normalSequence("愛ある懲罰", [
  frameHits("light", [12, 18], 0.105, 0.18, 0.0458),
  frameHits("light", [12, 18, 24], 0.168, 0.28, 0.0694),
  withFirstHit(intervalHits("light", 0.2, 0.1, 7, 0.315, 0.4799, 0.1202), {
    onHit: (combat, actor) => heal(combat, actor, "通常攻撃"),
  }),
]);

const chargedHits = withFirstHit(
  intervalHits("light", 0.4, 0.1, 14, 0.336, 0.2399, 0.0595),
  { onHit: (combat, actor) => heal(combat, actor, "チャージ攻撃") },
);
const charged: Action = {
  id: "derived-charged",
  name: secondForm,
  category: "チャージ攻撃",
  hits: chargedHits,
};
const resonanceCharge: Action = {
  ...charged,
  hits: withFirstHit(chargedHits, { partyBuff: detective }),
};

const ultimate: Action = {
  id: "ultimate",
  name: healingTime,
  category: "星極スキル",
  /** @see [Clock pauses](../../../docs/specs/mechanics.md#星極スキルの停止時間) */
  battleClockPause: 1.7,
  chargeCost: 100,
  hits: withFirstHit(
    frameHits(
      "light",
      [128, 140, 152, 164, 176, 188, 200, 212],
      0.735,
      0,
      0.1802,
    ),
    {
      consumes: (marks) => (marks.light ? { light: 1 } : { earth: 1 }),
      onConsumeMarks: (combat, actor) => {
        const tuned = combat.characterStageFor(actor) >= 6;
        combat.buff({ ...healingBuff(tuned), target: partyTarget });
        if (tuned) chargeParty(combat, ultimateMarkCharge);
      },
    },
  ),
  onEnd: (combat, actor) => {
    const castAt = combat.time;
    combat.setResource(healingTime, castAt);
    combat.schedule(ultimateHealTimes, (combat) => {
      if (combat.resource(healingTime) !== castAt) return;
      heal(combat, actor, "星極スキル");
      chargeParty(combat, 1);
    });
  },
};

export const anais: Character = {
  ultimate,
  combos: {
    inputBounds: {
      charge: { pending: { onConsumeMarks: ultimateMarkCharge } },
    },
    normalSequence: normals,
    actions: [resonance, charged],
    addChoices({ stage, previous, add }) {
      if (previous === "normal-3") add(charged);
      if (stage >= 2 && previous === "resonance") add(resonanceCharge);
    },
    optimalCombos: [
      { ids: ["resonance"], maxStage: 1 },
      { ids: ["resonance", "derived-charged"], minStage: 2 },
      ["ultimate"],
      { ids: ["resonance", "ultimate"], maxStage: 1 },
      { ids: ["resonance", "derived-charged", "ultimate"], minStage: 2 },
      ["normal-1", "normal-2", "normal-3", "derived-charged"],
    ],
  },
  resonance: (combat) =>
    combat.characterStageFor(
      combat.active?.character.actor ?? combat.main.character.actor,
    ) >= 1
      ? tunedResonance
      : resonance,
  actor: {
    id: "anais",
    name: "アニス",
    level: 100,
    baseAttack: 632,
    baseHp: 3730,
    baseDefense: 160,
    baseExStrength: 240,
    breakValue: 375,
    bonuses: { criticalRate: 0.05 },
    chargePerSecond: { active: 0.417, reserve: 0.2084 },
  },
  starBlessings: { baseAttack: 420, baseHp: 2100, baseDefense: 91 },
  elements: ["light", "earth"],
  jointAttack: { element: "light", multiplier: 0.84, breakMultiplier: 0.5416 },
  normalAttack: normals[0],
  onExit: {
    id: "exit",
    name: "後方支援",
    category: "星閃スキル",
    cooldown: 24,
    onStart: (combat) => combat.buffOnField(exitBuff),
  },
};
