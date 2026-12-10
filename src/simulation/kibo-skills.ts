import type { Combat } from "./combat.ts";
import { intervalHits } from "./hits.ts";
import { battleSkillsByGameId, normalSkills } from "./kibo-skill-actions.ts";
import { intervalTimes, second } from "./timing.ts";
import type {
  Action,
  Actor,
  Bonuses,
  Effect,
  Element,
  Hit,
  Kibo,
  PartyBuff,
} from "./types.ts";
import { partyTarget } from "./types.ts";

const catalogNormalSkills = new Map(
  normalSkills.map((action) => [action.name, action]),
);
export const kiboSkillCooldown = { id: "kibo-skill", duration: 2 };

type Target = "party" | "self" | "pair" | "partner" | "allies" | "field";
type SkillBuff = {
  target: Target;
  bonus: Bonuses | ((actor: Actor) => Bonuses);
  duration?: number;
  name?: string;
  damageElement?: Element;
  targetElement?: Element;
  hitNumber?: number;
};

function scaled(
  stat: "baseAttack" | "baseDefense" | "baseHp" | "baseExStrength",
  bonus: keyof Bonuses,
  base: number,
  step: number,
  cap: number,
) {
  return (actor: Actor): Bonuses => ({
    [bonus]: Math.min(
      cap,
      base + (step * (actor[stat] ?? 0)) / (stat === "baseHp" ? 1000 : 100),
    ),
  });
}

const damageBonus = scaled(
  "baseExStrength",
  "elementDamageBonus",
  0.015,
  0.009,
  0.15,
);
const damageTaken = scaled(
  "baseAttack",
  "elementDamageTaken",
  0.015,
  0.005,
  0.15,
);
const attackBonus = scaled("baseAttack", "attackRate", 0.009, 0.003, 0.09);
const defenseBonus = scaled("baseDefense", "defenseRate", 0.036, 0.041, 0.36);
const hpDefenseBonus = scaled("baseHp", "defenseRate", 0.036, 0.009, 0.36);
const breakBonus: SkillBuff = {
  target: "self",
  name: "ブレイク効率アップ・大",
  bonus: { breakEfficiency: 0.25 },
};
const minorBreakBonus: SkillBuff = {
  target: "self",
  name: "ブレイク効率アップ・小",
  bonus: { breakEfficiency: 0.125 },
};

