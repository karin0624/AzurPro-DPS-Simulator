import type { Combat } from "../combat.ts";
import { hajinNoYushi } from "../equipment.ts";
import { frameHits } from "../hits.ts";
import { intervalTimes } from "../timing.ts";
import {
  type Action,
  type Actor,
  type Character,
  partyTarget,
} from "../types.ts";

export const woodenCoffin = "木棺";
export const dream = "千朔の夢";
const courage = "勇気を出す";
const shockWave = "衝撃波";
const coffinDuration = 18;
const coffinInterval = 3;
const coffinHits = [
  { multiplier: 0.378, charge: 0.51 },
  { multiplier: 0.756, charge: 1.02 },
  { multiplier: 1.701 },
] as const;

function applyDream(combat: Combat): void {
  if (!combat.tryEffectCooldown({ id: dream, duration: 2.8 })) return;
  combat.buff({
    id: dream,
    target: partyTarget,
    duration: 20,
    maxStacks: 5,
    bonuses: { attackRate: 0.044 },
  });
}

function applyCourage(combat: Combat, actor: Actor): void {
  const baseExStrength = actor.bonuses?.exStrength ?? 0;
  combat.buff({
    id: courage,
    target: partyTarget,
    duration: 24,
    maxStacks: 3,
    bonuses: {
      elementDamageBonus:
        Math.min(10, 5 + Math.floor(baseExStrength / 240)) / 100,
    },
  });
}

function strikeWithWoodenCoffin(combat: Combat): void {
  const stage = combat.resource(woodenCoffin);
  combat.hit({ ...coffinHits[stage - 1], element: "dark", onHit: applyDream });
  if (stage === 3) {
    combat.hit({ element: "ice", multiplier: 0.42, charge: 0.28 });
    const shockWaves = combat.resource(shockWave) + 1;
    combat.setResource(shockWave, shockWaves);
    if (shockWaves % 2 === 0) combat.gainMarks("ice", 1);
  }
}

function summonWoodenCoffin(combat: Combat, actor: Actor): void {
  combat.setResource(woodenCoffin, 1);
  combat.setResource(shockWave, 0);
  combat.buff({ id: woodenCoffin, target: actor.id, duration: coffinDuration });
  applyCourage(combat, actor);
  combat.schedule(
    intervalTimes(
      coffinInterval,
      coffinInterval,
      coffinDuration / coffinInterval,
    ),
    strikeWithWoodenCoffin,
  );
}

function upgradeWoodenCoffin(
  combat: Combat,
  actor: Actor,
  levels: number,
): void {
  if (!combat.hasBuff(woodenCoffin, actor.id)) return;
  const stage = combat.resource(woodenCoffin);
  const upgraded = Math.min(3, stage + levels);
  if (upgraded === stage) return;
  combat.setResource(woodenCoffin, upgraded);
  applyCourage(combat, actor);
}

const normalAttacks = [
  frameHits("ice", [12], 0.315, 0.5699),
  [
    ...frameHits("ice", [13], 0.315, 0.4199),
    ...frameHits("ice", [30, 35], 0.21, 0.4199),
  ],
  frameHits("ice", [20, 25, 30, 35, 40, 45, 50, 55, 60], 0.126, 0.15),
  [
    ...frameHits("ice", [30], 0.945, 0.5299),
    ...frameHits("ice", [35, 40, 45], 0.42, 0.5299),
  ],
].map(
  (hits, index): Action => ({
    id: `normal-${index + 1}`,
    name: `湮魂 ${index + 1}段目`,
    category: "通常攻撃",
    hits,
    onEnd:
      index === 3
        ? (combat, actor) => upgradeWoodenCoffin(combat, actor, 1)
        : undefined,
  }),
);

const resonance: Action = {
  id: "resonance",
  name: "幽寒柩",
  category: "星響スキル",
  cooldown: 24,
  hits: [
    ...frameHits("ice", [30], 1.26, 0.5),
    ...frameHits("ice", [35, 40, 45], 0.525, 0.5),
  ],
  onStart: (combat) => combat.gainMarks("ice", 1),
  onEnd: (combat, actor) => {
    if (combat.hasBuff(woodenCoffin, actor.id))
      upgradeWoodenCoffin(combat, actor, 1);
    else summonWoodenCoffin(combat, actor);
  },
};

const ultimate: Action = {
  id: "ultimate",
  name: "深窟の幽蘭",
  category: "星極スキル",
  chargeCost: 100,
  hits: [
    ...frameHits("dark", [196, 200, 205, 210, 215, 220, 225, 230, 235], 0.126),
    ...frameHits("dark", [241], 1.05),
    ...frameHits("dark", [246, 251, 256], 0.42),
  ].map((hit) => ({ ...hit, onHit: applyDream })),
  onStart: (combat) => combat.buff(hajinNoYushi),
  onEnd: (combat, actor) => {
    upgradeWoodenCoffin(combat, actor, 2);
    combat.gainMarks("dark", 2);
    combat.buff({
      id: ultimate.name,
      target: partyTarget,
      duration: 24,
      bonuses: { damageBonus: 0.32 },
    });
  },
};

const actor: Actor = {
  id: "lan-xiangzi",
  name: "蘭香子",
  level: 100,
  chargePerSecond: { active: 0.417, reserve: 0.2084 },
  baseAttack: 820 + 120 + 635,
  flatAttack: 50 + 40 + 100,
  elementBonuses: { ice: 0.36 * 3 },
  bonuses: {
    attackRate: 0.3 + 0.058 + 0.045 * 2,
    criticalRate: 0.05,
    exStrength: 270 + 320 + 70 + 120,
    exCriticalRate: 0.03,
    chargeRecovery: 0.3 + 0.05,
  },
};

export const lanXiangzi: Character = {
  actor,
  elements: ["ice", "dark"],
  normalAttack: normalAttacks[0],
  onExit: {
    id: "exit",
    name: "護影の札",
    category: "星閃スキル",
    cooldown: 24,
    hits: frameHits("ice", [20], 1.701, 3.97),
    onStart: (combat) => combat.gainMarks("ice", 1),
    onEnd: (combat, actor) => upgradeWoodenCoffin(combat, actor, 1),
  },
  rotation: (combat, member) =>
    combat.ready(member.character.actor, resonance)
      ? [
          resonance,
          (combat) =>
            combat.ready(member.character.actor, ultimate)
              ? ultimate
              : normalAttacks,
        ]
      : [],
};
