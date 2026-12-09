import type { Combat } from "../combat.ts";
import { frameHits, withFirstHit } from "../hits.ts";
import { holdsAnyMarks } from "../marks.ts";
import { framesPerSecond, second } from "../timing.ts";
import {
  type Action,
  type ActionProjection,
  type Actor,
  type Character,
  type Hit,
  type PlannedAction,
  partyTarget,
} from "../types.ts";

const yinYang = "陰陽合一";
const heldMarks = { earth: 2, light: 2 };
const yinYangBuff = (stage: number) => ({
  id: yinYang,
  duration: 15,
  bonuses:
    stage >= 4 ? { criticalDamageBonus: 0.5, defenseRate: 0.3 } : undefined,
});
const penetration = {
  id: "侠気充溢",
  duration: 15,
  maxStacks: 3,
  bonuses: { defensePenetration: 0.08 },
};
const bambooDebuff = {
  id: "竹の呼吸",
  duration: 10,
  bonuses: { defenseReduction: 0.2 },
};
const bambooBuff = {
  ...bambooDebuff,
  bonuses: { attackRate: 0.2 },
};
const entryBuff = {
  id: "気よ、巡れ！",
  duration: 10,
  bonuses: { criticalRate: 0.2 },
};
const yinYangEffects: NonNullable<Action["supportEffects"]> = (
  combat,
  actor,
) => [{ buff: yinYangBuff(combat.characterStageFor(actor)), target: "self" }];

function holdsMarks(combat: Combat): boolean {
  return holdsAnyMarks(heldMarks, (element) => combat.countMarks(element));
}

function grantYinYang(combat: Combat, actor: Actor): void {
  combat.buff({
    ...yinYangBuff(combat.characterStageFor(actor)),
    target: actor.id,
  });
}

function gainPenetration(combat: Combat, actor: Actor): void {
  combat.buff({ ...penetration, target: actor.id });
}

const resonance: Action = {
  id: "resonance",
  name: "陰陽巡気",
  category: "星響スキル",
  cooldown: 12,
  supportEffects: yinYangEffects,
  onStart: grantYinYang,
  hits: withFirstHit(
    [
      ...frameHits("earth", [11, 25, 39, 46], 0.42, 0.3, 0.0757),
      ...frameHits("light", [18, 32, 53], 0.42, 0.3, 0.0757),
      ...frameHits("earth", [70], 2.1, 0.3, 0.0757),
      ...frameHits("light", [75, 81, 87], 0.84, 0.3, 0.0757),
    ].map((hit) => ({
      ...hit,
      supportEffects: (combat: Combat, actor: Actor) =>
        combat.characterStageFor(actor) >= 1
          ? [
              { buff: bambooDebuff },
              { buff: bambooBuff, target: "self" } as const,
            ]
          : [],
      onHit: (combat: Combat, actor: Actor) => {
        if (combat.characterStageFor(actor) < 1) return;
        combat.buff({ ...bambooDebuff, target: partyTarget });
        combat.buff({ ...bambooBuff, target: actor.id });
      },
    })),
    { grantsMarks: { earth: 1 } },
  ),
};

const ultimate: Action = {
  id: "ultimate",
  name: "ペイペイ大気弾",
  category: "星極スキル",
  battleClockPause: 2.7,
  chargeCost: 100,
  heldMarkAlternatives: heldMarks,
  supportEffects: yinYangEffects,
  onStart: (combat, actor) => {
    grantYinYang(combat, actor);
    combat.setResource(ultimate.name, combat.resource(ultimate.name) + 1);
  },
  hits: (combat) => [
    ...frameHits(
      "earth",
      [138, 148, 158, 168, 178, 188, 198],
      1.575,
      0,
      0.2447,
    ),
    ...frameHits("light", [208], 5.25, 0, 0.2447),
    ...frameHits("earth", [214], holdsMarks(combat) ? 12.285 : 6.3, 0, 0.2447),
    ...frameHits("light", [220], 2.625, 0, 0.2447),
    ...frameHits("earth", [226], 2.625, 0, 0.2447),
  ],
  grantsMarksOnEnd: { earth: 1 },
};

