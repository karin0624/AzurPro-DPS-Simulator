import { type Combat, second } from "../combat.ts";
import { actionHits, frameHits, lastHitTime, withFirstHit } from "../hits.ts";
import { holdsAnyMarks } from "../marks.ts";
import { framesPerSecond } from "../timing.ts";
import type { Action, Actor, Character, SupportEffect } from "../types.ts";

const courage = "勇毅";
const skillWindow = "shalle:投げ槍";
const fifthNormal = "shalle:流水穿";
const heldMarks = { water: 2, light: 2 };
const courageBuff = { id: courage, duration: 8 };
const spearBuff = { id: skillWindow, duration: 8 };
const loyalty = {
  id: "忠誠の冠を戴き",
  duration: 15,
  elements: ["light"],
  bonuses: { elementDamageBonus: 0.1 },
} as const;
const pegasus = {
  id: "ペガサスナイト",
  duration: 16,
  bonuses: { attackRate: 0.2 },
};

function courageEffects(combat: Combat, actor: Actor): SupportEffect[] {
  return [
    { buff: courageBuff, target: "self" },
    ...(combat.characterStageFor(actor) >= 2
      ? [{ buff: loyalty, target: "self" } as const]
      : []),
  ];
}

function spearEffects(combat: Combat, actor: Actor): SupportEffect[] {
  return [
    ...courageEffects(combat, actor),
    { buff: spearBuff, target: "self" },
  ];
}

function grantCourage(combat: Combat, actor: Actor): void {
  combat.buff({ ...courageBuff, target: actor.id });
  if (combat.characterStageFor(actor) >= 2)
    combat.buff({ ...loyalty, target: actor.id });
}

function enableSpear(combat: Combat, actor: Actor): void {
  grantCourage(combat, actor);
  combat.buff({ ...spearBuff, target: actor.id });
}

const normals: Action[] = [
  [
    ...frameHits("water", [5], 0.315, 0.33, 0.0833),
    ...frameHits("water", [10], 0.21, 0.33, 0.0833),
  ],
  frameHits("water", [8, 18], 0.252, 0.4199, 0.105),
  frameHits("water", [8, 16, 34], 0.294, 0.4199, 0.105),
  [
    ...frameHits("water", [32], 0.63, 0.6999, 0.175),
    ...frameHits("water", [35], 1.26, 0.6999, 0.175),
  ],
  frameHits("water", [17, 21, 25, 29, 36], 0.525, 0.37, 0.0916),
  frameHits(
    "water",
    [8, 14, 20, 26, 31, 36, 41, 46, 51],
    0.315,
    0.2099,
    0.0537,
  ),
].map((hits, index) => ({
  id: `normal-${index + 1}`,
  name: `流水穿 ${index + 1}段目`,
  category: "通常攻撃",
  hits:
    index === 5
      ? withFirstHit(hits, {
          grantsMarks: { water: 1 },
          supportEffects: courageEffects,
          onHit: grantCourage,
        })
      : hits,
}));

const resonance: Action = {
  id: "resonance",
  name: "旋光",
  category: "星響スキル",
  cooldown: 16,
  supportEffects: (combat, actor) => [
    ...spearEffects(combat, actor),
    { buff: pegasus, target: "self", at: "end" },
  ],
  onStart: enableSpear,
  hits: [
    ...frameHits("light", [11, 17, 22, 27, 32, 37], 0.84, 0.2599, 0.0651),
    ...frameHits("light", [70], 1.26, 0.2599, 0.0651),
    ...frameHits("light", [75, 80, 85, 90], 0.84, 0.2599, 0.0651),
  ],
  onEnd: (combat, actor) => combat.buff({ ...pegasus, target: actor.id }),
};

const ultimate: Action = {
  id: "ultimate",
  name: "永世の槍",
  category: "星極スキル",
  battleClockPause: 2.03,
  chargeCost: 100,
  supportEffects: spearEffects,
  hits: withFirstHit(
    [
      ...frameHits("light", [134, 141, 149, 156], 2.1, 0, 0.1727),
      ...frameHits("light", [208, 220, 227, 234, 241, 248], 2.94, 0, 0.1727),
      ...frameHits("light", [213], 6.3, 0, 0.1727),
    ],
    { grantsMarks: { light: 1 } },
  ),
  onStart: enableSpear,
};

function hasCourage(combat: Combat, actor: Actor): boolean {
  return combat.hasBuff(courage, actor.id);
}

