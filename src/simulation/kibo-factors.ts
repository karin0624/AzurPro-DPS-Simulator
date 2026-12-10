import { equipActor, type StatSource } from "./stats.ts";
import { second } from "./timing.ts";
import {
  type Actor,
  type Bonuses,
  combineEffects,
  type Effect,
  type Kibo,
  type PartyBuff,
  partyTarget,
} from "./types.ts";

type Factor = {
  stats?: StatSource;
  onBattleStart?: Effect;
  onDamage?: Effect;
  onSpecial?: Effect;
  onSkill?: Effect;
  onMarkGained?: Kibo["onMarkGained"];
  specialPartyBuff?: PartyBuff;
  skillCooldownEfficiency?: number;
};

function selfBuff(
  id: string,
  duration: number,
  bonuses: Bonuses,
  options?: Partial<PartyBuff>,
): Effect {
  return (combat, actor) =>
    combat.buff({ id, duration, bonuses, ...options, target: actor.id });
}

function partyBuffAtStart(
  id: string,
  duration: number,
  bonuses: Bonuses,
): Effect {
  return (combat, actor) =>
    combat.buff({
      id: `${actor.id}/${id}`,
      duration,
      bonuses,
      target: partyTarget,
    });
}

function supportExpert(
  id: string,
  exStrengthRate: number,
  exCriticalRate: number,
): Factor {
  return {
    specialPartyBuff: {
      id,
      duration: 10,
      bonuses: { exStrengthRate, exCriticalRate },
    },
  };
}

const luck: Effect = (combat, actor) => {
  const prefix = "幸運/";
  for (const buff of combat.activeBuffExpiries()) {
    if (buff.target !== actor.id || !buff.id.startsWith(prefix)) continue;
    const bonus = (buff.bonuses?.exStrengthRate ?? 0) * 0.7;
    combat.buff({
      id: buff.id,
      target: actor.id,
      duration: (buff.expiresAt - combat.battleTime) / second,
      bonuses: { exStrengthRate: bonus, criticalDamageBonus: bonus },
    });
  }
  let slot = 1;
  while (combat.hasBuff(prefix + slot, actor.id)) slot++;
  const bonus = 0.3 * 0.3;
  combat.buff({
    id: prefix + slot,
    duration: 10,
    target: actor.id,
    bonuses: { exStrengthRate: bonus, criticalDamageBonus: bonus },
  });
};

