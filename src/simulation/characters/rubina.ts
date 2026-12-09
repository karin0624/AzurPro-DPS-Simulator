import { type Combat, second } from "../combat.ts";
import { frameHits, intervalHits, lastHitTime, withFirstHit } from "../hits.ts";
import { framesPerSecond } from "../timing.ts";
import type {
  Action,
  Actor,
  Character,
  Rotation,
  SupportPhase,
} from "../types.ts";

const fire = "fire";
const lightning = "lightning";
const normalAttackCategory = "通常攻撃";
const redHot = "レッドホット";
const talent = "燃えあがる心";
const enhancedAttack = "強化通常攻撃";
const ammo = "rubina:弾薬";
const infiniteAmmo = "rubina:無限弾薬";
const enhancedComboStage = "rubina:強化通常攻撃";
const ammoLimit = 12;
const whisperBeforeDawn = "炎は夜明けまえに囁く";
const enhancedAttackBuff = { id: enhancedAttack, duration: 4 };
const ultimateBuff = {
  id: "光と影が交錯する誓い",
  duration: 30,
  bonuses: { attackRate: 0.1 },
};
const orangeVerse = {
  id: "未完のオレンジの詩篇",
  duration: Infinity,
  maxStacks: 50,
  bonuses: { defensePenetration: 0.006 },
};
const whisperBuff = {
  id: whisperBeforeDawn,
  duration: 15,
  bonuses: { criticalDamageBonus: 0.2 },
};

function reload(combat: Combat, amount: number): void {
  combat.setResource(ammo, Math.min(ammoLimit, combat.resource(ammo) + amount));
}

function hasInfiniteAmmo(combat: Combat): boolean {
  return combat.resource(infiniteAmmo) > combat.time;
}

function hasAmmo(combat: Combat): boolean {
  return hasInfiniteAmmo(combat) || combat.resource(ammo) > 0;
}

function redHotBuffs(tuned: boolean) {
  const effect = { duration: 22, maxStacks: tuned ? 9 : 6 };
  return [
    {
      ...effect,
      id: redHot,
      bonuses: { criticalRate: 0.04, damageBonus: tuned ? 0.02 : 0 },
    },
    {
      ...effect,
      id: talent,
      category: normalAttackCategory,
      bonuses: { damageBonus: 0.04 },
    },
  ] as const;
}

function gainRedHot(combat: Combat, actor: Actor, stacks = 1): void {
  for (const buff of redHotBuffs(combat.characterStageFor(actor) >= 4))
    combat.buff({ ...buff, target: actor.id }, stacks);
}

function redHotEffects(stage: number, at: SupportPhase, stacks = 1) {
  return redHotBuffs(stage >= 4).map((buff) => ({
    buff,
    at,
    stacks,
    target: "self" as const,
  }));
}

function enableEnhancedAttack(combat: Combat, actor: Actor): void {
  combat.buff({ ...enhancedAttackBuff, target: actor.id });
}

function startEnhancedCombo(combat: Combat, actor: Actor): void {
  combat.setResource(enhancedComboStage, 0);
  enableEnhancedAttack(combat, actor);
}

const normalAttacks: Action[] = [
  { id: "normal-1", hits: frameHits(fire, [17], 0.336, 0.5, 0.125) },
  {
    id: "normal-2",
    hits: frameHits(fire, [19], 0.546, 0.7699, 0.1916),
  },
  {
    id: "normal-3",
    hits: frameHits(fire, [26, 31], 0.504, 0.6299, 0.1583),
    supportEffects: [
      { buff: enhancedAttackBuff, target: "self", at: "end" },
    ] as const,
    onEnd: startEnhancedCombo,
  },
].map((action) => ({
  ...action,
  name: "インスピレーション",
  category: normalAttackCategory,
}));

const earlyEnhancedFrames = [
  [17, 21, 26],
  [19, 24, 29],
  [26, 31, 36],
];
const enhancedAttacks: Action[] = [
  ...earlyEnhancedFrames,
  ...earlyEnhancedFrames,
  [17, 21, 25, 29],
  [19, 24, 29, 34],
  [26, 31, 35, 39],
  [19, 24, 29, 34],
  [26, 31, 36, 40],
  [29, 33, 39, 45],
].map(
  (frames, stage, stages): Action => ({
    id: `enhanced-normal-${stage + 1}`,
    name: enhancedAttack,
    category: normalAttackCategory,
    hits: (combat, actor) =>
      frameHits(
        fire,
        frames,
        (stage === stages.length - 1 ? 0.84 : 0.42) *
          (combat.characterStageFor(actor) >= 6 ? 1.15 : 1),
        0.2599,
        0.0648,
      ),
    supportEffects: (combat, actor) => {
      const stage = combat.characterStageFor(actor);
      return [
        ...redHotEffects(stage, "start"),
        { buff: enhancedAttackBuff, target: "self" },
        ...(stage >= 6
          ? [{ buff: orangeVerse, target: "self", at: "end" } as const]
          : []),
      ];
    },
    onStart: (combat, actor) => {
      if (!hasInfiniteAmmo(combat))
        combat.setResource(ammo, combat.resource(ammo) - 1);
      combat.setResource(enhancedComboStage, stage + 1);
      enableEnhancedAttack(combat, actor);
      gainRedHot(combat, actor);
    },
    onEnd: (combat, actor) => {
      if (combat.characterStageFor(actor) >= 6)
        combat.buff({ ...orangeVerse, target: actor.id });
    },
  }),
);