const skillBuffs: Record<string, SkillBuff> = {
  灼熱の炎環: { target: "party", damageElement: "fire", bonus: damageBonus },
  碧霊の奔流: breakBonus,
  山穿の猛撃: { target: "party", bonus: hpDefenseBonus },
  疾風の聖羽: {
    target: "pair",
    name: "会心率上昇・大",
    bonus: { criticalRate: 0.05 },
    hitNumber: 9,
  },
  烈風の翼刃: minorBreakBonus,
  雷嵐の旋風: {
    target: "partner",
    targetElement: "lightning",
    bonus: scaled("baseExStrength", "exCriticalRate", 0.015, 0.011, 0.18),
  },
  フロストダッシュ: {
    target: "self",
    name: "防御貫通・小",
    bonus: { defensePenetration: 0.04 },
  },
  雪の律動: {
    target: "allies",
    targetElement: "ice",
    name: "ブレイク効率アップ・大",
    bonus: { breakEfficiency: 0.25 },
  },
  灼熱の隕星: { target: "party", bonus: defenseBonus },
  毒球の舌: {
    target: "party",
    damageElement: "dark",
    bonus: damageTaken,
    hitNumber: 1,
  },
  ストリームアタック: {
    target: "allies",
    targetElement: "water",
    bonus: defenseBonus,
  },
  霜霊の寒域: {
    target: "party",
    name: "氷属性被ダメージ増加・小",
    damageElement: "ice",
    bonus: { elementDamageTaken: 0.045 },
    hitNumber: 1,
  },
  大猿のひっかき: {
    target: "self",
    name: "会心ダメージ増加・小",
    bonus: { criticalDamageBonus: 0.045 },
  },
  装甲の突撃: breakBonus,
  焔晶爆撃: {
    target: "allies",
    targetElement: "fire",
    bonus: scaled("baseHp", "exStrengthRate", 0.015, 0.004, 0.15),
  },
  激震の音波: { target: "allies", targetElement: "dark", bonus: attackBonus },
  羽舞の旋撃: breakBonus,
  森の守護者の拘束: {
    target: "allies",
    targetElement: "wood",
    duration: 8,
    bonus: attackBonus,
  },
  グルルルル: {
    target: "party",
    damageElement: "dark",
    bonus: damageTaken,
    hitNumber: 1,
  },
  ネビュラバースト: {
    target: "allies",
    targetElement: "dark",
    bonus: scaled("baseAttack", "attackRate", 0.015, 0.005, 0.15),
  },
  猪王の猛進撃: {
    target: "party",
    damageElement: "lightning",
    bonus: scaled("baseExStrength", "elementDamageBonus", 0.021, 0.013, 0.21),
  },
  タウリックの突撃: { target: "pair", bonus: attackBonus },
  氷牙のなぎ払い: {
    target: "self",
    name: "会心率上昇・小",
    bonus: { criticalRate: 0.025 },
  },
  怒濤の一撃: breakBonus,
  雷霆の疾走: minorBreakBonus,
  獄炎一閃: {
    target: "party",
    name: "闇属性ブレイク効率アップ・中",
    damageElement: "dark",
    bonus: { breakTaken: 0.25 },
    hitNumber: 1,
  },
  暗影の叩き落とし: {
    target: "party",
    damageElement: "dark",
    bonus: scaled("baseExStrength", "elementDamageTaken", 0.015, 0.009, 0.15),
    hitNumber: 1,
  },
  氷柱ストーム: {
    target: "pair",
    name: "氷属性ダメージ増加・小",
    damageElement: "ice",
    bonus: { elementDamageBonus: 0.045 },
  },
  暗影の爪撃: {
    target: "pair",
    targetElement: "dark",
    bonus: scaled("baseAttack", "criticalRate", 0.015, 0.005, 0.15),
  },
  モーキュンの速達: {
    target: "party",
    bonus: scaled("baseExStrength", "exStrengthRate", 0.015, 0.009, 0.15),
  },
  地揺れの重撃: {
    target: "party",
    name: "地属性ブレイク効率上昇・大",
    damageElement: "earth",
    bonus: { breakTaken: 0.25 },
    hitNumber: 1,
  },
  サイスストーム: {
    target: "party",
    name: "地属性被ダメージ増加・小",
    damageElement: "earth",
    bonus: { elementDamageTaken: 0.045 },
    hitNumber: 1,
  },
  豊穣領域: {
    target: "field",
    duration: 7.5,
    bonus: (actor) => ({
      ...scaled("baseHp", "attackRate", 0.015, 0.004, 0.15)(actor),
      ...hpDefenseBonus(actor),
    }),
  },
  仄暗い霧: {
    target: "party",
    damageElement: "dark",
    duration: 5,
    bonus: damageTaken,
  },
  仲間を呼ぶ: {
    target: "party",
    name: "火属性被ダメージ増加・小",
    damageElement: "fire",
    bonus: { elementDamageTaken: 0.045 },
    hitNumber: 1,
  },
  森の守護者の祝福: {
    target: "party",
    damageElement: "wood",
    bonus: damageBonus,
  },
  虹の雨: { target: "field", duration: 10, bonus: defenseBonus },
  烈焔滾々: {
    target: "party",
    name: "被ブレイク効率上昇・大",
    bonus: { breakTaken: 0.25 },
    hitNumber: 1,
  },
  ララッポの種: {
    target: "party",
    damageElement: "lightning",
    bonus: damageTaken,
  },
  叡智の鉄拳: {
    target: "pair",
    name: "霊光狂閃",
    bonus: { criticalDamageBonus: 0.15 },
  },
  淵流の洗礼: {
    target: "party",
    name: "水属性の被ダメージ増加・大",
    damageElement: "water",
    bonus: { elementDamageTaken: 0.09 },
    hitNumber: 1,
  },
  葉刃速射: {
    target: "party",
    name: "木属性の被ダメージアップ・小",
    damageElement: "wood",
    bonus: { elementDamageTaken: 0.045 },
    hitNumber: 1,
  },
};

