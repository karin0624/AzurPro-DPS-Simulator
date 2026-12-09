import type { Combat } from "../combat.ts";
import { frameHits } from "../hits.ts";
import { intervalTimes } from "../timing.ts";
import {
  type Action,
  type Actor,
  type Character,
  partyTarget,
  type SupportEffect,
} from "../types.ts";

const woodenCoffin = "木棺";
const courage = "勇気を出す";
const shockWave = "衝撃波";
const coffinDuration = 18;
const coffinInterval = 3;
const coffinHits = [
  { multiplier: 0.378, charge: 0.51, breakMultiplier: 3 * 0.1287 },
  { multiplier: 0.756, charge: 1.02, breakMultiplier: 6 * 0.0429 },
  { multiplier: 1.701, breakMultiplier: 12 * 0.0361 },
] as const;
const coffin = { id: woodenCoffin, duration: coffinDuration };
const peacefulSoul = {
  id: "魂魄安寧",
  duration: 24,
  bonuses: { elementDamageBonus: 0.1 },
};
const soulShadow = {
  id: "魂魄安寧/魂の影",
  duration: 24,
  maxStacks: 3,
  bonuses: { defenseReduction: 0.04 },
};
const immunity = {
  id: "免疫",
  duration: 24,
  bonuses: { exCriticalRate: 0.15 },
};
const courageBuff = (actor: Actor) => ({
  id: courage,
  duration: 24,
  maxStacks: 3,
  bonuses: {
    elementDamageBonus:
      Math.min(10, 5 + Math.floor((actor.baseExStrength ?? 0) / 240)) / 100,
  },
});
const courageEffects = (actor: Actor, stage: number): SupportEffect[] => [
  { buff: courageBuff(actor), at: "end" },
  ...(stage >= 6 ? [{ buff: peacefulSoul, at: "end" } as const] : []),
];

function upgradeEffects(combat: Combat, actor: Actor): SupportEffect[] {
  if (combat.resource(woodenCoffin) >= 3) return [];
  return courageEffects(actor, combat.characterStageFor(actor)).map(
    (effect) => ({
      ...effect,
      requiresBuff: { id: woodenCoffin, target: "self" },
    }),
  );
}

function applyCourage(combat: Combat, actor: Actor): void {
  combat.buff({ ...courageBuff(actor), target: partyTarget });
  if (combat.characterStageFor(actor) >= 6)
    combat.buff({ ...peacefulSoul, target: partyTarget });
}

function hitWithSoulShadow(combat: Combat, actor: Actor, count = 1): void {
  if (combat.characterStageFor(actor) >= 6)
    combat.buff({ ...soulShadow, target: partyTarget }, count);
}

function releaseShockWave(combat: Combat, actor: Actor): void {
  if (combat.characterStageFor(actor) >= 1)
    for (const member of combat.members)
      combat.gainFixedCharge(member.character.actor, 2);
  const shockWaves = combat.resource(shockWave) + 1;
  combat.setResource(shockWave, shockWaves);
  if (shockWaves % 2 === 0) combat.gainMarks("ice", 1);
}

function strikeWithWoodenCoffin(combat: Combat, actor: Actor): void {
  const stage = combat.resource(woodenCoffin);
  const hit = coffinHits[stage - 1];
  const factor = combat.characterStageFor(actor) >= 1 ? 1.1 : 1;
  combat.hit({ ...hit, element: "dark", multiplier: hit.multiplier * factor });
  if (stage === 3) {
    hitWithSoulShadow(combat, actor, 3);
    combat.hit({
      element: "ice",
      multiplier: 0.42 * factor,
      charge: 0.28,
      breakMultiplier: 2 * 0.0361,
    });
    releaseShockWave(combat, actor);
  }
}