const chargedAttack = {
  id: "charged",
  name: "チャージ攻撃",
  category: "チャージ攻撃",
  effectDuration: 0.25,
  supportEffects: (combat, actor) => [
    ...redHotEffects(combat.characterStageFor(actor), "end"),
    { buff: enhancedAttackBuff, target: "self", at: "end" },
  ],
  onEnd: (combat, actor) => {
    reload(combat, 1);
    startEnhancedCombo(combat, actor);
    gainRedHot(combat, actor);
  },
} satisfies Action;

const fireMarkCharge = {
  ...chargedAttack,
  sharedCooldown: { id: "チャージ攻撃の火の刻印", duration: 10 },
  grantsMarksOnEnd: { fire: 1 },
} satisfies Action;

const resonance: Action = {
  id: "resonance",
  name: "芸術の舞曲",
  category: "星響スキル",
  cooldown: 16,
  hits: withFirstHit(
    [
      ...frameHits(fire, [37], 0.735, 0.3, 0.0761),
      ...frameHits(fire, [44, 49, 54, 59, 64, 69], 0.378, 0.3, 0.0761),
    ],
    { consumes: { fire: 1 } },
  ),
  supportEffects: [{ buff: enhancedAttackBuff, target: "self" }],
  onStart: startEnhancedCombo,
};

const ultimateHits = withFirstHit(
  [
    ...intervalHits(
      fire,
      117 / framesPerSecond,
      8 / framesPerSecond,
      16,
      0.105,
      0,
      0.1096,
    ),
    ...frameHits(fire, [261], 3.15, 0, 0.1096),
    ...frameHits(fire, [284, 288, 292], 1.26, 0, 0.1096),
    ...frameHits(fire, [300], 7.35, 0, 0.1096),
    ...frameHits(fire, [307, 313, 319, 325], 2.373, 0, 0.1096),
  ],
  {
    consumes: { fire: 1, lightning: 1 },
    onConsumeMarks: (combat, actor) => {
      const duration = (combat.characterStageFor(actor) >= 2 ? 7 : 5) * second;
      combat.setResource(
        infiniteAmmo,
        Math.min(
          combat.time + 2 * duration,
          Math.max(combat.time, combat.resource(infiniteAmmo)) + duration,
        ),
      );
    },
  },
);

const ultimate: Action = {
  id: "ultimate",
  name: "封印解除！",
  category: "星極スキル",
  battleClockPause: 1.9,
  chargeCost: 100,
  transitionReference: lastHitTime(ultimateHits),
  hits: ultimateHits,
  supportEffects: (combat, actor) => {
    const stage = combat.characterStageFor(actor);
    return [
      ...redHotEffects(stage, "start", 9),
      { buff: enhancedAttackBuff, target: "self", at: "end" },
      ...(stage >= 2
        ? [{ buff: ultimateBuff, target: "self", at: "end" } as const]
        : []),
    ];
  },
  onStart: (combat, actor) => gainRedHot(combat, actor, 9),
  onEnd: (combat, actor) => {
    startEnhancedCombo(combat, actor);
    if (combat.characterStageFor(actor) >= 2)
      combat.buff({ ...ultimateBuff, target: actor.id });
  },
};

const entry: Action = {
  id: "entry",
  name: "刹那の灼熱",
  category: "星閃スキル",
  cooldown: 16,
  hits: withFirstHit(
    [
      ...frameHits(fire, [58], 2.52, 0.5299, 0.1333),
      ...frameHits(fire, [64, 70, 76, 82], 0.63, 0.5299, 0.1333),
    ],
    { consumes: { lightning: 1 } },
  ),
  supportEffects: [{ buff: enhancedAttackBuff, target: "self" }],
  onStart: startEnhancedCombo,
};