const factors: Readonly<Record<string, Factor>> = {
  抜け目ない: { stats: { bonuses: { defensePenetration: 0.21 } } },
  頭脳明晰: {
    onDamage: (combat) =>
      combat.buff({
        id: "頭脳明晰",
        target: partyTarget,
        duration: 10,
        bonuses: { elementDamageTaken: 0.15 },
      }),
  },
  奇想天外: {
    stats: { bonuses: { attackRate: 0.11 } },
    onSpecial: (combat, actor) => {
      const member = combat.members.find(({ kibo }) => kibo.actor === actor);
      for (const skill of member?.kibo.skills ?? []) {
        combat.reduceActionCooldown(actor, skill, Infinity);
      }
    },
  },
  力持ち: { stats: { bonuses: { attackRate: 0.1, exStrength: 170 } } },
  全能: { stats: { bonuses: { elementDamageBonus: 0.125 } } },
  焦燥: { skillCooldownEfficiency: 0.21 },
  迅速果断: { skillCooldownEfficiency: 0.1 },
  幸運: { onSpecial: luck, onSkill: luck },
  非凡: {
    stats: { hpRate: 0.03, bonuses: { criticalRate: 0.08, exStrength: 300 } },
  },
  "明朗・卓越": {
    onBattleStart: partyBuffAtStart("明朗・卓越", Infinity, {
      attackRate: 0.02,
      criticalRate: 0.02,
      criticalDamageBonus: 0.03,
    }),
  },
  "応援上手・卓越": supportExpert("応援上手・卓越", 0.05, 0.06),
  "応援上手・優良": supportExpert("応援上手・優良", 0.04, 0.04),
  "猛烈・優良": { onSpecial: selfBuff("猛烈・優良", 8, { attackRate: 0.15 }) },
  "猛烈・卓越": { onSpecial: selfBuff("猛烈・卓越", 8, { attackRate: 0.2 }) },
  "剛胆・優良": {
    onBattleStart: selfBuff(
      "剛胆・優良",
      Infinity,
      { criticalRate: 0.08, criticalDamageBonus: 0.17 },
      { category: "特殊スキル" },
    ),
  },
  "剛胆・卓越": {
    onBattleStart: selfBuff(
      "剛胆・卓越",
      Infinity,
      { criticalRate: 0.1, criticalDamageBonus: 0.227 },
      { category: "特殊スキル" },
    ),
  },
  "博愛・卓越": {
    onSpecial: (combat, actor) => combat.healParty(actor, "特殊スキル"),
  },
  "手際・卓越": {
    onBattleStart: selfBuff("手際・卓越", 15, {
      attackRate: 0.1,
      defenseRate: 0.1,
    }),
  },
  "快活・卓越": {
    onBattleStart: partyBuffAtStart("快活・卓越", 10, { criticalRate: 0.05 }),
  },
  "無私・卓越": {
    stats: { bonuses: { criticalRate: -0.02, exCriticalRate: -0.02 } },
    onBattleStart: partyBuffAtStart("無私・卓越", Infinity, {
      breakEfficiency: 0.06,
    }),
  },
  "愉快・卓越": {
    onBattleStart: selfBuff(
      "愉快・卓越",
      Infinity,
      { exDamageBonus: 1 },
      { duringBreak: true },
    ),
  },
  "闘志・卓越": {
    onDamage: selfBuff(
      "闘志・卓越",
      16,
      { attackRate: 0.008 },
      { maxStacks: 20 },
    ),
  },
  "行動派・卓越": {
    onDamage: (combat, actor) => {
      const id = `${actor.id}/行動派・卓越`;
      const count = (combat.resource(id) + 1) % 10;
      combat.setResource(id, count);
      if (count === 0)
        combat.buff({
          id: "行動派・卓越",
          duration: 8,
          target: actor.id,
          bonuses: { attackRate: 0.175 },
        });
    },
  },
  破竹の勢い: { stats: { bonuses: { defensePenetration: 0.17 } } },
  享楽主義: { stats: { defenseRate: -0.042, bonuses: { damageBonus: 0.25 } } },
  オーバーヒート: {
    stats: {
      bonuses: { criticalDamageBonus: 0.15 },
      elementBonuses: { fire: 0.1 },
    },
  },
  自然の友: { stats: { defenseRate: 0.1 } },
  純粋無垢: { stats: { elementBonuses: { water: 0.2 } } },
  威光: { stats: { bonuses: { damageBonus: 0.12, elementDamageBonus: 0.12 } } },
  超伝導体: { stats: { bonuses: { exStrength: 110 } } },
  自由奔放: {
    onBattleStart: (combat, actor) => {
      const partner = combat.members.find(({ kibo }) => kibo.actor === actor)
        ?.character.actor;
      for (const ally of [actor, partner]) {
        if (ally)
          combat.buff({
            id: "自由奔放",
            duration: Infinity,
            target: ally.id,
            elements: ["wind"],
            bonuses: { elementDamageBonus: 0.2 },
          });
      }
    },
  },
  烈日: {
    onBattleStart: (combat) => {
      combat.buff({
        id: "烈日",
        target: partyTarget,
        duration: Infinity,
        bonuses: { attackRate: 0.05, criticalRate: 0.05 },
      });
      combat.buff({
        id: "烈日/火",
        target: partyTarget,
        duration: Infinity,
        elements: ["fire"],
        bonuses: { elementDamageBonus: 0.05 },
      });
    },
  },
  あざとかわいい: {
    onSpecial: selfBuff(
      "あざとかわいい",
      30,
      { criticalRate: 0.038 },
      { maxStacks: 5 },
    ),
  },
  剛力無双: {
    onDamage: selfBuff(
      "剛力無双",
      10,
      { breakEfficiency: 0.03 },
      { maxStacks: 5 },
    ),
  },
  雷鳴の遣い: {
    onMarkGained: (combat, actor, element) => {
      if (element === "lightning")
        combat.buff({
          id: "雷鳴の遣い",
          duration: 16,
          target: actor.id,
          bonuses: { attackRate: 0.135 },
        });
    },
  },
  虎視眈々: {
    onBattleStart: selfBuff(
      "虎視眈々",
      Infinity,
      { damageBonus: 0.2 },
      { duringDamageOverTime: true },
    ),
  },
};

