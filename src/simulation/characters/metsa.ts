import type { Combat } from "../combat.ts";
import { evenHits, frameHits } from "../hits.ts";
import {
  type Action,
  type Actor,
  type Character,
  partyTarget,
} from "../types.ts";

export const brambles = "茨";
export const garden = "ガーデンの風";
const seed = "霊木の種";
const ultimateSeed = "星極スキルの霊木の種";
const healingSeed = "蝶生の種";
const activationOfAnima = "風または木の刻印獲得";
const windMarkAt = 74 / 60;
const baseHp = 6675 + 3708;
const elements = ["wood", "wind"] as const;
const ultimateFrames = [143, 155, 167, 181, 193];

function applyLightOfMercy(combat: Combat): void {
  for (const { character } of combat.members) {
    combat.buff({
      id: "慈悲の光",
      target: character.actor.id,
      duration: 30,
      bonuses: { attackRate: 0.15 },
    });
  }
}

function gainMarkForAnima(
  combat: Combat,
  actor: Actor,
  element: "wind" | "wood",
): void {
  if (combat.gainMarks(element, 1) > 0) {
    combat.buff({ id: activationOfAnima, target: actor.id, duration: 6 });
  }
}

const charge: Action = {
  id: "charged",
  name: "チャージ攻撃",
  category: "チャージ攻撃",
  motionDuration: 1.5,
  hits: frameHits("wood", [48, 51, 63, 69, 76, 83, 90], 0.315, 0.46).map(
    (hit, index) =>
      index === 0
        ? {
            ...hit,
            onHit: (combat) =>
              combat.buff({
                id: brambles,
                target: partyTarget,
                duration: 24,
                bonuses: { defenseReduction: 0.21 },
              }),
          }
        : hit,
  ),
  onStart: (combat, actor) => {
    if (combat.hasBuff(activationOfAnima, actor.id)) {
      combat.buff({
        id: "新生",
        target: partyTarget,
        duration: 20,
        bonuses: { attackRate: 0.18 },
      });
    }
  },
  onMotionEnd: (combat) => {
    const chargeSeeds = combat.resource(seed) + combat.resource(ultimateSeed);
    const healingSeeds = combat.resource(healingSeed);
    combat.setResource(seed, 0);
    combat.setResource(ultimateSeed, 0);
    combat.setResource(healingSeed, 0);
    if (healingSeeds) applyLightOfMercy(combat);
    if (chargeSeeds) {
      for (const { character } of combat.members)
        combat.gainFixedCharge(character.actor, chargeSeeds);
    }
    for (let index = 0; index < chargeSeeds + healingSeeds; index += 1) {
      combat.buff({
        id: garden,
        target: partyTarget,
        duration: 24,
        maxStacks: 4,
        elements,
        bonuses: {
          elementDamageBonus: Math.min(
            0.08,
            0.04 + 0.01 * Math.floor(baseHp / 4000),
          ),
        },
      });
    }
  },
};

const [firstResonanceHit, ...resonanceHits] = evenHits(
  "wood",
  0.25,
  1,
  18,
  0.42,
  0.27,
);

const resonance: Action = {
  id: "resonance",
  name: "疾る若葉",
  category: "星響スキル",
  motionDuration: 3,
  cooldown: 24 * (1 - 0.1 - 0.075),
  hits: [
    {
      ...firstResonanceHit,
      onHit: (combat) =>
        combat.setResource(seed, Math.min(6, combat.resource(seed) + 4)),
    },
    ...resonanceHits,
  ],
  onStart: (combat, actor) =>
    combat.schedule(windMarkAt, () => gainMarkForAnima(combat, actor, "wind")),
};

const ultimate: Action = {
  id: "ultimate",
  name: "翠緑の祈り",
  category: "星極スキル",
  motionDuration: 3.9,
  chargeCost: 100,
  hits: frameHits("wood", ultimateFrames, 2.625).map((hit, index) =>
    index === 0
      ? {
          ...hit,
          consumes: (combat) =>
            combat.countMarks("wood") ? { wood: 1 } : { wind: 1 },
          onConsumeMarks: (combat) =>
            combat.buff({
              id: "翠緑の祈り",
              target: partyTarget,
              duration: 24,
              elements,
              bonuses: {
                elementDamageBonus: Math.min(
                  0.32,
                  0.16 + 0.01 * Math.floor(baseHp / 1_000),
                ),
              },
            }),
        }
      : hit,
  ),
  onStart: (combat, actor) => {
    for (const frame of ultimateFrames) {
      combat.schedule(frame / 60, () => applyLightOfMercy(combat));
    }
    combat.schedule(123 / 60, () => gainMarkForAnima(combat, actor, "wood"));
    combat.schedule(128 / 60, () => gainMarkForAnima(combat, actor, "wind"));
  },
  onMotionEnd: (combat) => {
    combat.setResource(ultimateSeed, combat.resource(ultimateSeed) + 3);
    combat.setResource(healingSeed, combat.resource(healingSeed) + 3);
  },
};

const actor: Actor = {
  id: "metsa",
  name: "メーツァ",
  level: 100,
  chargePerSecond: { active: 0.417, reserve: 0.2084 },
  baseAttack: 1287 + 620,
  flatAttack: 300,
  elementBonuses: { wood: 1.08 },
  bonuses: {
    attackRate: 0.215,
    criticalRate: 0.05,
    exStrength: 230,
    chargeRecovery: 0.3 + 0.07,
  },
};

export const metsa: Character = {
  actor,
  elements,
  normalAttack: {
    id: "normal",
    name: "通常攻撃",
    motionDuration: 0.5,
    hits: [{ at: 1 / 3, element: "wood", multiplier: 0.105, charge: 0.17 }],
  },
  onExit: {
    id: "exit",
    name: "森の残影",
    category: "星閃スキル",
    motionDuration: 1,
    cooldown: 24 * 0.9,
    onStart: (combat) => {
      for (const frame of [46, 61, 79, 98]) {
        combat.schedule(frame / 60, () => applyLightOfMercy(combat));
      }
    },
  },
  rotation: (combat) => {
    if (!combat.ready(actor, resonance)) return [];
    return combat.ready(actor, ultimate)
      ? [ultimate, resonance, charge]
      : [resonance, charge];
  },
};
