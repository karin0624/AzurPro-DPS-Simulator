import type { Combat } from "../combat.ts";
import { frameHits } from "../hits.ts";
import {
  type Action,
  type Actor,
  type Character,
  partyTarget,
} from "../types.ts";
import { destructionMarks } from "./destruction.ts";

const resonanceMark = "ファランタ/刻印";
const resonanceBreakBonus = {
  id: "刻印",
  duration: 15,
  bonuses: { damageTaken: 0.15 },
};
const flight = {
  id: "飛翔",
  duration: 24,
  maxStacks: 6,
  bonuses: { criticalDamageBonus: 0.08 },
};
const hawkCooldown = { id: "孤鷹が峡谷を越える", duration: 10 };
const hawkBonus = { ...hawkCooldown, bonuses: { breakEfficiency: 0.2 } };
const stormBonus = {
  id: "再臨する嵐",
  duration: 15,
  bonuses: { breakEfficiency: 0.42 },
};
const bladeBonus = {
  id: "刃は風に磨かれる",
  duration: 24,
  bonuses: { damageTaken: 0.15 },
};

function grantCriticalDamage(combat: Combat): void {
  combat.buffOnField(flight);
}

const followUps: readonly Action[] = [2.205, 3.15, 3.78].map(
  (multiplier, index) => ({
    id: `follow-up-${index + 1}`,
    name: `追撃 ${index + 1}段目`,
    category: "通常攻撃",
    onStart: grantCriticalDamage,
    hits: (combat, actor) => [
      {
        at: [0.4, 0.47, 0.58][index],
        element: "wind",
        multiplier:
          multiplier * (combat.characterStageFor(actor) >= 1 ? 1.2 : 1),
        breakMultiplier: [0.283, 0.616, 0.5248][index],
        charge: [1.15, 2.4189, 2.1196][index],
        ...(index > 0
          ? {
              consumes: destructionMarks("wind", "lightning", 1),
              breakMultiplierOnConsume: index === 1 ? 0.4275 : 0.5132,
            }
          : {}),
        ...(combat.characterStageFor(actor) >= 2
          ? {
              onHit: (combat: Combat, actor: Actor) => {
                if (combat.tryEffectCooldown(hawkCooldown))
                  combat.buff({ ...hawkBonus, target: actor.id });
              },
            }
          : {}),
      },
    ],
  }),
);

const resonance: Action = {
  id: "resonance",
  name: "裂空の刃",
  category: "星響スキル",
  cooldown: 18,
  hits: [
    ...frameHits("wind", [11, 29, 38, 46], 0.525, 0.56, 0.1388),
    ...frameHits("wind", [69], 0.735, 0.56, 0.1388),
    {
      ...frameHits("wind", [73], 1.89, 0.56, 0.1388)[0],
      grantsMarks: { wind: 2 },
      onHit: (combat) => combat.setResource(resonanceMark, 1),
    },
  ],
};

const ultimateMarkCount = 2;
const ultimate: Action = {
  id: "ultimate",
  name: stormBonus.id,
  category: "星極スキル",
  /** @see [Clock pauses](../../../docs/specs/mechanics.md#星極スキルの停止時間) */
  battleClockPause: 1.3,
  chargeCost: 100,
  hits: (combat, actor) => [
    {
      ...frameHits("wind", [153], 2.52, 0, 0.25)[0],
      ...(combat.characterStageFor(actor) >= 4
        ? {
            onHit: (combat: Combat) =>
              combat.buff({ ...bladeBonus, target: partyTarget }),
          }
        : {}),
    },
    ...frameHits("wind", [156], 2.52, 0, 0.25),
    ...frameHits("wind", [181, 186], 3.15, 0, 0.25),
    {
      ...frameHits("wind", [208], 5.04, 0, 0.25)[0],
      consumes: destructionMarks("wind", "lightning", ultimateMarkCount),
      minimumMarks: ultimateMarkCount,
      breakMultiplierOnConsume: 1.4821,
      onConsumeMarks: (combat, actor) =>
        combat.buff({ ...stormBonus, target: actor.id }),
    },
    ...frameHits("wind", [221, 228, 235], 2.31, 0, 0.25),
  ],
};