export function factorModel(name: string) {
  if (!Object.hasOwn(factors, name)) return undefined;
  const factor = factors[name];
  if (!factor.stats) return "effect";
  return Object.keys(factor).length > 1 ? "stats and effect" : "stats";
}

export function applyKiboFactors(
  kibo: Kibo,
  base: Actor,
  names: readonly string[],
  statBases?: { defense?: number; hp?: number },
): Kibo {
  const selected = names
    .filter((name) => Object.hasOwn(factors, name))
    .map((name) => factors[name]);
  const sources = statBases
    ? selected.flatMap(({ stats }) => (stats ? [stats] : []))
    : [];
  const actor = equipActor(base, sources);
  actor.defense = base.defense ?? base.baseDefense ?? 0;
  actor.maxHp = base.maxHp ?? base.baseHp ?? 0;
  for (const source of sources) {
    actor.defense =
      (actor.defense ?? 0) +
      (statBases?.defense ?? 0) * (source.defenseRate ?? 0);
    actor.maxHp =
      (actor.maxHp ?? 0) + (statBases?.hp ?? 0) * (source.hpRate ?? 0);
  }
  const equipped = { ...kibo, actor };
  for (const factor of selected) {
    equipped.onBattleStart = combineEffects(
      equipped.onBattleStart,
      factor.onBattleStart,
    );
    actor.onDamage = combineEffects(actor.onDamage, factor.onDamage);
    actor.onOverlimitDamage = combineEffects(
      actor.onOverlimitDamage,
      factor.onDamage,
    );
    equipped.onMarkGained = combineEffects(
      equipped.onMarkGained,
      factor.onMarkGained,
    );
    if (factor.onSpecial)
      equipped.special = {
        ...equipped.special,
        onStart: combineEffects(equipped.special.onStart, factor.onSpecial),
      };
    const { specialPartyBuff } = factor;
    if (specialPartyBuff) {
      const { partyBuffsOnStart } = equipped.special;
      equipped.special = {
        ...equipped.special,
        partyBuffsOnStart: (combat, source) => [
          ...(partyBuffsOnStart?.(combat, source) ?? []),
          specialPartyBuff,
        ],
      };
      const plan = equipped.planSupport;
      equipped.planSupport = (combat, member) => {
        const original = plan?.(combat, member);
        return {
          ...original,
          special: !combat.hasBuff(specialPartyBuff.id)
            ? "requestFieldTime"
            : original?.special === "requestFieldTime"
              ? "requestFieldTime"
              : undefined,
        };
      };
    }
    if (factor.onSkill || factor.skillCooldownEfficiency) {
      equipped.skills = equipped.skills.map((skill) => ({
        ...skill,
        cooldown:
          skill.cooldown === undefined
            ? undefined
            : skill.cooldown / (1 + (factor.skillCooldownEfficiency ?? 0)),
        onStart: combineEffects(skill.onStart, factor.onSkill),
      }));
    }
  }
  return equipped;
}
