import type { Combat } from "../combat.ts";
import { frameHits } from "../hits.ts";
import {
  type Action,
  type Actor,
  type Character,
  partyTarget,
} from "../types.ts";

const shield = "カタルのシールド";
const resonanceName = "隠れ身の猛攻";
const exitName = "不屈の信念";

function grantShield(combat: Combat, actor: Actor): void {
  const stage = combat.characterStageFor(actor);
  const duration = stage >= 1 ? Infinity : 24;
  combat.buff({ id: shield, target: partyTarget, duration });
  if (stage >= 1)
    combat.buffOnField({
      id: shield,
      duration,
      bonuses: { breakEfficiency: 0.1, damageBonus: stage >= 2 ? 0.1 : 0 },
    });
  if (combat.tryEffectCooldown({ id: "先陣の誓い", duration: 10 }))
    combat.reduceResonanceCooldowns(1);
  combat.shieldParty();
}

const normalAttack: Action = {
  id: "normal",
  name: "堅盾乱打",
  category: "通常攻撃",
  hits: frameHits("fire", [15, 21], 0.252, 0.5299, 0.1333),
};

const charge: Action = {
  id: "charged",
  name: "チャージ攻撃",
  category: "チャージ攻撃",
  transitionReference: 289 / 60,
  hits: [
    ...frameHits("fire", [205, 225, 245], 0.378, 0.5, 0.125),
    ...frameHits("fire", [264, 271, 277, 283, 289], 0.168, 0.5, 0.125),
  ],
  onEnd: grantShield,
};

const resonance: Action = {
  id: "resonance",
  name: resonanceName,
  category: "星響スキル",
  cooldown: 24,
  grantsMarks: { earth: 1 },
  hits: (combat) => {
    const hits = frameHits(
      "earth",
      [7, 17, 27, 37, 47, 57, 86, 91, 96, 101, 136, 142, 148],
      0.525,
      0.3499,
      0.0865,
    ).map((hit) => ({ ...hit, scalesWithDefense: true }));
    if (!combat.hasBuff(shield)) return hits;
    const last = hits.at(-1);
    if (!last) return hits;
    return [
      ...hits.slice(0, -1),
      {
        ...last,
        consumes: (marks) =>
          (marks.fire ?? 0) > (marks.earth ?? 0) ? { fire: 1 } : { earth: 1 },
        onConsumeMarks: (combat, actor) =>
          combat.buff({
            id: resonanceName,
            target: partyTarget,
            duration: 24,
            bonuses: {
              damageTaken: combat.characterStageFor(actor) >= 6 ? 0.2 : 0.1,
            },
          }),
      },
    ];
  },
};

const ultimate: Action = {
  id: "ultimate",
  name: "角曲がりの意志",
  category: "星極スキル",
  chargeCost: 100,
  transitionReference: 248 / 60,
  grantsMarks: { earth: 1 },
  hits: [
    ...frameHits("earth", [194], 3.15, 0, 0.3),
    ...frameHits("earth", [204, 210], 2.1, 0, 0.3),
    ...frameHits("earth", [230, 236, 242, 248], 1.05, 0, 0.3),
  ].map((hit) => ({ ...hit, scalesWithDefense: true })),
  onEnd: grantShield,
};

const onExit: Action = {
  id: "exit",
  name: exitName,
  category: "星閃スキル",
  cooldown: 24,
  hits: frameHits("earth", [46, 51, 56], 1.05, 0.67, 0.1666).map((hit) => ({
    ...hit,
    scalesWithDefense: true,
  })),
  onEnd: (combat, actor) => {
    if (!combat.hasBuff(shield)) return;
    const stage = combat.characterStageFor(actor);
    const attack =
      stage >= 6
        ? (actor.baseDefense ?? 0) * 0.4
        : combat.defensePower(actor) * 0.2;
    combat.buffOnField({
      id: exitName,
      duration: 24,
      bonuses: { flatAttack: attack },
    });
  },
};

const actor: Actor = {
  id: "katalua",
  name: "カタル",
  level: 100,
  baseAttack: 618,
  baseDefense: 171,
  baseHp: 3614,
  baseExStrength: 228,
  breakValue: 375,
  chargePerSecond: { active: 0.417, reserve: 0.2084 },
  bonuses: { criticalRate: 0.05 },
};

export const katalua: Character = {
  actor,
  elements: ["earth", "fire"],
  starBlessings: { baseAttack: 420, baseDefense: 91, baseHp: 2100 },
  jointAttack: { element: "earth", multiplier: 0.84, breakMultiplier: 0.4166 },
  normalAttack,
  onExit,
  wantsFieldTime: (combat, { character }) =>
    combat.ready(character.actor, resonance) && !combat.hasBuff(resonanceName),
  rotation: (combat, { character }) => {
    const { actor } = character;
    if (!combat.ready(actor, resonance)) return [];
    if (combat.ready(actor, ultimate)) return [ultimate, resonance];
    if (!combat.hasBuff(shield)) return [charge, resonance];
    return [resonance];
  },
};