const actor: Actor = {
  id: "rubina",
  name: "ルビーナ",
  level: 100,
  chargePerSecond: { active: 0.417, reserve: 0.2084 },
  baseAttack: 820,
  baseHp: 3765,
  baseExStrength: 444,
  breakValue: 560,
  bonuses: { criticalRate: 0.05 },
  onConsumeMarks: (combat, actor) => {
    reload(combat, ammoLimit);
    if (combat.characterStageFor(actor) >= 1)
      combat.buff({ ...whisperBuff, target: actor.id });
  },
  damageSupportEffects: (combat, actor) =>
    combat.characterStageFor(actor) >= 1
      ? [{ buff: whisperBuff, target: "self", consumes: true }]
      : [],
};

function enhancedAttackFor(combat: Combat): Action | undefined {
  if (!hasAmmo(combat) || !combat.hasBuff(enhancedAttack, actor.id)) return;
  const stage = combat.resource(enhancedComboStage);
  if (stage > 0 && stage < enhancedAttacks.length)
    return enhancedAttacks[stage];
  if (combat.hasBuff(whisperBeforeDawn, actor.id)) return enhancedAttacks[6];
  if (stage === 0 || hasInfiniteAmmo(combat)) return enhancedAttacks[0];
}

function normalAttack(combat: Combat): Action | Action[] {
  return enhancedAttackFor(combat) ?? normalAttacks;
}

function enhancedComboInProgress(combat: Combat): boolean {
  const stage = combat.resource(enhancedComboStage);
  return stage > 0 && stage < enhancedAttacks.length;
}

function canReloadWithResonance(combat: Combat, actor: Actor): boolean {
  return (
    combat.ready(actor, resonance) &&
    (combat.countMarks(fire) > 0 || combat.ready(actor, fireMarkCharge))
  );
}

function resumeEnhancedAttack(combat: Combat): Action | [] {
  return enhancedAttackFor(combat) ?? [];
}

const rotation: Rotation = (combat, member) => {
  const memberActor = member.character.actor;
  const enhanced = enhancedAttackFor(combat);
  const useUltimate = combat.ready(memberActor, ultimate);
  if (enhanced && (enhancedComboInProgress(combat) || !useUltimate))
    return [enhanced];

  const canGainFireMark = combat.ready(memberActor, fireMarkCharge);
  const fireMarks = combat.countMarks(fire);
  const prioritizeUltimate = combat.readyDuringBreak(memberActor, ultimate);
  const skill = useUltimate
    ? ultimate
    : combat.ready(memberActor, resonance)
      ? resonance
      : undefined;
  if (
    skill === ultimate &&
    !prioritizeUltimate &&
    fireMarks >= 2 &&
    combat.ready(memberActor, resonance)
  )
    return [resonance, ultimate];
  if (skill) {
    const chargeFirst =
      canGainFireMark &&
      fireMarks === 0 &&
      (!prioritizeUltimate ||
        combat.readyDuringBreak(
          memberActor,
          ultimate,
          combat.motionDuration(memberActor, fireMarkCharge, []) * second,
        ));
    if (skill === resonance && canReloadWithResonance(combat, memberActor)) {
      return chargeFirst
        ? [fireMarkCharge, resonance, resumeEnhancedAttack]
        : [resonance, resumeEnhancedAttack];
    }
    if (chargeFirst) return [fireMarkCharge, skill];
    return [skill];
  }
  if (!hasAmmo(combat))
    return [canGainFireMark ? fireMarkCharge : chargedAttack];
  return [normalAttack];
};

export const rubina: Character = {
  resonance,
  chargedAttack: (combat) =>
    combat.ready(
      combat.active?.character.actor ?? combat.main.character.actor,
      fireMarkCharge,
    )
      ? fireMarkCharge
      : chargedAttack,
  jointAttack: { element: "fire", multiplier: 0.84, breakMultiplier: 0.475 },
  actor,
  ultimate,
  starBlessings: { baseAttack: 484, baseHp: 1860 },
  elements: [fire, lightning],
  normalAttack,
  onEntry: entry,
  rotationForMarkDemand: (combat, member, entering) =>
    entering && !combat.ready(member.character.actor, ultimate)
      ? []
      : rotation(combat, member),
  wantsReentry: (combat, { character: { actor } }) =>
    !hasAmmo(combat) &&
    !combat.ready(actor, resonance) &&
    !combat.ready(actor, ultimate),
  blocksSwitch: (combat) => {
    if (
      combat.resource(enhancedComboStage) === 0 ||
      !combat.hasBuff(enhancedAttack, actor.id)
    )
      return false;
    if (enhancedAttackFor(combat)) return enhancedComboInProgress(combat);
    const memberActor = combat.main.character.actor;
    return (
      canReloadWithResonance(combat, memberActor) &&
      !combat.ready(memberActor, ultimate)
    );
  },
  protectsFollowUp: (previous, next) =>
    (previous === fireMarkCharge &&
      (next === resonance || next === ultimate)) ||
    (previous === resonance &&
      (next === ultimate || enhancedAttacks.includes(next))),
  rotation,
};
