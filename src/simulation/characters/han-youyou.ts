import { evaluateActionHits } from "../action-evaluation.ts";
import { type Combat, second } from "../combat.ts";
import { actionInputAt } from "../execution.ts";
import { frameHits, lastHitTime } from "../hits.ts";
import { explore } from "../search.ts";
import {
  type Action,
  type Actor,
  type Character,
  type Member,
  type PlannedAction,
  partyTarget,
} from "../types.ts";

const fireworks = "焔火";
const resonanceCooldown = 24;
const ultimateCharge = 100;
const scorchingFlames = "灼炎";
const starRain = "沐星雨";
const fireworkDamageTaken = "秘宝の道標";
const treasureDebut = "宝物発見！";
const fireworkBuff = { id: fireworks, duration: 10 };
const scorchingBuff = {
  id: scorchingFlames,
  duration: 24,
  maxStacks: 2,
  bonuses: { exStrengthRate: 0.08 },
};
const detonationFieldBuff = {
  id: "遊んじゃおうよ！",
  duration: 24,
  elements: ["fire"],
  bonuses: { elementDamageBonus: 0.1 },
} as const;
const detonationDebuff = {
  id: fireworkDamageTaken,
  duration: 24,
  elements: ["fire"],
  bonuses: { elementDamageTaken: 0.12 },
} as const;
const treasureBuff = {
  id: treasureDebut,
  duration: 24,
  elements: ["fire"],
  bonuses: { elementDamageBonus: 0.16 },
} as const;

function grantScorchingFlames(combat: Combat, count = 1): void {
  combat.buff({ ...scorchingBuff, target: partyTarget }, count);
}

function detonateFireworks(combat: Combat, actor: Actor): void {
  grantScorchingFlames(combat);
  combat.buffOnField(detonationFieldBuff);
  if (combat.characterStageFor(actor) >= 1)
    combat.buff({ ...detonationDebuff, target: partyTarget });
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
    selfBuff: fireworkBuff,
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
  maxCharges: 2,
  hits: resonanceHits.map((hit) => ({
    ...hit,
    multiplier: hit.multiplier * 1.08,
  })),
  onStart: (combat, actor) => {
    if (combat.characterStageFor(actor) >= 4) grantScorchingFlames(combat);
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
  ): PlannedAction => {
    const hits = frameHits("fire", frames, 0.315, charge, breakMultiplier);
    const explosions = frameHits(
      "fire",
      explosion,
      0.315,
      explosionCharge,
      explosionBreakMultiplier,
    );
    const charged: Action = {
      id: `charged-${index + 1}`,
      name: `チャージ攻撃 ${index + 1}段目`,
      category: "チャージ攻撃",
      grantsMarks: index === 1 ? { fire: 1 } : undefined,
      hits,
    };
    const detonation: Action = {
      ...charged,
      hits: [
        ...hits,
        { ...explosions[0], onHit: detonateFireworks },
        ...explosions.slice(1),
      ],
    };
    return function* (combat) {
      const through = Math.min(
        actionInputAt(combat, charged) + Math.round(hits[0].at * second),
        combat.actionDeadline,
      );
      const target = hanYouyou.actor.id;
      const ignites = combat.hasPendingEventsAt(through)
        ? yield* explore(combat, (branch) => {
            branch.advanceUntil(through);
            return branch.hasBuff(fireworks, target);
          })
        : combat.hasBuff(fireworks, target, through);
      return ignites ? detonation : charged;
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
  battleClockPause: 1.73,
  chargeCost: ultimateCharge,
  hits: (combat, actor) => {
    const stage = combat.characterStageFor(actor);
    if (stage < 4) return ultimateHits;
    return ultimateHits.map((hit) => ({
      ...hit,
      multiplier: hit.multiplier * 1.1,
      onHit: (combat, actor) => {
        if (
          stage < 6 ||
          !combat.hasBuff(fireworks, actor.id) ||
          !combat.oncePerCast(treasureBuff.id)
        )
          return;
        combat.buff({ ...treasureBuff, target: partyTarget });
      },
    }));
  },
  onEnd: (combat) => grantScorchingFlames(combat, 2),
  partyBuffOnEnd: {
    id: starRain,
    duration: 15,
    bonuses: { exStrengthRate: 0.24 },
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

function* canHitFireworks(combat: Combat, member: Member) {
  const { actor } = member.character;
  return yield* evaluateActionHits(combat, member, [ultimate], (state) =>
    state.hasBuff(fireworks, actor.id),
  );
}

function* chargeUltimate(combat: Combat, member: Member) {
  const { actor } = member.character;
  if (combat.characterStageFor(actor) < 4 || combat.ready(actor, ultimate))
    return [];
  const ready = yield* evaluateActionHits(
    combat,
    member,
    normalAttacks,
    (state) => state.ready(actor, ultimate) || undefined,
  );
  return ready ? normalAttacks : [];
}

export const hanYouyou: Character = {
  resonance: (combat) =>
    combat.characterStageFor(
      combat.active?.character.actor ?? combat.main.character.actor,
    ) >= 2
      ? tunedResonance
      : resonance,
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
  *supportRotations(combat, member) {
    const { actor } = member.character;
    if (combat.characterStageFor(actor) < 6 || !combat.ready(actor, ultimate))
      return [];
    if (
      !combat.ready(actor, tunedResonance) ||
      !combat.hasBuff(scorchingFlames) ||
      !combat.hasBuff(fireworkDamageTaken) ||
      (yield* canHitFireworks(combat, member))
    )
      return [{ rotation: [ultimate] }];
    return [
      {
        effect: treasureDebut,
        rotation: [
          tunedResonance,
          ...chargedAttacks,
          function* (combat: Combat) {
            return (yield* canHitFireworks(combat, member)) ? ultimate : [];
          },
        ],
      },
      { rotation: [ultimate] },
    ];
  },
  *rotation(combat, member, missingMarks) {
    const { actor } = member.character;
    const stage = combat.characterStageFor(actor);
    function* useUltimate(combat: Combat) {
      return combat.ready(actor, ultimate) &&
        (stage < 6 ||
          (yield* canHitFireworks(combat, member)) ||
          missingMarks?.fire)
        ? ultimate
        : undefined;
    }

    const selectedResonance = stage >= 2 ? tunedResonance : resonance;
    const canUseResonance = combat.ready(actor, selectedResonance);
    const resonanceNeeded =
      stage < 2 ||
      !combat.hasBuff(scorchingFlames) ||
      !combat.hasBuff(fireworkDamageTaken) ||
      missingMarks?.fire;
    if (canUseResonance && resonanceNeeded) {
      return [
        selectedResonance,
        ...chargedAttacks,
        (combat) => chargeUltimate(combat, member),
        function* (combat: Combat) {
          return (yield* useUltimate(combat)) ?? [];
        },
      ];
    }
    const availableUltimate = yield* useUltimate(combat);
    return availableUltimate ? [availableUltimate] : [];
  },
};