const fullChargeFrame = 89;
const spear: Action = {
  id: "charged-spear",
  name: "チャージ攻撃の第二形態",
  category: "チャージ攻撃",
  holdForBreak: true,
  inputRequirement: (combat, actor) =>
    hasCourage(combat, actor) ? undefined : `${courage} is required`,
  transitionReference: (fullChargeFrame + 114) / framesPerSecond,
  hits: (combat, actor) => {
    const stage = combat.characterStageFor(actor);
    const enhanced =
      combat.hasBuff(skillWindow, actor.id) &&
      holdsAnyMarks(heldMarks, (element) => combat.countMarks(element));
    const tuning = stage >= 2 ? 1.15 : 1;
    const throwHits = [
      ...frameHits("light", [6], 1.47, 0.6899, 0.1716),
      ...frameHits("light", [49, 59, 64, 69], 0.42, 0.6899, 0.1716),
      ...frameHits("light", [54], 4.2 + (enhanced ? 6.3 : 0), 0.6899, 0.1716),
    ];
    if (stage >= 1)
      throwHits.push(
        ...frameHits("light", [94, 104, 109, 114], 0.63, 0.31, 0.0783),
        ...frameHits("light", [99], 1.68, 0.31, 0.0783),
      );
    return [
      ...frameHits("light", [61, 68, 75, 82, 89], 0.21, 0.61, 0.1516),
      ...throwHits.map((hit) => ({
        ...hit,
        at: hit.at + fullChargeFrame / framesPerSecond,
        multiplier: hit.multiplier * tuning,
      })),
    ];
  },
  onStart: (combat, actor) => {
    combat.buff({ id: courage, target: actor.id, duration: 0 });
    combat.setResource(fifthNormal, 1);
    if (
      combat.characterStageFor(actor) >= 4 &&
      combat.tryEffectCooldown({ id: "己の欲を抑え", duration: 10 })
    ) {
      combat.gainFixedCharge(actor, 3);
      combat.reduceActionCooldown(actor, resonance, 1);
    }
  },
};

const skillSpear = {
  ...spear,
  heldMarkAlternatives: heldMarks,
};
const resonanceCombo = [resonance, skillSpear];

const actor: Actor = {
  id: "shalle",
  name: "シャル",
  level: 100,
  baseAttack: 862,
  baseHp: 3821,
  baseDefense: 172,
  baseExStrength: 190,
  breakValue: 560,
  bonuses: { criticalRate: 0.05 },
  chargePerSecond: { active: 0.417, reserve: 0.2084 },
  onCast: (combat) => combat.setResource(fifthNormal, 0),
};

export const shalle: Character = {
  resonance,
  chargedAttack: spear,
  actor,
  onBattleStart: (combat, actor) => {
    const stage = combat.characterStageFor(actor);
    if (stage >= 1)
      combat.buff({
        id: "誓いの下に立ち",
        target: actor.id,
        duration: Infinity,
        category: "チャージ攻撃",
        bonuses: { criticalRate: 0.1, damageBonus: stage >= 4 ? 0.1 : 0 },
      });
    if (stage >= 6) {
      const effect = {
        target: actor.id,
        duration: Infinity,
        bonuses: { damageBonus: 0.2 },
      };
      combat.buff({ ...effect, id: "栄光の名を戴く" });
      combat.buff({
        ...effect,
        id: "栄光の名を戴く（ブレイク）",
        duringBreak: true,
      });
    }
  },
  elements: ["water", "light"],
  starBlessings: { baseAttack: 480, baseDefense: 87, baseHp: 1880 },
  jointAttack: { element: "light", multiplier: 0.84, breakMultiplier: 0.475 },
  ultimate,
  onEntry: {
    id: "entry",
    name: "踏波",
    category: "星閃スキル",
    cooldown: 24,
    hits: [
      ...frameHits("light", [57], 1.05, 0.86, 0.2138),
      ...frameHits("light", [100, 110, 115, 120], 0.735, 0.86, 0.2138),
      ...frameHits("light", [105], 1.47, 0.86, 0.2138),
    ],
    onStart: (combat) => combat.setResource(fifthNormal, 1),
  },
  normalAttack: normals[0],
  protectsFollowUp: (previous, next) =>
    next === skillSpear && (previous === resonance || previous === ultimate),
  rotation: (combat, { character: { actor } }) => {
    const breakEnd = combat.breakDamageEnd;
    if (
      combat.time < breakEnd &&
      combat.ready(actor, ultimate) &&
      combat.canFinishAction(actor, ultimate, [], breakEnd)
    ) {
      const start = Math.max(combat.time, combat.inputReadyAt(ultimate));
      const lastHit =
        start +
        Math.round(lastHitTime(actionHits(combat, actor, ultimate)) * second);
      const clock = combat.projectBattleClock();
      clock.applyAction(start, combat.clockAction(actor, ultimate));
      if (
        combat.ready(actor, resonance) &&
        !combat.supportBuffStacksAt(
          pegasus.id,
          actor.id,
          lastHit,
          false,
          clock,
        ) &&
        combat.canFinishAction(actor, ultimate, resonanceCombo, breakEnd)
      )
        return [...resonanceCombo, ultimate, skillSpear];
      return [ultimate, skillSpear];
    }
    if (hasCourage(combat, actor) && combat.hasBuff(skillWindow, actor.id))
      return [skillSpear];
    if (combat.ready(actor, resonance)) return resonanceCombo;
    if (
      combat.ready(actor, ultimate) &&
      !combat.shouldHoldForBreak(actor, ultimate)
    )
      return [ultimate, skillSpear];
    if (hasCourage(combat, actor)) return [spear];
    return combat.resource(fifthNormal) ? normals.slice(4) : normals;
  },
};