function chargedStage(
  stage: number,
  hits: Hit[],
  markedHitFrame: number,
  markedMultiplier: number,
): Action {
  const holdFrames = 60;
  return {
    id: `enhanced-charged-${stage}`,
    name: `強化チャージ攻撃 ${stage}段目`,
    category: "チャージ攻撃",
    holdForBreak: true,
    heldMarkAlternatives: heldMarks,
    hits: (combat, actor) => {
      const enhanced = holdsMarks(combat);
      const tuning = combat.characterStageFor(actor) >= 6 ? 1.35 : 1;
      return hits.map((hit) => ({
        ...hit,
        at: hit.at + holdFrames / framesPerSecond,
        multiplier:
          tuning *
          (enhanced && hit.at === markedHitFrame / framesPerSecond
            ? markedMultiplier
            : hit.multiplier),
        supportEffects: [{ buff: penetration, target: "self" }],
        onHit: gainPenetration,
      }));
    },
  };
}

const chargedStages = [
  chargedStage(
    1,
    [
      ...frameHits("earth", [17], 2.835, 0.92, 0.2291),
      ...frameHits("light", [23], 2.1, 0.92, 0.2291),
    ],
    17,
    3.402,
  ),
  chargedStage(
    2,
    [
      ...frameHits("earth", [16], 4.2, 0.92, 0.2291),
      ...frameHits("light", [22], 2.1, 0.92, 0.2291),
    ],
    16,
    5.04,
  ),
  chargedStage(
    3,
    [
      ...frameHits("earth", [13, 25], 1.26, 0.6, 0.15),
      ...frameHits("earth", [48], 2.52, 0.6, 0.15),
      ...frameHits("light", [54, 58], 1.26, 0.6, 0.15),
    ],
    48,
    3.528,
  ),
  chargedStage(
    4,
    [
      ...frameHits("earth", [24, 41, 53], 1.05, 0.4399, 0.1111),
      ...frameHits("light", [35, 47, 59, 81, 85], 1.05, 0.4399, 0.1111),
      ...frameHits("earth", [75], 3.15, 0.4399, 0.1111),
    ],
    75,
    4.41,
  ),
];

function hasYinYang(
  combat: Combat,
  actor: Actor,
  action: Action,
  projection?: ActionProjection,
): boolean {
  const clock = projection?.clock;
  const at = projection?.inputReadyAt(action) ?? combat.time;
  if (combat.hasBuff(yinYang, actor.id, at, clock)) return true;
  const grant = projection?.actions.findLast(
    ([source, planned]) =>
      source.id === actor.id && (planned === resonance || planned === ultimate),
  );
  if (!grant || !clock) return false;
  const grantAt = combat.time + Math.round((grant[2] ?? 0) * second);
  return (
    clock.elapsedAt(at) - clock.elapsedAt(grantAt) <
    yinYangBuff(combat.characterStageFor(actor)).duration * second
  );
}

const chargedCombo = chargedStages.map(
  (action, index): PlannedAction =>
    index === 0
      ? action
      : (combat, projection) =>
          hasYinYang(combat, actor, action, projection) ? action : [],
);

function canUseUltimate(combat: Combat, actor: Actor): boolean {
  return (
    combat.ready(actor, ultimate) && !combat.shouldHoldForBreak(actor, ultimate)
  );
}

function canUseBreakWindow(
  combat: Combat,
  projection?: ActionProjection,
): boolean {
  return (
    (projection?.inputReadyAt(ultimate) ?? combat.time) <
    combat.breakDamageEndAt(projection?.clock)
  );
}

