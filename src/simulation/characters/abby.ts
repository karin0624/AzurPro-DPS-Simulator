import { frameHits } from "../hits.ts";
import {
  type Action,
  type Actor,
  type Character,
  partyTarget,
} from "../types.ts";
import { destructionMarks } from "./destruction.ts";

const appetite = {
  id: "大食いアビィ",
  category: "チャージ攻撃",
  duration: 24,
  bonuses: { damageBonus: 0.18 },
} as const;
const appetiteEffects: NonNullable<Action["supportEffects"]> = (
  combat,
  actor,
) => (combat.characterStageFor(actor) >= 6 ? [{ buff: appetite }] : []);
const pounce = {
  id: "アビィが飛びかかる",
  duration: 10,
  bonuses: { damageBonus: 0.12 },
};
const pounceCooldown = { id: pounce.id, duration: 15 };
const spiritDragonBreath = {
  id: "霊竜の息吹",
  duration: 24,
  bonuses: { breakTaken: 0.3 },
};

const secondCharge: Action = {
  id: "charged-2",
  name: "特殊チャージ攻撃 第二形態",
  category: "チャージ攻撃",
  supportEffects: appetiteEffects,
  hits: (combat, actor) =>
    frameHits(
      "water",
      [28, 33, 38, 43],
      0.84 * (combat.characterStageFor(actor) >= 4 ? 1.1 : 1),
      0.43,
      0.1083,
    ).map((hit) => ({ ...hit, partyBuff: spiritDragonBreath })),
  onEnd: (combat, actor) => combat.gainFixedCharge(actor, 3),
};

const thirdCharge: Action = {
  id: "charged-3",
  name: "特殊チャージ攻撃 第三形態",
  category: "チャージ攻撃",
  supportEffects: appetiteEffects,
  hits: (combat, actor) => {
    const factor = combat.characterStageFor(actor) >= 4 ? 1.1 : 1;
    return [
      {
        ...frameHits("water", [26], 2.52 * factor, 0.43, 0.1062)[0],
        partyBuff: spiritDragonBreath,
      },
      ...frameHits("water", [72], 3.78 * factor, 0.43, 0.1062),
      ...frameHits("water", [104, 107, 109], 1.68 * factor, 0.43, 0.1062),
      {
        ...frameHits("water", [111], 1.68 * factor, 0.43, 0.1062)[0],
        consumes: destructionMarks("water", "wood", 2),
        minimumMarks: 2,
        breakMultiplierOnConsume: 1.1115,
      },
    ];
  },
};

const resonance: Action = {
  id: "resonance",
  name: "アビィダッシュ",
  category: "星響スキル",
  cooldown: 24,
  grantsMarks: { water: 2 },
  hits: frameHits(
    "water",
    [21, 35, 44, 55, 63, 94, 98, 103, 108],
    0.42,
    0.46,
    0.1148,
  ),
  onEnd: (combat, actor) => combat.gainFixedCharge(actor, 5),
};

const ultimate: Action = {
  id: "ultimate",
  name: "餓竜のブレス",
  category: "星極スキル",
  battleClockPause: 2.53,
  chargeCost: 100,
  supportEffects: appetiteEffects,
  hits: [
    {
      ...frameHits("water", [151], 1.47, 0, 0.184)[0],
      partyBuff: {
        id: "餓竜のブレス",
        duration: 20,
        bonuses: { damageTaken: 0.32 },
      },
    },
    ...frameHits(
      "water",
      [157, 164, 171, 179, 187, 193, 200, 205, 212, 218],
      1.47,
      0,
      0.184,
    ),
    {
      ...frameHits("water", [225], 8.4, 0, 0.184)[0],
      consumes: destructionMarks("water", "wood", 2),
      breakMultiplierOnConsume: 2.2516,
    },
  ],
};

