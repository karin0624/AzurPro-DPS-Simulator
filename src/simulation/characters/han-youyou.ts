import { type Combat, second } from "../combat.ts";
import { frameHits } from "../hits.ts";
import { type Action, type Character, partyTarget } from "../types.ts";

const fireworks = "焔火";
export const scorchingFlames = "灼炎";
export const starRain = "沐星雨";

function grantScorchingFlames(combat: Combat, count = 1): void {
  combat.buff(
    {
      id: scorchingFlames,
      target: partyTarget,
      duration: 24,
      maxStacks: 2,
      bonuses: { exStrengthRate: 0.08 },
    },
    count,
  );
}

function detonateFireworks(combat: Combat): void {
  grantScorchingFlames(combat);
  combat.buffOnField({
    id: "遊んじゃおうよ！",
    duration: 24,
    elements: ["fire"],
    bonuses: { elementDamageBonus: 0.1 },
  });
}

const resonanceHits = frameHits(
  "fire",
  [61, 68, 73, 94, 99, 104, 109],
  0.315,
  0.4799,
);
const resonance: Action = {
  id: "resonance",
  name: "花照る夜",
  category: "星響スキル",
  cooldown: 24,
  hits: [
    {
      ...resonanceHits[0],
      grantsMarks: { fire: 1 },
      onHit: (combat, actor) =>
        combat.buff({ id: fireworks, target: actor.id, duration: 10 }),
    },
    ...resonanceHits.slice(1),
  ],
};

const chargedAttacks = [
  {
    frames: [30, 35, 40, 45],
    explosion: [30, 34, 38, 42, 46],
    charge: 0.5099,
    explosionCharge: 0.4099,
  },
  {
    frames: [22, 27, 32, 37, 42, 47],
    explosion: [22, 26, 30, 34, 38],
    charge: 0.3899,
    explosionCharge: 0.4699,
  },
].map(({ frames, explosion, charge, explosionCharge }, index): Action => {
  const hits = frameHits("fire", frames, 0.315, charge);
  const explosions = frameHits("fire", explosion, 0.315, explosionCharge);
  return {
    id: `charged-${index + 1}`,
    name: `チャージ攻撃 ${index + 1}段目`,
    category: "チャージ攻撃",
    grantsMarks: index === 1 ? { fire: 1 } : undefined,
    hits: (combat, actor) =>
      combat.hasBuff(
        fireworks,
        actor.id,
        combat.time + Math.round(hits[0].at * second),
      )
        ? [
            ...hits,
            { ...explosions[0], onHit: detonateFireworks },
            ...explosions.slice(1),
          ]
        : hits,
  };
});

const ultimate: Action = {
  id: "ultimate",
  name: starRain,
  category: "星極スキル",
  chargeCost: 100,
  hits: [
    ...frameHits("fire", [176, 184, 193, 201, 207, 213], 0.84).map(
      (hit, index) => (index < 3 ? { ...hit, grantsMarks: { fire: 1 } } : hit),
    ),
    ...frameHits("fire", [223], 3.15),
  ],
  onEnd: (combat) => {
    grantScorchingFlames(combat, 2);
    combat.buff({
      id: starRain,
      target: partyTarget,
      duration: 15,
      bonuses: { exStrengthRate: 0.24 },
    });
  },
};

export const hanYouyou: Character = {
  actor: {
    id: "han-youyou",
    name: "寒悠悠",
    level: 100,
    baseAttack: 635,
    baseHp: 2904,
    baseExStrength: 266,
    bonuses: { criticalRate: 0.05 },
    chargePerSecond: { active: 0.417, reserve: 0.2084 },
  },
  starBlessings: { baseAttack: 224, baseHp: 1820, baseExStrength: 416 },
  elements: ["fire", "wood"],
  normalAttack: {
    id: "normal",
    name: "鳶回影",
    category: "通常攻撃",
    hits: frameHits("fire", [12], 0.378, 0.6),
  },
  onExit: {
    id: "exit",
    name: "風縛の煙",
    category: "星閃スキル",
    cooldown: 24,
    hits: [
      {
        ...frameHits("wood", [29], 0.525, 0.93)[0],
        grantsMarks: { fire: 1 },
      },
      ...frameHits("wood", [33, 37, 41], 0.525, 0.93),
      ...frameHits("wood", [57], 0.63, 0.93),
    ],
  },
  rotation: (combat, { character: { actor } }) => {
    if (combat.ready(actor, resonance)) {
      return [
        resonance,
        ...chargedAttacks,
        (combat) => (combat.ready(actor, ultimate) ? ultimate : []),
      ];
    }
    return combat.ready(actor, ultimate) ? [ultimate] : [];
  },
};
