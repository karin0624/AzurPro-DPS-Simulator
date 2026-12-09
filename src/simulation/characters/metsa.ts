import type { Combat } from "../combat.ts";
import { actionHits, evenHits, frameHits, withFirstHit } from "../hits.ts";
import { framesPerSecond, frameTimes } from "../timing.ts";
import {
  type Action,
  type Actor,
  type Character,
  type PlannedAction,
  partyTarget,
} from "../types.ts";

const brambles = {
  id: "茨",
  target: partyTarget,
  duration: 24,
  bonuses: { defenseReduction: 0.21 },
};
const garden = "ガーデンの風";
const seed = "霊木の種";
const seedSupply = { id: seed, duration: Infinity };
const ultimateSeed = "星極スキルの霊木の種";
const healingSeed = "蝶生の種";
const elements = ["wood", "wind"] as const;
const ultimateFrames = [143, 155, 167, 181, 193];
const exitHealTimes = frameTimes([46, 61, 79, 98]);
const quickCharge = "渇望に伸びゆく枝葉";
const quickChargeBuff = {
  id: quickCharge,
  duration: 24,
  elements,
  bonuses: { elementDamageTaken: 0.15 },
};
const fruitBuff = {
  id: "歳月が運ぶ果実",
  duration: 24,
  maxStacks: 6,
  elements,
  bonuses: { elementDamageBonus: 0.04 },
};
const gardenBuff = (actor: Actor) => ({
  id: garden,
  duration: 24,
  maxStacks: 4,
  elements,
  bonuses: {
    elementDamageBonus: Math.min(
      0.08,
      0.04 + 0.01 * Math.floor((actor.baseHp ?? 0) / 4000),
    ),
  },
});
const ultimateBuff = (actor: Actor, stage: number) => ({
  id: "翠緑の祈り",
  duration: 24,
  elements,
  bonuses: {
    elementDamageBonus:
      Math.min(0.32, 0.16 + 0.01 * Math.floor((actor.baseHp ?? 0) / 1_000)) +
      (stage >= 4 ? 0.16 : 0),
  },
});
const chargeFrames = [48, 51, 63, 69, 76, 83, 90];
const chargeHits = frameHits("wood", chargeFrames, 0.315, 0.46, 0.1142);
const quickChargeHits = frameHits(
  "wood",
  chargeFrames.map((frame) => frame - 31),
  0.315,
  0.46,
  0.1142,
);

const charge: Action = {
  id: "charged",
  name: "チャージ攻撃",
  category: "チャージ攻撃",
  hits: (combat, actor) =>
    withFirstHit(combat.resource(quickCharge) ? quickChargeHits : chargeHits, {
      partyBuff: {
        ...brambles,
        maxStacks: combat.characterStageFor(actor) >= 1 ? 2 : 1,
      },
    }),
  supportEffects: (combat, actor) => {
    const chargeSeeds = combat.resource(seed) + combat.resource(ultimateSeed);
    const seeds = chargeSeeds + combat.resource(healingSeed);
    return [
      {
        buff: gardenBuff(actor),
        at: "end",
        stacks: Math.min(4, seeds || 4),
        charge: chargeSeeds * (combat.characterStageFor(actor) >= 6 ? 2 : 1),
        requiresBuff: seeds ? undefined : { id: seed, target: "self" },
      },
      ...(combat.characterStageFor(actor) >= 2
        ? [{ buff: quickChargeBuff }]
        : []),
    ];
  },
  healsParty: (combat) => (combat.resource(healingSeed) ? ["end"] : []),
  onStart: (combat, actor) => {
    if (combat.characterStageFor(actor) < 2) return;
    combat.setResource(quickCharge, 0);
    combat.buff({ ...quickChargeBuff, target: partyTarget });
  },
  onEnd: (combat, actor) => {
    const chargeSeeds = combat.resource(seed) + combat.resource(ultimateSeed);
    const healingSeeds = combat.resource(healingSeed);
    combat.setResource(seed, 0);
    combat.setResource(ultimateSeed, 0);
    combat.setResource(healingSeed, 0);
    if (healingSeeds) combat.healParty(actor, "チャージ攻撃");
    if (chargeSeeds) {
      const chargePerSeed = combat.characterStageFor(actor) >= 6 ? 2 : 1;
      for (const { character } of combat.members)
        combat.gainFixedCharge(character.actor, chargeSeeds * chargePerSeed);
    }
    combat.buff(
      { ...gardenBuff(actor), target: partyTarget },
      chargeSeeds + healingSeeds,
    );
  },
};