function applySkillBuff(
  combat: Combat,
  actor: Actor,
  name: string,
  buff: SkillBuff,
) {
  const { target, targetElement } = buff;
  const effect: PartyBuff = {
    id: buff.name ?? name,
    duration: buff.duration ?? 16,
    elements: buff.damageElement ? [buff.damageElement] : undefined,
    bonuses: typeof buff.bonus === "function" ? buff.bonus(actor) : buff.bonus,
  };
  if (target === "party")
    return void combat.buff({ ...effect, target: partyTarget });
  if (target === "field") return void combat.buffOnField(effect);
  for (const { character, kibo } of combat.members) {
    if (target === "allies" || kibo.actor === actor) {
      if (
        target !== "self" &&
        (!targetElement || character.elements.includes(targetElement))
      )
        combat.buff({ ...effect, target: character.actor.id });
      if (
        target !== "partner" &&
        (target !== "allies" ||
          !targetElement ||
          kibo.elements?.includes(targetElement))
      )
        combat.buff({ ...effect, target: kibo.actor.id });
    }
  }
}

const consumesMark: Record<string, Element> = {
  爆炎の踏破: "fire",
  焔羽の鋭矢: "fire",
  バーストフロー: "water",
  星灯りの煌めき: "light",
  ハーチャの突撃: "wind",
  繁茂する蔓: "wood",
  驚天の鳴環: "lightning",
  オーバーロード放電: "lightning",
  荊棘の領域: "wood",
  暗影の鎌: "dark",
};

function damageOverTime(
  name: string,
  duration: number,
  tick: (combat: Combat, actor: Actor, stacks: number) => void,
  maxStacks = 1,
  onEnd?: Effect,
): Effect {
  return (combat, actor) => {
    const key = `${actor.id}/${name}`;
    const remaining = combat.resource(key) - combat.time;
    combat.setResource(key, combat.time + duration * second);
    combat.applyDamageOverTime(duration);
    const stackKey = `${key}/stacks`;
    combat.setResource(
      stackKey,
      Math.min(maxStacks, (remaining > 0 ? combat.resource(stackKey) : 0) + 1),
    );
    const pending = `${key}/pending`;
    if (combat.resource(pending)) return;
    combat.setResource(pending, 1);
    const applyTick = (combat: Combat) => {
      const remaining = combat.resource(key) - combat.time;
      tick(combat, actor, combat.resource(stackKey));
      if (remaining >= second) combat.schedule(1, applyTick);
      else {
        combat.setResource(pending, 0);
        onEnd?.(combat, actor);
      }
    };
    combat.schedule(1, applyTick);
  };
}

const bleed = damageOverTime(
  "裂傷",
  30,
  (combat, _actor, stacks) =>
    combat.hit({ element: "neutral", multiplier: 0.02 * stacks }),
  3,
);
const poison = damageOverTime(
  "毒",
  30,
  (combat, actor, stacks) => combat.fixedDamage(actor, 0.004 * stacks, "毒"),
  9,
);
function ghostFire(tick: number, finisher: number, finisherBreak: number) {
  return damageOverTime(
    "鬼火",
    6,
    (combat) =>
      combat.hit({ element: "dark", multiplier: tick, breakMultiplier: 0.002 }),
    1,
    (combat) =>
      combat.hit({
        element: "dark",
        multiplier: finisher,
        breakMultiplier: finisherBreak,
      }),
  );
}

const everyHitEffects: Record<string, Effect> = {
  旋風乱舞: (combat, actor) => {
    combat.buff({
      id: "風舞",
      target: actor.id,
      duration: 16,
      maxStacks: 15,
      bonuses: { attackRate: 0.012 },
    });
  },
  茨の包囲: bleed,
  もふもふ光線: (combat, actor) => {
    combat.buff({
      id: "もふもふ光線",
      target: actor.id,
      duration: Infinity,
      maxStacks: 20,
      bonuses: { attackRate: 0.018 },
    });
  },
};

