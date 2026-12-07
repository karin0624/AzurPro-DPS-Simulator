import { type Combat, second } from "../combat.ts";
import { firstHitTime, frameHits, lastHitTime } from "../hits.ts";
import {
  type Action,
  type Actor,
  type Character,
  partyTarget,
} from "../types.ts";

const fireworks = "焔火";
const resonanceCharges = "寒悠悠/花照る夜";
const resonanceCooldown = 24;
const resonanceChargeLimit = 2;
const ultimateCharge = 100;
const scorchingFlames = "灼炎";
const starRain = "沐星雨";
const fireworkDamageTaken = "秘宝の道標";
const treasureDebut = "宝物発見！";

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

function detonateFireworks(combat: Combat, actor: Actor): void {
  grantScorchingFlames(combat);
  combat.buffOnField({
    id: "遊んじゃおうよ！",
    duration: 24,
    elements: ["fire"],
    bonuses: { elementDamageBonus: 0.1 },
  });
  if (combat.characterStageFor(actor) >= 1) {
    combat.buff({
      id: fireworkDamageTaken,
      target: partyTarget,
      duration: 24,
      elements: ["fire"],
      bonuses: { damageTaken: 0.12 },
    });
  }
}

const [firstFirework, ...remainingFireworks] = frameHits(
  "fire",
  [61, 68, 73, 94, 99, 104, 109],
  0.315,
  0.4799,
  0.119,
);
const resonanceHits = [
  {
    ...firstFirework,
    grantsMarks: { fire: 1 },
    onHit: (combat: Combat, actor: Actor) =>
      combat.buff({ id: fireworks, target: actor.id, duration: 10 }),
  },
  ...remainingFireworks,
];
const resonance: Action = {
  id: "resonance",
  name: "花照る夜",
  category: "星響スキル",
  cooldown: resonanceCooldown,
  hits: resonanceHits,
};

const tunedResonance: Action = {
  ...resonance,
  cooldown: undefined,
  hits: resonanceHits.map((hit) => ({
    ...hit,
    multiplier: hit.multiplier * 1.08,
  })),
  onStart: (combat, actor) => {
    if (combat.characterStageFor(actor) >= 4) grantScorchingFlames(combat);
    const spent = combat.resource(resonanceCharges);
    combat.setResource(resonanceCharges, spent + 1);
    if (spent > 0) return;
    const reduction =
      (actor.bonuses?.cooldownReduction ?? 0) +
      (actor.bonuses?.resonanceCooldownReduction ?? 0);
    const recharge = resonanceCooldown * Math.max(0, 1 - reduction);
    const restoreCharge = (): void => {
      const spent = combat.resource(resonanceCharges);
      combat.setResource(resonanceCharges, spent - 1);
      if (spent > 1) combat.schedule(recharge, restoreCharge);
    };
    combat.schedule(recharge, restoreCharge);
  },
};

const chargedAttacks = [
  {
    frames: [30, 35, 40, 45],
    explosion: [30, 34, 38, 42, 46],
    charge: 0.5099,
    explosionCharge: 0.4099,
    breakMultiplier: 0.127,
    explosionBreakMultiplier: 0.1016,
  },
  {
    frames: [22, 27, 32, 37, 42, 47],
    explosion: [22, 26, 30, 34, 38],
    charge: 0.3899,
    explosionCharge: 0.4699,
    breakMultiplier: 0.0986,
    explosionBreakMultiplier: 0.1183,
  },
].map(
  (
    {
      frames,
      explosion,
      charge,
      explosionCharge,
      breakMultiplier,
      explosionBreakMultiplier,
    },
    index,
  ): Action => {
    const hits = frameHits("fire", frames, 0.315, charge, breakMultiplier);
    const explosions = frameHits(
      "fire",
      explosion,
      0.315,
      explosionCharge,
      explosionBreakMultiplier,
    );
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
  },
);

