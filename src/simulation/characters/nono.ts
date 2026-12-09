import { type Combat, second } from "../combat.ts";
import { actionHits, frameHits } from "../hits.ts";
import { projectMarks } from "../marks.ts";
import {
  type Action,
  type ActionProjection,
  type Actor,
  type Character,
  type Member,
  partyTarget,
} from "../types.ts";

const chargedMarkCount = 1;
const ultimateMarkCount = 3;
const chargedBuff = {
  id: "キラキラ",
  category: "チャージ攻撃",
  duration: 15,
  bonuses: { damageBonus: 0.15 },
} as const;
const entryBuff = {
  id: "ずっしり",
  duration: 15,
  bonuses: { breakEfficiency: 0.2 },
};
const overlimitBuff = {
  id: "キラキラの黄金",
  duration: 24,
  maxStacks: 3,
  bonuses: { attackRate: 0.05 },
};
const charged: Action = {
  id: "charged",
  name: "チャージ攻撃 3段階目",
  category: "チャージ攻撃",
  hits: (combat, actor) => {
    const factor = combat.characterStageFor(actor) >= 1 ? 1.2 : 1;
    return [
      ...frameHits("earth", [28], 0.63 * factor, 1.35, 0.3366),
      {
        ...frameHits("earth", [80], 1.26 * factor, 1.35, 0.3366)[0],
        consumes: { earth: chargedMarkCount },
        breakMultiplierOnConsume: 0.627,
        partyBuff: {
          id: "カンカンカン！",
          duration: 24,
          bonuses: { attackRate: 0.15 },
        },
      },
      ...frameHits("earth", [85, 90, 95], 0.735 * factor, 1.35, 0.3366),
    ];
  },
  supportEffects: (combat, actor) =>
    combat.characterStageFor(actor) >= 4
      ? [{ buff: chargedBuff, target: "self" }]
      : [],
  onStart: (combat, actor) => {
    if (combat.characterStageFor(actor) < 4) return;
    combat.reduceActionCooldown(actor, resonance, 1);
    combat.buff({ ...chargedBuff, target: actor.id });
  },
};

const resonance: Action = {
  id: "resonance",
  name: "ヘビースマッシュ",
  category: "星響スキル",
  cooldown: 16,
  grantsMarks: { earth: 1 },
  hits: [
    ...frameHits("earth", [34, 62, 77, 92], 0.84, 0.8299, 0.2083),
    ...frameHits("earth", [122], 1.05, 0.8299, 0.2083),
  ],
};

const ultimate: Action = {
  id: "ultimate",
  name: "ドンドンハンマー",
  category: "星極スキル",
  battleClockPause: 1.1,
  chargeCost: 100,
  hits: [
    {
      ...frameHits("earth", [94], 1.575, 0, 0.2145)[0],
      consumes: { earth: ultimateMarkCount },
      breakMultiplierOnConsume: 2.8786,
    },
    ...frameHits("earth", [104, 113, 143, 156, 162], 1.575, 0, 0.2145),
    ...frameHits("earth", [127], 2.1, 0, 0.2145),
    ...frameHits("earth", [203], 3.15, 0, 0.2145),
  ],
};

const entry: Action = {
  id: "entry",
  name: "ドッカンハンマー",
  category: "星閃スキル",
  cooldown: 24,
  grantsMarks: (combat, actor) => ({
    earth: combat.characterStageFor(actor) >= 2 ? 2 : 0,
  }),
  hits: [
    ...frameHits("earth", [33], 0.525, 0.79, 0.1966),
    ...frameHits("earth", [88], 0.945, 0.79, 0.1966),
    ...frameHits("earth", [93, 98, 103], 0.315, 0.79, 0.1966),
  ],
  supportEffects: (combat, actor) =>
    combat.characterStageFor(actor) >= 2
      ? [{ buff: entryBuff, target: "self" }]
      : [],
  onStart: (combat, actor) => {
    if (combat.characterStageFor(actor) < 2) return;
    combat.buff({ ...entryBuff, target: actor.id });
  },
};

const actor: Actor = {
  id: "nono",
  name: "ノノ",
  level: 100,
  baseAttack: 655,
  baseHp: 3655,
  baseExStrength: 194,
  breakValue: 770,
  bonuses: { criticalRate: 0.05 },
  chargePerSecond: { active: 0.417, reserve: 0.2084 },
  onOverlimitDamage: (combat, actor) => {
    if (combat.characterStageFor(actor) < 6) return;
    combat.buff({ ...overlimitBuff, target: partyTarget });
  },
  damageSupportEffects: (combat, actor) =>
    combat.characterStageFor(actor) >= 6
      ? [{ buff: overlimitBuff, consumes: true }]
      : [],
};

const normalAttack: Action = {
  id: "normal",
  name: "シュッシュッ！",
  category: "通常攻撃",
  hits: frameHits("earth", [11, 15], 0.21, 0.3499, 0.0875),
};

function chargeBeforeUltimate(
  combat: Combat,
  member: Member,
  projection?: ActionProjection,
): Action[] {
  const { actor } = member.character;
  const chargeAt =
    projection?.inputReadyAt(charged) ??
    Math.max(
      combat.time,
      combat.inputReadyAt(charged),
      combat.inputReadyAt(ultimate),
    );
  const hits = actionHits(combat, actor, charged);
  const ultimateAt = chargeAt + combat.motionInputs(actor, charged, hits).skill;
  const preceding = projection?.actions ?? [];
  const clock = projection?.clock ?? combat.projectBattleClock();
  const { consumption } = projectMarks(
    combat,
    [
      ...preceding,
      [actor, charged, (chargeAt - combat.time) / second],
      [actor, ultimate, (ultimateAt - combat.time) / second],
    ],
    {
      deadline: clock.deadlineAfterAction(
        ultimateAt,
        combat.clockAction(actor, ultimate),
      ),
      pursuitThrough: 0,
      recipient: member,
    },
  );
  return consumption.some(
    ({ cast, count }) =>
      cast === preceding.length && count === chargedMarkCount,
  ) &&
    consumption.some(
      ({ cast, count }) =>
        cast === preceding.length + 1 && count === ultimateMarkCount,
    )
    ? [charged, ultimate]
    : [ultimate];
}

export const nono: Character = {
  resonance,
  chargedAttack: charged,
  actor,
  ultimate,
  elements: ["earth"],
  normalAttack,
  onEntry: entry,
  pursuitFollowUp: charged,
  jointAttack: { element: "earth", multiplier: 12.6, breakMultiplier: 0.5416 },
  starBlessings: { baseAttack: 484, baseHp: 1860 },
  wantsFieldTime: (combat, member) => {
    const { actor } = member.character;
    return combat.ready(actor, resonance) || combat.ready(actor, ultimate);
  },
  rotation: (combat, member) => {
    const { actor } = member.character;
    if (combat.ready(actor, ultimate)) {
      if (combat.ready(actor, resonance) && combat.countMarks("earth") < 3)
        return [
          resonance,
          (combat, projection) =>
            chargeBeforeUltimate(combat, member, projection),
          charged,
        ];
      return [ultimate, charged];
    }
    if (combat.ready(actor, resonance)) return [resonance, charged];
    return [];
  },
};