const lastHitEffects: Record<string, Effect> = {
  クロスアサルト: bleed,
  暗影の爪撃: bleed,
  メテオバースト: damageOverTime("燃焼", 16, (combat) =>
    combat.hit({ element: "fire", multiplier: 0.04 }),
  ),
  幽火の玉: ghostFire(0.044, 0.087, 0.003),
  幽火爆発: ghostFire(0.071, 0.256, 0.008),
  味しみしみ: (combat, actor) => {
    combat.buff({
      id: "味しみしみ",
      target: partyTarget,
      duration: 5,
      bonuses: { damageTaken: 0.02 },
    });
    combat.buffOnField({
      id: "味しみしみ",
      duration: 5,
      bonuses: { breakEfficiency: 0.075 },
    });
    combat.buff({
      id: "味しみしみ",
      target: actor.id,
      duration: 5,
      bonuses: {
        breakEfficiency: Math.min(
          0.75,
          0.075 + (0.056 * (actor.breakValue ?? 0)) / 100,
        ),
      },
    });
  },
};

const startEffects: Record<string, Effect> = {
  ツルネフィの残響: (combat) =>
    combat.schedule(intervalTimes(2, 2, 5), (combat) => combat.shieldParty()),
  スピークルの舞: (combat) => combat.shieldParty(),
  種まきの季節: (combat) =>
    combat.schedule(5, (combat) => {
      if (combat.active) combat.gainCharge(combat.active.character.actor, 20);
    }),
  フルネフィの飛舞: (combat, actor) =>
    combat.schedule(intervalTimes(2, 2, 4), (combat) => {
      if (combat.active)
        for (const target of [
          combat.active.character.actor,
          combat.active.kibo.actor,
        ])
          combat.buff({
            id: "フルネフィの飛舞",
            target: target.id,
            elements: ["wind"],
            duration: 4,
            maxStacks: 3,
            bonuses: {
              elementDamageBonus: Math.min(
                0.05,
                0.005 + (0.003 * (actor.baseExStrength ?? 0)) / 100,
              ),
            },
          });
    }),
  叡智の鉄拳: (combat, actor) =>
    applySkillBuff(combat, actor, "霊光狂閃/光", {
      target: "pair",
      damageElement: "light",
      bonus: { elementDamageBonus: 0.15 },
    }),
};

type SkillCycle = {
  casts: number;
  hits: readonly Hit[];
  additional?: boolean;
  sixthCast?: readonly Hit[];
};
const skillCycles: Record<string, SkillCycle> = {
  氷晶連錐: {
    casts: 3,
    hits: [
      ...intervalHits("ice", 0.5, 0, 1, 0.315, 0, 0.01),
      ...intervalHits("ice", 0.5, 0, 4, 0.105, 0, 0.003),
    ],
  },
  ダブル螺旋風弾: {
    casts: 5,
    hits: intervalHits("wind", 0.5, 0, 4, 0.472, 0, 0.016),
  },
  トリプル螺旋風弾: {
    casts: 5,
    hits: intervalHits("wind", 0.5, 0, 5, 0.614, 0, 0.019),
  },
  浮遊連弾: {
    casts: 5,
    additional: true,
    hits: intervalHits("wood", 0.5, 0, 1, 0.42, 0, 0.014),
  },
  雷球輪射: {
    casts: 6,
    hits: intervalHits("lightning", 0.5, 0, 13, 0.117, 0, 0.004),
  },
  暗星の崩壊: {
    casts: 3,
    additional: true,
    hits: [
      ...intervalHits("dark", 0.5, 0, 8, 0.17, 0, 0.005),
      ...intervalHits("dark", 0.5, 0, 1, 0.682, 0, 0.021),
    ],
    sixthCast: [
      ...intervalHits("dark", 0.5, 0, 1, 1.874),
      ...intervalHits("dark", 0.5, 0, 5, 0.17, 0, 0.005),
    ],
  },
};