const entry: Action = {
  id: "entry",
  name: "アビィの咆哮",
  category: "星閃スキル",
  cooldown: 24,
  hits: [
    ...frameHits("water", [58], 1.05, 0.6299, 0.1562),
    ...frameHits("water", [63, 68, 73], 0.525, 0.6299, 0.1562),
  ],
};

const actor: Actor = {
  id: "abby",
  name: "アビィ",
  level: 100,
  baseAttack: 786,
  baseHp: 3794,
  baseExStrength: 190,
  breakValue: 770,
  bonuses: { criticalRate: 0.05 },
  chargePerSecond: { active: 0.417, reserve: 0.2084 },
  onCast: (combat, actor, action) => {
    if (
      combat.characterStageFor(actor) < 6 ||
      (action.category !== "チャージ攻撃" && action !== ultimate)
    )
      return;
    combat.buff({ ...appetite, target: partyTarget });
  },
  onDamage: (combat, actor) => {
    if (
      combat.characterStageFor(actor) >= 4 &&
      combat.tryEffectCooldown({
        id: "アビィのまんまるおなか",
        duration: 20,
      })
    )
      combat.gainCharge(actor, 15);
  },
  onOverlimitDamage: (combat, actor) => {
    if (
      combat.characterStageFor(actor) < 2 ||
      !combat.tryEffectCooldown(pounceCooldown)
    )
      return;
    combat.reduceActionCooldown(actor, resonance, 3);
    combat.buff({ ...pounce, target: actor.id });
  },
  damageSupportEffects: (combat, actor) =>
    combat.characterStageFor(actor) >= 2
      ? [
          {
            buff: pounce,
            target: "self",
            consumes: true,
            cooldown: pounceCooldown,
          },
        ]
      : [],
};

const normalAttack: Action = {
  id: "normal",
  name: "アビィラッシュ",
  category: "通常攻撃",
  hits: frameHits("water", [9], 0.315, 0.34, 0.0861),
};

export const abby: Character = {
  actor,
  resonance,
  ultimate,
  elements: ["water", "wood"],
  normalAttack,
  onEntry: entry,
  jointAttack: { element: "water", multiplier: 18.9, breakMultiplier: 0.4416 },
  starBlessings: { baseAttack: 484, baseHp: 1860 },
  onBattleStart: (combat, actor) => {
    if (combat.characterStageFor(actor) < 1) return;
    combat.buff({
      id: "アビィがグルル",
      target: actor.id,
      duration: Infinity,
      bonuses: { breakEfficiency: 0.2 },
    });
  },
  wantsFieldTime: (combat, member) => {
    const { actor } = member.character;
    return (
      combat.ready(actor, resonance) ||
      combat.ready(actor, ultimate) ||
      (combat.active !== member && combat.ready(actor, entry))
    );
  },
  rotation: (combat, member, missing) => {
    const { actor } = member.character;
    const entering = combat.active !== member && combat.ready(actor, entry);
    const resonanceReady = combat.ready(actor, resonance);
    const ultimateReady = combat.ready(actor, ultimate);
    const hasMarks =
      combat.countMarks("water") >= 2 || combat.countMarks("wood") >= 2;
    if (
      entering &&
      resonanceReady &&
      combat.hasBreakBonus &&
      !combat.isEnemyBroken
    )
      return ultimateReady
        ? [thirdCharge, resonance, ultimate]
        : [thirdCharge, resonance];
    const actions: Action[] = [];
    if (ultimateReady) {
      if (!hasMarks && resonanceReady) actions.push(resonance);
      actions.push(ultimate);
      if (hasMarks && resonanceReady) actions.push(resonance, secondCharge);
    } else if (entering && hasMarks && !missing?.water && !missing?.wood) {
      actions.push(thirdCharge);
      if (resonanceReady) actions.push(resonance, secondCharge);
    } else if (resonanceReady) {
      actions.push(resonance, secondCharge);
    } else if (entering) {
      actions.push(thirdCharge);
    }
    return actions;
  },
};
