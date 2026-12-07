import { type Combat, second } from "../combat.ts";
import { frameHits } from "../hits.ts";
import {
  type Action,
  type Actor,
  type Character,
  partyTarget,
} from "../types.ts";
import { destructionMarks } from "./destruction.ts";

const ultimateBreakDeadline = "キャスベル/メイドのお見送り";

function enhanceLightningDamage(combat: Combat, actor: Actor): void {
  if (combat.characterStageFor(actor) < 2) return;
  combat.buff({
    id: "なにかお手伝いいたしましょうか？",
    target: actor.id,
    duration: 15,
    maxStacks: 3,
    elements: ["lightning"],
    bonuses: { elementDamageBonus: 0.09 },
  });
}

function derivedCharge(form: 2 | 3): Action {
  return {
    id: `charged-${form}`,
    name: `特殊チャージ攻撃 ${form === 2 ? "第二形態" : "第三形態"}`,
    category: "チャージ攻撃",
    hits: [
      {
        at: form === 2 ? 0.85 : 1.13,
        element: "lightning",
        multiplier: form === 2 ? 4.095 : 6.09,
        charge: form === 2 ? 3.2 : 4.4,
        breakMultiplier: form === 2 ? 1.1 : 1.5,
        breakMultiplierOnConsume: form === 2 ? 0.399 : 0.2993,
        overlimitHitsPerMark: true,
        consumes: destructionMarks("lightning", "dark", form - 1),
        partyBuff: {
          id: "怪力",
          duration: 12,
          bonuses: { breakEfficiency: 0.3 },
        },
        onHit: (combat, actor) => {
          combat.reduceActionCooldown(actor, resonance, 3);
          enhanceLightningDamage(combat, actor);
        },
      },
    ],
  };
}

const secondCharge = derivedCharge(2);
const thirdCharge = derivedCharge(3);

const resonance: Action = {
  id: "resonance",
  name: "メイドの挨拶",
  category: "星響スキル",
  cooldown: 16,
  hits: [
    ...frameHits("lightning", [27, 33, 39, 55, 62], 0.84, 0.4799, 0.1194),
    {
      ...frameHits("lightning", [49], 2.31, 0.4799, 0.1194)[0],
      grantsMarks: { lightning: 1, dark: 1 },
      onHit: enhanceLightningDamage,
    },
  ],
};

const ultimate: Action = {
  id: "ultimate",
  name: "メイドのお見送り",
  category: "星極スキル",
  chargeCost: 100,
  hits: [
    {
      ...frameHits("lightning", [175], 2.1, 0, 0.2175)[0],
      onHit: (combat) =>
        combat.setResource(ultimateBreakDeadline, combat.time + 12 * second),
    },
    ...frameHits("lightning", [182, 189], 2.1, 0, 0.2175),
    ...frameHits("lightning", [209], 5.145, 0, 0.2175),
    {
      ...frameHits("lightning", [228], 5.145, 0, 0.2175)[0],
      consumes: destructionMarks("lightning", "dark", 2),
      breakMultiplierOnConsume: 1.0118,
      overlimitHitsPerMark: true,
      onConsumeMarks: (combat, actor) => {
        if (combat.characterStageFor(actor) < 6) return;
        combat.buff({
          id: "めしあがれ",
          target: partyTarget,
          duration: 24,
          bonuses: { criticalRate: 0.08, criticalDamageBonus: 0.16 },
        });
      },
    },
    ...frameHits("lightning", [246, 253, 259], 1.89, 0, 0.2175),
  ],
};

const entry: Action = {
  id: "entry",
  name: "メイドの心得",
  category: "星閃スキル",
  cooldown: 24,
  hits: [
    ...frameHits(
      "lightning",
      [13, 15, 17, 19, 21, 23, 25, 27, 29],
      0.462,
      0.15,
      0.05,
    ),
    {
      ...frameHits("lightning", [37], 1.26, 1.2, 0.37)[0],
      onHit: enhanceLightningDamage,
    },
  ],
  onStart: (combat, actor) => {
    if (combat.characterStageFor(actor) < 1) return;
    combat.buff({
      id: "あなたにご挨拶を",
      target: actor.id,
      duration: 15,
      bonuses: { breakEfficiency: 0.2 },
    });
  },
};

const actor: Actor = {
  id: "cathbelle",
  name: "キャスベル",
  level: 100,
  baseAttack: 655,
  baseHp: 3600,
  baseExStrength: 202,
  breakValue: 770,
  bonuses: { criticalRate: 0.05 },
  chargePerSecond: { active: 0.417, reserve: 0.2084 },
  onOverlimitDamage: (combat, actor) => {
    if (combat.characterStageFor(actor) < 4) return;
    combat.buff({
      id: "後始末はわたしが",
      target: partyTarget,
      duration: 24,
      maxStacks: 3,
      bonuses: { breakTaken: 0.06 },
    });
  },
  onBreak: (combat) => {
    if (combat.resource(ultimateBreakDeadline) <= combat.time) return;
    combat.setResource(ultimateBreakDeadline, 0);
    combat.buff({
      id: ultimate.name,
      target: partyTarget,
      duration: 15,
      bonuses: { attackRate: 0.32 },
    });
  },
};

const normalAttack: Action = {
  id: "normal",
  name: "メイドの掃除",
  category: "通常攻撃",
  hits: frameHits("lightning", [15], 0.63, 1.83, 0.4583),
};

export const cathbelle: Character = {
  actor,
  ultimate,
  elements: ["lightning", "dark"],
  normalAttack,
  onEntry: entry,
  jointAttack: {
    element: "lightning",
    multiplier: 18.9,
    breakMultiplier: 0.3333,
  },
  starBlessings: { baseAttack: 480, baseHp: 1880 },
  wantsFieldTime: (combat, member) => {
    const { actor } = member.character;
    return (
      combat.ready(actor, resonance) ||
      combat.ready(actor, ultimate) ||
      (combat.active !== member && combat.ready(actor, entry))
    );
  },
  rotation: (combat, member) => {
    const { actor } = member.character;
    if (combat.ready(actor, ultimate)) {
      return combat.ready(actor, resonance)
        ? [resonance, ultimate, thirdCharge]
        : [ultimate, thirdCharge];
    }
    if (combat.ready(actor, resonance))
      return [
        resonance,
        combat.characterStageFor(actor) >= 1 ? thirdCharge : secondCharge,
      ];
    if (combat.active !== member && combat.ready(actor, entry))
      return [secondCharge];
    return [];
  },
  rotationForBreakPreparation: (combat, member) => {
    const { actor } = member.character;
    if (!combat.ready(actor, resonance) || !combat.ready(actor, ultimate))
      return [];
    return [
      resonance,
      combat.characterStageFor(actor) >= 1 ? thirdCharge : secondCharge,
      ultimate,
      thirdCharge,
    ];
  },
};