function needsUltimateBefore(
  combat: Combat,
  actor: Actor,
  preceding: readonly Action[],
  projection?: ActionProjection,
): boolean {
  const deadline = canUseBreakWindow(combat, projection)
    ? combat.breakDamageEnd
    : Infinity;
  const timing = projection?.clock
    ? { clock: projection.clock, inputReadyAt: projection.inputReadyAt }
    : undefined;
  return (
    canUseUltimate(combat, actor) &&
    combat.canFinishAction(actor, ultimate, [], deadline, timing) &&
    !combat.canFinishAction(actor, ultimate, preceding, deadline, timing)
  );
}

function chargesBeforeUltimate(combat: Combat, actor: Actor): PlannedAction[] {
  const ultimateUses = combat.resource(ultimate.name);
  return chargedStages.map((action, index) => (combat, projection) => {
    if (index !== 0 && !hasYinYang(combat, actor, action, projection))
      return [];
    if (
      combat.resource(ultimate.name) !== ultimateUses ||
      projection?.actions.some(
        ([plannedActor, planned]) =>
          plannedActor === actor && planned === ultimate,
      )
    )
      return action;
    const preceding = canUseBreakWindow(combat, projection)
      ? [action]
      : index === 0
        ? chargedStages
        : undefined;
    if (preceding && needsUltimateBefore(combat, actor, preceding, projection))
      return [ultimate, ...chargedStages.slice(0, index + 1)];
    return action;
  });
}

const normalAttack: Action = {
  id: "normal",
  name: "ペイ式拳掌 1段目",
  category: "通常攻撃",
  hits: frameHits("earth", [11], 0.525, 0.5, 0.125),
};

const actor: Actor = {
  id: "peipei",
  name: "ペイペイ",
  level: 100,
  baseAttack: 731,
  baseHp: 3585,
  baseDefense: 157,
  baseExStrength: 200,
  breakValue: 560,
  chargePerSecond: { active: 0.417, reserve: 0.2084 },
  bonuses: { criticalRate: 0.05 },
};

export const peipei: Character = {
  resonance,
  actor,
  elements: ["earth", "light"],
  starBlessings: { baseAttack: 480, baseDefense: 87, baseHp: 1880 },
  jointAttack: { element: "earth", multiplier: 0.84, breakMultiplier: 0.5 },
  ultimate,
  normalAttack,
  onEntry: {
    id: "entry",
    name: "侠佩掌",
    category: "星閃スキル",
    cooldown: 24,
    hits: withFirstHit(
      [
        ...frameHits("earth", [60], 2.1, 0.8799, 0.2187),
        ...frameHits("earth", [63, 66, 69], 1.05, 0.8799, 0.2187),
      ],
      { grantsMarks: { earth: 1 } },
    ),
    supportEffects: (combat, actor) => {
      const stage = combat.characterStageFor(actor);
      return stage >= 2
        ? [
            { buff: yinYangBuff(stage), target: "self" },
            { buff: entryBuff, target: "self" },
          ]
        : [];
    },
    onStart: (combat, actor) => {
      if (combat.characterStageFor(actor) < 2) return;
      grantYinYang(combat, actor);
      combat.buff({ ...entryBuff, target: actor.id });
    },
  },
  protectsFollowUp: (previous, next) =>
    next === ultimate
      ? chargedStages.includes(previous)
      : chargedStages.includes(next) &&
        (previous === ultimate ||
          previous === resonance ||
          chargedStages.includes(previous)),
  rotation: (combat, { character: { actor } }) => {
    if (combat.ready(actor, resonance))
      return [
        (combat, projection) =>
          needsUltimateBefore(combat, actor, [resonance], projection)
            ? ultimate
            : resonance,
        ...chargesBeforeUltimate(combat, actor),
      ];
    if (canUseUltimate(combat, actor)) return [ultimate, ...chargedCombo];
    if (combat.hasBuff(yinYang, actor.id)) return chargedCombo;
    return [normalAttack];
  },
};
