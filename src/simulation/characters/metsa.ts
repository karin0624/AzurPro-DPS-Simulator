import { evenHits, frameHits } from "../hits.ts";
import { framesPerSecond, frameTimes } from "../timing.ts";
import {
  type Action,
  type Actor,
  type Character,
  partyTarget,
} from "../types.ts";

const brambles = "茨";
const garden = "ガーデンの風";
const seed = "霊木の種";
const ultimateSeed = "星極スキルの霊木の種";
const healingSeed = "蝶生の種";
const elements = ["wood", "wind"] as const;
const ultimateFrames = [143, 155, 167, 181, 193];
const exitHealTimes = frameTimes([46, 61, 79, 98]);

const charge: Action = {
  id: "charged",
  name: "チャージ攻撃",
  category: "チャージ攻撃",
  hits: frameHits(
    "wood",
    [48, 51, 63, 69, 76, 83, 90],
    0.315,
    0.46,
    0.1142,
  ).map((hit, index) =>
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
  onEnd: (combat, actor) => {
    const chargeSeeds = combat.resource(seed) + combat.resource(ultimateSeed);
    const healingSeeds = combat.resource(healingSeed);
    combat.setResource(seed, 0);
    combat.setResource(ultimateSeed, 0);
    combat.setResource(healingSeed, 0);
    if (healingSeeds) combat.healParty(actor, "チャージ攻撃");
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
            0.04 + 0.01 * Math.floor((actor.baseHp ?? 0) / 4000),
          ),
        },
      });
    }
  },
};

const [firstResonanceHit, ...resonanceHits] = evenHits(
  "wood",
  0.25,
  114 / framesPerSecond,
  18,
  0.42,
  0.27,
  0.0666,
);

const resonance: Action = {
  id: "resonance",
  name: "疾る若葉",
  category: "星響スキル",
  cooldown: 24,
  hits: [
    {
      ...firstResonanceHit,
      onHit: (combat) =>
        combat.setResource(seed, Math.min(6, combat.resource(seed) + 4)),
    },
    ...resonanceHits,
  ],
  grantsMarks: { wind: 1 },
};

const ultimate: Action = {
  id: "ultimate",
  name: "翠緑の祈り",
  category: "星極スキル",
  chargeCost: 100,
  hits: frameHits("wood", ultimateFrames, 2.625, 0, 0.36).map((hit, index) =>
    index === 0
      ? {
          ...hit,
          consumes: (marks) => (marks.wood ? { wood: 1 } : { wind: 1 }),
          onConsumeMarks: (combat, actor) =>
            combat.buff({
              id: "翠緑の祈り",
              target: partyTarget,
              duration: 24,
              elements,
              bonuses: {
                elementDamageBonus: Math.min(
                  0.32,
                  0.16 + 0.01 * Math.floor((actor.baseHp ?? 0) / 1_000),
                ),
              },
            }),
        }
      : hit,
  ),
  grantsMarks: { wood: 1, wind: 1 },
  onStart: (combat, actor) => {
    combat.schedule(frameTimes(ultimateFrames), () =>
      combat.healParty(actor, "星極スキル"),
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
  jointAttack: { element: "wood", multiplier: 0.84, breakMultiplier: 0.7083 },
  actor,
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
    onStart: (combat, actor) =>
      combat.schedule(exitHealTimes, () =>
        combat.healParty(actor, "星閃スキル"),
      ),
  },
  wantsFieldTime: (combat, { anima }) =>
    !combat.hasBuff(brambles) ||
    !combat.hasBuff(garden) ||
    (anima === "新生" && !combat.hasBuff(anima)),
  rotation: (combat) => {
    if (!combat.ready(actor, resonance)) return [];
    return combat.ready(actor, ultimate)
      ? [ultimate, resonance, charge]
      : [resonance, charge];
  },
};