const ultimateHits = [
  ...frameHits("fire", [176, 184, 193, 201, 207, 213], 0.84, 0, 0.2869).map(
    (hit, index) => (index < 3 ? { ...hit, grantsMarks: { fire: 1 } } : hit),
  ),
  ...frameHits("fire", [223], 3.15, 0, 0.2869),
];
const ultimate: Action = {
  id: "ultimate",
  name: starRain,
  category: "星極スキル",
  chargeCost: ultimateCharge,
  hits: (combat, actor) => {
    const stage = combat.characterStageFor(actor);
    if (stage < 4) return ultimateHits;
    let granted = false;
    return ultimateHits.map((hit) => ({
      ...hit,
      multiplier: hit.multiplier * 1.1,
      onHit: (combat, actor) => {
        if (stage < 6 || granted || !combat.hasBuff(fireworks, actor.id))
          return;
        granted = true;
        combat.buff({
          id: treasureDebut,
          target: partyTarget,
          duration: 24,
          elements: ["fire"],
          bonuses: { elementDamageBonus: 0.16 },
        });
      },
    }));
  },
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

const fifthAttackCharge = 5;
const fifthAttackHits = frameHits(
  "fire",
  [24, 29, 34, 39],
  1.05,
  0.7099,
  0.177,
).map((hit) => ({
  ...hit,
  onHit: (combat: Combat, actor: Actor) => {
    if (combat.characterStageFor(actor) >= 4 && combat.hasBuff(scorchingFlames))
      combat.gainFixedCharge(actor, fifthAttackCharge);
  },
}));
const normalAttacks = [
  frameHits("fire", [12], 0.378, 0.6, 0.15),
  frameHits("fire", [12, 18], 0.42, 0.6299, 0.1583),
  frameHits("fire", [12, 17, 22], 0.294, 0.36, 0.0888),
  frameHits("fire", [19, 24, 29, 34], 0.42, 0.43, 0.1062),
  fifthAttackHits,
].map(
  (hits, index, attacks): Action => ({
    id: `normal-${index + 1}`,
    name: `鳶回影 ${index + 1}段目`,
    category: "通常攻撃",
    transitionReference:
      index === attacks.length - 1 ? lastHitTime(hits) : undefined,
    hits,
  }),
);

const ultimateFirstHit = Math.round(firstHitTime(ultimateHits) * second);
const ultimateAfterNormalAttacks = {
  ...ultimate,
  chargeCost: ultimateCharge - fifthAttackCharge * fifthAttackHits.length,
};

export const hanYouyou: Character = {
  jointAttack: { element: "fire", multiplier: 0.84, breakMultiplier: 0.3333 },
  actor: {
    id: "han-youyou",
    name: "寒悠悠",
    level: 100,
    baseAttack: 635,
    baseHp: 2904,
    baseExStrength: 266,
    breakValue: 375,
    bonuses: { criticalRate: 0.05 },
    chargePerSecond: { active: 0.417, reserve: 0.2084 },
  },
  starBlessings: { baseAttack: 224, baseHp: 1820, baseExStrength: 416 },
  elements: ["fire", "wood"],
  normalAttack: normalAttacks[0],
  onExit: {
    id: "exit",
    name: "風縛の煙",
    category: "星閃スキル",
    cooldown: 24,
    hits: [
      {
        ...frameHits("wood", [29], 0.525, 0.93, 0.2333)[0],
        grantsMarks: { fire: 1 },
      },
      ...frameHits("wood", [33, 37, 41], 0.525, 0.93, 0.2333),
      ...frameHits("wood", [57], 0.63, 0.93, 0.2333),
    ],
  },
  wantsFieldTime: (combat, member) => {
    const stage = combat.characterStageFor(member.character.actor);
    return (
      !combat.hasBuff(scorchingFlames) ||
      !combat.hasBuff(starRain) ||
      (stage >= 1 && !combat.hasBuff(fireworkDamageTaken)) ||
      (stage >= 6 && !combat.hasBuff(treasureDebut))
    );
  },
  rotation: (combat, { character: { actor } }, missingMarks) => {
    const stage = combat.characterStageFor(actor);
    const canHitFireworks = (combat: Combat) =>
      combat.hasBuff(fireworks, actor.id, combat.time + ultimateFirstHit);
    const useUltimate = (combat: Combat) =>
      combat.ready(actor, ultimate) &&
      (stage < 6 || canHitFireworks(combat) || missingMarks?.fire)
        ? ultimate
        : undefined;

    const canUseResonance =
      stage < 2
        ? combat.ready(actor, resonance)
        : combat.resource(resonanceCharges) < resonanceChargeLimit;
    const resonanceNeeded =
      stage < 2 ||
      !combat.hasBuff(scorchingFlames) ||
      !combat.hasBuff(fireworkDamageTaken) ||
      missingMarks?.fire ||
      (stage >= 6 && combat.ready(actor, ultimate) && !canHitFireworks(combat));
    if (canUseResonance && resonanceNeeded) {
      return [
        stage >= 2 ? tunedResonance : resonance,
        ...chargedAttacks,
        (combat) =>
          stage >= 4 &&
          !combat.ready(actor, ultimate) &&
          combat.ready(actor, ultimateAfterNormalAttacks)
            ? normalAttacks
            : [],
        (combat) => useUltimate(combat) ?? [],
      ];
    }
    const availableUltimate = useUltimate(combat);
    return availableUltimate ? [availableUltimate] : [];
  },
};