const entry: Action = {
  id: "entry",
  name: "追猟の翼",
  category: "星閃スキル",
  cooldown: 24,
  onStart: grantCriticalDamage,
  hits: [
    ...frameHits("wind", [86], 0.525, 0.6299, 0.1583),
    ...frameHits("wind", [91, 94], 0.63, 0.6299, 0.1583),
    ...frameHits("wind", [113], 0.84, 0.6299, 0.1583),
    ...frameHits("wind", [118, 123, 128], 0.42, 0.6299, 0.1583),
  ],
};

const actor: Actor = {
  id: "faridah",
  name: "ファランタ",
  level: 100,
  baseAttack: 789,
  baseDefense: 168,
  baseHp: 3780,
  baseExStrength: 194,
  breakValue: 770,
  bonuses: { criticalRate: 0.05 },
  chargePerSecond: { active: 0.417, reserve: 0.2084 },
  onBreak: (combat) => {
    if (!combat.resource(resonanceMark)) return;
    combat.setResource(resonanceMark, 0);
    combat.buff({ ...resonanceBreakBonus, target: partyTarget });
  },
  onOverlimitDamage: (combat, actor, element) => {
    if (combat.characterStageFor(actor) < 6) return;
    const slot = [1, 2, 3, 4, 5].find(
      (index) => !combat.hasBuff(`鷹主の決意/${element}/${index}`),
    );
    if (slot === undefined) return;
    combat.buff({
      id: `鷹主の決意/${element}/${slot}`,
      target: partyTarget,
      duration: 20,
      elements: [element],
      bonuses: { elementDamageTaken: 0.04 },
    });
  },
};

const normalAttack: Action = {
  id: "normal",
  name: "疾風の羽槍",
  category: "通常攻撃",
  hits: frameHits("wind", [8, 12], 0.504, 0.3499, 0.0875),
};

const fullFollowUp = followUps.map((action) => action.id);

export const faridah: Character = {
  combos: {
    inputBounds: { charge: { markLimit: ultimateMarkCount } },
    normalStages: 4,
    extraSequence: followUps,
    addChoices({ stage, previous, add }) {
      if (
        ["normal", "entry", "resonance"].includes(previous) ||
        (stage >= 1 && previous === "ultimate")
      )
        add(followUps[0]);
      const index = followUps.findIndex((action) => action.id === previous);
      if (index >= 0) add(followUps[index + 1]);
    },
    optimalCombos: [
      ["resonance", ...fullFollowUp],
      { ids: ["ultimate"], maxStage: 0 },
      { ids: ["ultimate", ...fullFollowUp], minStage: 1 },
      { ids: ["resonance", ...fullFollowUp, "ultimate"], maxStage: 0 },
      { ids: ["resonance", "ultimate", ...fullFollowUp], minStage: 1 },
      {
        ids: ["resonance", ...fullFollowUp, "ultimate", ...fullFollowUp],
        minStage: 1,
      },
      { after: ["entry"], ids: fullFollowUp },
      { after: ["entry"], ids: [...fullFollowUp, "ultimate"], maxStage: 0 },
      {
        after: ["entry"],
        ids: [...fullFollowUp, "resonance", ...fullFollowUp],
      },
      ["normal", ...fullFollowUp],
    ],
  },
  resonance,
  actor,
  ultimate,
  elements: ["wind", "lightning"],
  normalAttack,
  onEntry: entry,
  jointAttack: { element: "wind", multiplier: 18.9, breakMultiplier: 0.5 },
  starBlessings: { baseAttack: 484, baseDefense: 87, baseHp: 1860 },
};