function summonWoodenCoffin(combat: Combat, actor: Actor): void {
  const stage = combat.characterStageFor(actor);
  combat.setResource(woodenCoffin, stage >= 4 ? 2 : 1);
  combat.setResource(shockWave, 0);
  combat.buff({ ...coffin, target: actor.id });
  applyCourage(combat, actor);
  if (stage >= 2) {
    combat.hit({
      element: "ice",
      multiplier: 1.5,
      charge: 3 * 0.14,
      breakMultiplier: 3 * 0.0361,
    });
    releaseShockWave(combat, actor);
    combat.buff({ ...immunity, target: partyTarget });
  }
  combat.schedule(
    intervalTimes(
      coffinInterval,
      coffinInterval,
      coffinDuration / coffinInterval,
    ),
    (combat) => strikeWithWoodenCoffin(combat, actor),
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
  frameHits("ice", [12], 0.315, 0.5699, 0.1416),
  [
    ...frameHits("ice", [13], 0.315, 0.4199, 0.1055),
    ...frameHits("ice", [30, 35], 0.21, 0.4199, 0.1055),
  ],
  frameHits("ice", [20, 25, 30, 35, 40, 45, 50, 55, 60], 0.126, 0.15, 0.037),
  [
    ...frameHits("ice", [30], 0.945, 0.5299, 0.1333),
    ...frameHits("ice", [35, 40, 45], 0.42, 0.5299, 0.1333),
  ],
].map(
  (hits, index): Action => ({
    id: `normal-${index + 1}`,
    name: `湮魂 ${index + 1}段目`,
    category: "通常攻撃",
    hits,
    supportEffects: index === 3 ? upgradeEffects : undefined,
    onEnd:
      index === 3
        ? (combat, actor) => upgradeWoodenCoffin(combat, actor, 1)
        : undefined,
  }),
);

const resonanceHits = [
  ...frameHits("ice", [30], 1.26, 0.5, 0.125),
  ...frameHits("ice", [35, 40, 45], 0.525, 0.5, 0.125),
];
const tunedResonanceHits = resonanceHits.map((hit) => ({
  ...hit,
  multiplier: hit.multiplier * 1.1,
}));
const resonance: Action = {
  id: "resonance",
  name: "幽寒柩",
  category: "星響スキル",
  cooldown: 24,
  hits: (combat, actor) =>
    combat.characterStageFor(actor) >= 1 ? tunedResonanceHits : resonanceHits,
  grantsMarks: (combat, actor) => ({
    ice: combat.characterStageFor(actor) >= 4 ? 2 : 1,
  }),
  supportEffects: (combat, actor) => {
    if (combat.hasBuff(woodenCoffin, actor.id))
      return upgradeEffects(combat, actor);
    const stage = combat.characterStageFor(actor);
    return [
      { buff: coffin, target: "self", at: "end" },
      ...courageEffects(actor, stage),
      ...(stage >= 2 ? [{ buff: immunity, at: "end" } as const] : []),
    ];
  },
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
  battleClockPause: 2.2,
  chargeCost: 100,
  hits: [
    ...frameHits(
      "dark",
      [196, 200, 205, 210, 215, 220, 225, 230, 235],
      0.126,
      0,
      0.1654,
    ),
    ...frameHits("dark", [241], 1.05, 0, 0.1654),
    ...frameHits("dark", [246, 251, 256], 0.42, 0, 0.1654),
  ],
  grantsMarksOnEnd: { dark: 2 },
  supportEffects: upgradeEffects,
  onEnd: (combat, actor) => upgradeWoodenCoffin(combat, actor, 2),
  partyBuffOnEnd: {
    id: "深窟の幽蘭",
    duration: 24,
    bonuses: { damageBonus: 0.32 },
  },
};

const actor: Actor = {
  id: "lan-xiangzi",
  name: "蘭香子",
  level: 100,
  chargePerSecond: { active: 0.417, reserve: 0.2084 },
  baseAttack: 820,
  baseHp: 3752,
  baseExStrength: 288,
  breakValue: 375,
  bonuses: { criticalRate: 0.05 },
};

const exit: Action = {
  id: "exit",
  name: "護影の札",
  category: "星閃スキル",
  cooldown: 24,
  hits: frameHits("ice", [20], 1.701, 3.97, 0.9916).map((hit) => ({
    ...hit,
    supportEffects: (combat, actor) =>
      combat.characterStageFor(actor) >= 6 ? [{ buff: soulShadow }] : [],
    onHit: hitWithSoulShadow,
  })),
  grantsMarks: { ice: 1 },
  supportEffects: upgradeEffects,
  onEnd: (combat, actor) => upgradeWoodenCoffin(combat, actor, 1),
};

export const lanXiangzi: Character = {
  resonance,
  jointAttack: { element: "ice", multiplier: 0.84, breakMultiplier: 0.4166 },
  actor,
  ultimate,
  starBlessings: {
    baseAttack: 224,
    baseHp: 1820,
    baseExStrength: 416,
  },
  elements: ["ice", "dark"],
  normalAttack: normalAttacks[0],
  onExit: exit,
  wantsFieldTime: (combat, { character: { actor } }) =>
    !combat.hasBuff(woodenCoffin, actor.id),
  rotation: (combat, { character: { actor } }) => {
    if (!combat.ready(actor, resonance)) return [];
    const secondForm = combat.characterStageFor(actor) >= 4;
    return [
      resonance,
      (combat) => {
        if (combat.ready(actor, ultimate)) return ultimate;
        return secondForm && combat.ready(actor, exit) ? [] : normalAttacks;
      },
    ];
  },
};
