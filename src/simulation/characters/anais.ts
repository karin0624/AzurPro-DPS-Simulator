import type { Combat } from "../combat.ts";
import { actionHits, frameHits, intervalHits, withFirstHit } from "../hits.ts";
import { intervalTimes } from "../timing.ts";
import {
  type Action,
  type Actor,
  type Character,
  partyTarget,
} from "../types.ts";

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

function chargeParty(combat: Combat, charge: number): void {
  for (const { character } of combat.members)
    combat.gainFixedCharge(character.actor, charge);
}

const resonance: Action = {
  id: "resonance",
  name: noMischief,
  category: "星響スキル",
  cooldown: 24,
  healsParty: ["start"],
  grantsMarks: { light: 1 },
  hits: [
    ...frameHits("light", [22], 0.315, 0.37, 0.0916),
    ...frameHits("light", [32], 0.84, 0.37, 0.0916),
    ...frameHits("light", [38, 44, 50], 0.567, 0.37, 0.0916),
  ],
  supportEffects: (combat, actor) => {
    const stage = combat.characterStageFor(actor);
    return [
      { buff: attackBuff(stage) },
      ...(stage >= 4 ? [{ buff: grassland }] : []),
    ];
  },
  onStart: (combat, actor) => {
    heal(combat, actor, "星響スキル");
    combat.buff({
      ...attackBuff(combat.characterStageFor(actor)),
      target: partyTarget,
    });
  },
};
const tunedResonance: Action = { ...resonance, cooldown: 24 * 0.84 };

const charged: Action = {
  id: "derived-charged",
  name: secondForm,
  category: "チャージ攻撃",
  hits: withFirstHit(
    intervalHits("light", 0.4, 0.1, 14, 0.336, 0.2399, 0.0595),
    {
      healsParty: ["hit"],
      supportEffects: (combat, actor) =>
        combat.characterStageFor(actor) >= 4
          ? [{ buff: detective }, { buff: grassland }]
          : [{ buff: detective }],
      onHit: (combat, actor) => {
        heal(combat, actor, "チャージ攻撃");
        combat.buff({ ...detective, target: partyTarget });
      },
    },
  ),
};

function ultimatePeriodicHealingTimes(combat: Combat, actor: Actor): number[] {
  const end = combat.motionDuration(
    actor,
    ultimate,
    actionHits(combat, actor, ultimate),
  );
  return ultimateHealTimes.map((at) => end + at);
}

const ultimate: Action = {
  id: "ultimate",
  name: healingTime,
  category: "星極スキル",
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
      supportEffects: (combat, actor) => [
        {
          buff: healingBuff(combat.characterStageFor(actor) >= 6),
          consumes: true,
          charge: combat.characterStageFor(actor) >= 6 ? 8 : undefined,
        },
      ],
      onConsumeMarks: (combat, actor) => {
        const tuned = combat.characterStageFor(actor) >= 6;
        combat.buff({ ...healingBuff(tuned), target: partyTarget });
        if (tuned) chargeParty(combat, 8);
      },
    },
  ),
  supportEffects: (combat, actor) =>
    combat.characterStageFor(actor) >= 4
      ? ultimatePeriodicHealingTimes(combat, actor).map((at) => ({
          buff: grassland,
          at,
        }))
      : [],
  healsParty: ultimatePeriodicHealingTimes,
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
  normalAttack: {
    id: "normal-1",
    name: "愛ある懲罰 1段目",
    category: "通常攻撃",
    hits: frameHits("light", [12, 18], 0.105, 0.18, 0.0458),
  },
  onExit: {
    id: "exit",
    name: "後方支援",
    category: "星閃スキル",
    cooldown: 24,
    supportEffects: [{ buff: exitBuff, target: "field" }],
    onStart: (combat) => combat.buffOnField(exitBuff),
  },
  wantsFieldTime: (combat, { character: { actor } }) =>
    !combat.hasBuff(noMischief) || combat.ready(actor, ultimate),
  rotation: (combat, { character: { actor } }) => {
    const stage = combat.characterStageFor(actor);
    const availableResonance = stage >= 1 ? tunedResonance : resonance;
    if (combat.ready(actor, availableResonance))
      return [
        availableResonance,
        ...(stage >= 2 ? [charged] : []),
        (combat) => (combat.ready(actor, ultimate) ? ultimate : []),
      ];
    return combat.ready(actor, ultimate) ? [ultimate] : [];
  },
};