const resonance: Action = {
  id: "resonance",
  name: "疾る若葉",
  category: "星響スキル",
  cooldown: 24,
  hits: (combat, actor) => {
    const multiplier = 0.42 * (combat.characterStageFor(actor) >= 4 ? 1.1 : 1);
    return withFirstHit(
      evenHits(
        "wood",
        0.25,
        114 / framesPerSecond,
        18,
        multiplier,
        0.27,
        0.0666,
      ),
      {
        supportEffects: [{ buff: seedSupply, target: "self" }],
        onHit: (combat) =>
          combat.setResource(seed, Math.min(6, combat.resource(seed) + 4)),
      },
    );
  },
  grantsMarks: { wind: 1 },
};

function skillHeal(
  combat: Combat,
  actor: Actor,
  category: "星極スキル" | "星閃スキル",
) {
  combat.healParty(actor, category);
  if (combat.characterStageFor(actor) >= 6)
    combat.buff({ ...fruitBuff, target: partyTarget });
}

function ultimateHealTimes(combat: Combat, actor: Actor): number[] {
  return actionHits(combat, actor, ultimate).map(({ at }) => at);
}

const ultimate: Action = {
  id: "ultimate",
  name: "翠緑の祈り",
  category: "星極スキル",
  battleClockPause: 1.73,
  chargeCost: 100,
  hits: (combat, actor) => {
    const multiplier =
      2.625 * (combat.characterStageFor(actor) >= 1 ? 1.12 : 1);
    return withFirstHit(
      frameHits("wood", ultimateFrames, multiplier, 0, 0.36),
      {
        consumes: (marks) => (marks.wood ? { wood: 1 } : { wind: 1 }),
        supportEffects: [
          {
            buff: ultimateBuff(actor, combat.characterStageFor(actor)),
            consumes: true,
          },
        ],
        onConsumeMarks: (combat, actor) =>
          combat.buff({
            ...ultimateBuff(actor, combat.characterStageFor(actor)),
            target: partyTarget,
          }),
      },
    );
  },
  grantsMarks: { wood: 1, wind: 1 },
  healsParty: ultimateHealTimes,
  supportEffects: (combat, actor) => [
    { buff: seedSupply, target: "self", at: "end" },
    ...(combat.characterStageFor(actor) >= 6
      ? ultimateHealTimes(combat, actor).map((at) => ({ buff: fruitBuff, at }))
      : []),
  ],
  onStart: (combat, actor) => {
    if (combat.characterStageFor(actor) >= 2)
      combat.setResource(quickCharge, 1);
    combat.schedule(ultimateHealTimes(combat, actor), (combat) =>
      skillHeal(combat, actor, "星極スキル"),
    );
  },
  onEnd: (combat) => {
    combat.setResource(ultimateSeed, combat.resource(ultimateSeed) + 3);
    combat.setResource(healingSeed, combat.resource(healingSeed) + 3);
  },
};

const actor: Actor = {
  id: "metsa",
  name: "メーツァ",
  level: 100,
  chargePerSecond: { active: 0.417, reserve: 0.2084 },
  baseAttack: 747,
  baseHp: 3975,
  baseExStrength: 230,
  breakValue: 375,
  bonuses: { criticalRate: 0.05 },
};

export const metsa: Character = {
  resonance,
  chargedAttack: charge,
  jointAttack: { element: "wood", multiplier: 0.84, breakMultiplier: 0.7083 },
  actor,
  ultimate,
  starBlessings: { baseAttack: 420, baseHp: 2100 },
  elements,
  normalAttack: {
    id: "normal",
    name: "通常攻撃",
    hits: [
      {
        at: 1 / 3,
        element: "wood",
        multiplier: 0.105,
        charge: 0.17,
        breakMultiplier: 0.0416,
      },
    ],
  },
  onExit: {
    id: "exit",
    name: "森の残影",
    category: "星閃スキル",
    effectDuration: exitHealTimes.at(-1),
    cooldown: 24,
    healsParty: exitHealTimes,
    supportEffects: (combat, actor) =>
      combat.characterStageFor(actor) >= 6
        ? exitHealTimes.map((at) => ({ buff: fruitBuff, at }))
        : [],
    onStart: (combat, actor) =>
      combat.schedule(exitHealTimes, (combat) =>
        skillHeal(combat, actor, "星閃スキル"),
      ),
  },
  wantsFieldTime: (combat, { character: { actor } }) =>
    !combat.hasBuff(brambles.id) ||
    !combat.hasBuff(garden) ||
    (combat.animaFor(actor)?.id === "rebirth" && !combat.hasBuff("rebirth")),
  rotation: (combat, { character: { actor } }) => {
    if (!combat.ready(actor, resonance)) return [];
    const stage = combat.characterStageFor(actor);
    const actions: PlannedAction[] = [resonance];
    if (stage >= 2) {
      actions.push((combat) =>
        combat.ready(actor, ultimate) ? [ultimate, charge] : charge,
      );
    } else {
      if (combat.ready(actor, ultimate)) actions.unshift(ultimate);
      actions.push(charge);
    }
    if (stage >= 1)
      actions.push((combat) => (combat.buff(brambles, 0) < 2 ? [charge] : []));
    return actions;
  },
};