function withEffects(action: Action): Action {
  const { name } = action;
  const buff = skillBuffs[name];
  const start = startEffects[name];
  const mark = consumesMark[name];
  const cycle = skillCycles[name];
  const finish = lastHitEffects[name];
  const every = everyHitEffects[name];
  const hasHeat = name === "メイルジャークの潜行";
  const summons = name === "仲間を呼ぶ";
  if (
    !buff &&
    !start &&
    !mark &&
    !cycle &&
    !finish &&
    !every &&
    !hasHeat &&
    !summons
  )
    return action;
  const baseHits = action.hits;
  if (typeof baseHits === "function") return action;
  const hits = (baseHits ?? [])
    .toSorted((a, b) => a.at - b.at)
    .map((hit, index, all): Hit => {
      const result = { ...hit };
      const first = index === 0,
        last = index === all.length - 1;
      if (
        mark &&
        (name === "星灯りの煌めき" ||
        name === "暗影の鎌" ||
        name === "バーストフロー"
          ? last
          : first)
      ) {
        result.consumes = { [mark]: 1 };
        if (name === "爆炎の踏破" || name === "荊棘の領域")
          result.onConsumeMarks = (combat, actor) => {
            const ex = name === "爆炎の踏破";
            combat.buff({
              id: ex ? "EX強度アップ・小" : "会心ダメージ増加・大",
              target: actor.id,
              duration: 16,
              bonuses: ex
                ? { exStrengthRate: 0.045 }
                : { criticalDamageBonus: 0.09 },
            });
          };
      }
      const application =
        name === "仄暗い霧" && hit.multiplier === 1.525
          ? poison
          : name === "ネビュラバースト" && hit.multiplier === 1.717
            ? (combat: Combat) => {
                combat.buff({
                  id: "暗黒星雲",
                  target: partyTarget,
                  elements: ["dark"],
                  duration: 12,
                  maxStacks: 10,
                  bonuses: { elementDamageTaken: 0.016 },
                });
              }
            : undefined;
      const applyBuff = buff?.hitNumber === index + 1;
      if (applyBuff || every || (last && finish) || application)
        result.onHit = (combat, actor) => {
          hit.onHit?.(combat, actor);
          if (applyBuff) applySkillBuff(combat, actor, name, buff);
          every?.(combat, actor);
          if (last) finish?.(combat, actor);
          application?.(combat, actor);
        };
      return result;
    });
  const hasStart =
    (buff && buff.hitNumber === undefined) || start || cycle || summons;
  return {
    ...action,
    hits:
      cycle || hasHeat || summons
        ? (combat, actor) => {
            if (hasHeat)
              return combat.battleTime >= 40 * second
                ? hits.map((hit) =>
                    hit.multiplier === 2.715
                      ? { ...hit, element: "fire" }
                      : hit,
                  )
                : hits;
            const count = combat.resource(`${actor.id}/${name}`);
            if (summons)
              return count > 0
                ? [
                    ...hits,
                    {
                      at: 0.5,
                      element: "fire",
                      multiplier: 3.489,
                      breakMultiplier: 0.242,
                    },
                  ]
                : hits;
            if (!cycle || (count + 1) % cycle.casts !== 0) return hits;
            return [
              ...(cycle.additional ? hits : []),
              ...cycle.hits,
              ...((count + 1) % 6 === 0 ? (cycle.sixthCast ?? []) : []),
            ];
          }
        : baseHits
          ? hits
          : undefined,
    onStart: hasStart
      ? (combat, actor) => {
          action.onStart?.(combat, actor);
          if (buff && buff.hitNumber === undefined)
            applySkillBuff(combat, actor, name, buff);
          start?.(combat, actor);
          if (cycle || summons) {
            const key = `${actor.id}/${name}`;
            combat.setResource(key, combat.resource(key) + 1);
          }
        }
      : action.onStart,
    onEnd:
      name === "もふもふ光線"
        ? (combat, actor) => combat.removeBuff(name, actor.id)
        : action.onEnd,
  };
}
export function buildCatalogKiboSkills(
  gameId: string,
  existingSkills: ReadonlyMap<string, Action>,
): Omit<Kibo, "actor" | "elements"> {
  const definition = battleSkillsByGameId[gameId];
  const special = withEffects(definition.special);
  const skills = definition.skills.map((name) => {
    const skill = existingSkills.get(name) ?? catalogNormalSkills.get(name);
    if (!skill) throw new RangeError(name);
    return {
      ...withEffects(skill),
      sharedCooldown: definition.sharedCooldown ? kiboSkillCooldown : undefined,
    };
  });
  return {
    special,
    skills,
    jointAttack: definition.jointAttack,
    planSupport: (_combat, member) => ({
      special:
        member.kibo.special.hits ||
        member.kibo.special.grantsMarks ||
        member.kibo.special.onStart ||
        member.kibo.special.onEnd
          ? "whenActive"
          : undefined,
      triggerSkill:
        !!member.kibo.actor.onDamage ||
        skills.some((action) => skillBuffs[action.name]?.target === "party"),
    }),
  };
}
