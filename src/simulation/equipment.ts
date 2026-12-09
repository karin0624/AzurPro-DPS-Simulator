import { animaHealingPhases, supportPhases } from "./anima.ts";
import { type Combat, lightOverlimitCooldown, second } from "./combat.ts";
import { actionHits, actionHitsAfterEnd } from "./hits.ts";
import {
  type Action,
  type Actor,
  type Bonuses,
  elements,
  partyTarget,
  type SupportEffect,
} from "./types.ts";

type Equipment = { name: string; summary: string; bonus?: Bonuses };

const definitions = {
  "ozora-no-shirabe": {
    name: "大空の調べ",
    summary: "刻印消費で自身のEXダメージアップ",
    bonus: { exStrength: 120 },
  },
  "seigetsu-no-waon": {
    name: "星月の和音",
    summary: "登場時にEX強度アップ・EX命中で防御貫通",
    bonus: { exCriticalRate: 0.08 },
  },
  "hijin-no-hasei": {
    name: "秘刃の破勢",
    summary: "会心ダメージを与えるたびに自身の会心ダメージアップ",
    bonus: { criticalRate: 0.08 },
  },
  "hanpuku-no-gakusho": {
    name: "反復の楽章",
    summary: "登場時とブレイク中の命中で自身の攻撃力アップ",
    bonus: { attackRate: 0.1 },
  },
  "tabiji-no-renma": {
    name: "旅路の錬磨",
    summary: "星響スキルで味方の属性ダメージアップ",
    bonus: { attackRate: 0.1 },
  },
  "hajin-no-yushi": {
    name: "破陣の勇志",
    summary: "星極スキルで味方のEXダメージアップ",
    bonus: { exStrength: 120 },
  },
  hokosudaki: {
    name: "鋒砕き",
    summary: "通常・チャージ攻撃で味方の与ダメージアップ",
    bonus: { breakEfficiency: 0.15 },
  },
  "suki-o-tsuku-kage": {
    name: "隙をつく影",
    summary: "星響スキル・チャージ攻撃の命中で敵の体勢破壊効率アップ",
    bonus: { breakEfficiency: 0.15 },
  },
  "jihi-no-hikari": {
    name: "慈悲の光",
    summary: "回復を受けた味方の攻撃力アップ",
  },
  "hanpuku-no-kanade": {
    name: "反復の奏で",
    summary: "星響スキルで味方の星極チャージ回復速度アップ",
    bonus: { chargeRecovery: 0.1 },
  },
} satisfies Record<string, Equipment>;

export type EquipmentId = keyof typeof definitions;
export const equipmentOptions: Record<EquipmentId, Equipment> = definitions;

export function equipmentEntrySupportEffects(
  combat: Combat,
  actor: Actor,
): readonly SupportEffect[] {
  const equipment = combat.equipmentFor(actor);
  const effects: SupportEffect[] = [];
  const entryCriticalRate = [0, 0.035, 0.05, 0.07, 0.09, 0.1, 0.11][
    combat.equipmentAffixRank(actor, 1022) ?? 0
  ];
  if (entryCriticalRate) {
    effects.push({
      target: "self",
      buff: {
        id: "1022",
        duration: 15,
        bonuses: {
          criticalRate: entryCriticalRate,
          criticalDamageBonus: entryCriticalRate * 2,
        },
      },
    });
  }
  if (equipment === "seigetsu-no-waon") {
    effects.push({
      target: "self",
      buff: { id: equipment, duration: 30, bonuses: { exStrengthRate: 0.16 } },
    });
  }
  if (equipment === "hanpuku-no-gakusho") {
    effects.push({
      target: "self",
      buff: { id: equipment, duration: 30, bonuses: { attackRate: 0.12 } },
    });
  }
  return effects;
}

export function equipmentCastSupportEffects(
  combat: Combat,
  actor: Actor,
  category: Action["category"],
): SupportEffect[] {
  const effects: SupportEffect[] = [];
  if (
    category === "チャージ攻撃" &&
    combat.equipmentAffixRank(actor, 1024) === 3
  ) {
    effects.push(
      {
        target: "self",
        buff: {
          id: "EX・重鋒",
          duration: 15,
          maxStacks: 4,
          bonuses: { exStrength: 55 },
        },
      },
      {
        target: "self",
        requiresBuff: { id: "EX・重鋒", target: "self", stacks: 4 },
        buff: {
          id: "EX・重鋒 会心",
          duration: 15,
          bonuses: { exCriticalRate: 0.1 },
        },
      },
    );
  }

  const equipment = combat.equipmentFor(actor);
  if (equipment === "hajin-no-yushi" && category === "星極スキル") {
    effects.push({
      buff: {
        id: equipment,
        duration: 30,
        directOnly: true,
        bonuses: { exDamageBonus: 0.2 },
      },
    });
  }
  if (equipment === "tabiji-no-renma" && category === "星響スキル") {
    effects.push({
      buff: {
        id: equipment,
        duration: 30,
        bonuses: { elementDamageBonus: 0.25 },
      },
    });
  }
  if (equipment === "hanpuku-no-kanade" && category === "星響スキル") {
    effects.push({
      buff: { id: equipment, duration: 30, bonuses: { chargeRecovery: 0.2 } },
    });
  }
  if (
    equipment === "hokosudaki" &&
    (category === "通常攻撃" || category === "チャージ攻撃")
  ) {
    effects.push({
      buff: {
        id: equipment,
        duration: 30,
        maxStacks: 6,
        bonuses: { damageBonus: 0.025 },
      },
    });
  }
  return effects;
}

function equipmentCriticalEffect(
  equipment: EquipmentId | undefined,
): SupportEffect | undefined {
  if (equipment === "hijin-no-hasei")
    return {
      target: "self",
      criticalHit: true,
      buff: {
        id: equipment,
        duration: 15,
        maxStacks: 10,
        bonuses: { criticalDamageBonus: 0.035 },
      },
    };
}

function equipmentHitEffects(
  combat: Combat,
  actor: Actor,
  category: Action["category"],
): SupportEffect[] {
  const effects: SupportEffect[] = [];
  if ((combat.equipmentAffixRank(actor, 1001) ?? 0) >= 10) {
    effects.push({
      target: "self",
      buff: {
        id: "累勢",
        duration: 15,
        maxStacks: 10,
        bonuses: { damageBonus: 0.012 },
      },
    });
  }
  const equipment = combat.equipmentFor(actor);
  if (equipment === "hanpuku-no-gakusho") {
    effects.push({
      target: "self",
      requiresBreak: true,
      buff: {
        id: `${equipment} ブレイク`,
        duration: 15,
        bonuses: { attackRate: 0.08 },
      },
    });
  }
  if (
    equipment === "suki-o-tsuku-kage" &&
    (category === "星響スキル" || category === "チャージ攻撃")
  ) {
    effects.push({
      buff: { id: equipment, duration: 30, bonuses: { breakTaken: 0.35 } },
    });
  }
  return effects;
}

function equipmentOverlimitEffects(
  combat: Combat,
  actor: Actor,
  equipment: EquipmentId | undefined,
): SupportEffect[] {
  const effects: SupportEffect[] = [];
  if (combat.equipmentAffixRank(actor, 1007) === 10)
    effects.push({
      target: "self",
      buff: { id: "EX強度", duration: 15, bonuses: { exCriticalRate: 0.1 } },
    });
  if (equipment === "seigetsu-no-waon")
    effects.push({
      target: "self",
      buff: {
        id: `${equipment} 防御貫通`,
        duration: 15,
        bonuses: { defensePenetration: 0.08 },
      },
    });
  return effects;
}

function equipmentConsumeMarkEffect(
  equipment: EquipmentId | undefined,
): SupportEffect | undefined {
  if (equipment === "ozora-no-shirabe")
    return {
      target: "self",
      buff: {
        id: equipment,
        duration: 15,
        maxStacks: 3,
        directOnly: true,
        bonuses: { exDamageBonus: 0.08 },
      },
    };
}

function equipmentHealEffect(
  equipment: EquipmentId | undefined,
): SupportEffect | undefined {
  if (equipment === "jihi-no-hikari")
    return {
      buff: { id: equipment, duration: 30, bonuses: { attackRate: 0.15 } },
    };
}

export function equipmentSupportEffects(
  combat: Combat,
  actor: Actor,
  action: Action,
  starflash?: "entry" | "exit",
  hits = actionHits(combat, actor, action),
  afterEnd = actionHitsAfterEnd(combat, actor, action),
): readonly SupportEffect[] {
  const equipment = combat.equipmentFor(actor);
  const effects = equipmentCastSupportEffects(combat, actor, action.category);
  const critical = equipmentCriticalEffect(equipment);
  const hitEffects = equipmentHitEffects(combat, actor, action.category);
  const overlimit = equipmentOverlimitEffects(combat, actor, equipment);
  const consume = equipmentConsumeMarkEffect(equipment);
  const healingEffect = equipmentHealEffect(equipment);
  const heal = healingEffect && {
    ...healingEffect,
    targets: combat.members.map(({ character }) => character.actor.id),
  };
  if (!critical && !hitEffects.length && !overlimit.length && !consume && !heal)
    return effects;
  const end = combat.motionDuration(actor, action, hits);
  if (heal) {
    const phases = supportPhases(action.healsParty, combat, actor);
    for (const at of [
      ...animaHealingPhases(combat, actor, action, starflash),
      ...phases,
    ])
      effects.push({ ...heal, at });
  }
  for (const [origin, group] of [
    [0, hits],
    [end, afterEnd],
  ] as const) {
    for (const hit of group) {
      const at =
        (Math.round(origin * second) + Math.round(hit.at * second)) / second;
      for (const effect of overlimit) {
        effects.push({
          ...effect,
          at,
          hit,
          markAlternatives: { light: 1 },
          requiresField: true,
          cooldown: lightOverlimitCooldown,
        });
        if (hit.consumes) effects.push({ ...effect, at, hit, consumes: true });
      }
      if (hit.consumes && (consume || critical)) {
        for (const element of elements) {
          if (typeof hit.consumes !== "function" && !hit.consumes[element])
            continue;
          for (const effect of [critical, consume])
            if (effect)
              effects.push({
                ...effect,
                at,
                hit,
                consumes: true,
                markAlternatives: { [element]: 1 },
              });
        }
      }
      if (critical && hit.multiplier > 0)
        effects.push({ ...critical, at, hit });
      for (const effect of hitEffects) effects.push({ ...effect, at, hit });
      if (heal)
        for (const phase of supportPhases(hit.healsParty, combat, actor))
          effects.push({ ...heal, at: phase === "hit" ? at : phase, hit });
    }
  }
  return effects;
}

function applyEquipmentEffect(
  combat: Combat,
  actor: Actor,
  { buff, target, requiresBuff, requiresBreak }: SupportEffect,
  stacks = 1,
): void {
  if (requiresBreak && !combat.isEnemyBroken) return;
  if (
    requiresBuff &&
    combat.buffStacks(requiresBuff.id, actor.id) < (requiresBuff.stacks ?? 1)
  )
    return;
  combat.buff(
    { ...buff, target: target === "self" ? actor.id : partyTarget },
    stacks,
  );
}

export function enterWithEquipment(combat: Combat, actor: Actor): void {
  for (const effect of equipmentEntrySupportEffects(combat, actor))
    applyEquipmentEffect(combat, actor, effect);
}

export function castEquipment(
  combat: Combat,
  actor: Actor,
  category: Action["category"],
): void {
  for (const effect of equipmentCastSupportEffects(combat, actor, category))
    applyEquipmentEffect(combat, actor, effect);
}

export function criticalHitWithEquipment(
  combat: Combat,
  actor: Actor,
  criticalRate: number,
): void {
  const effect = equipmentCriticalEffect(combat.equipmentFor(actor));
  if (effect && criticalRate > 0)
    applyEquipmentEffect(combat, actor, effect, Math.min(1, criticalRate));
}

export function hitWithEquipment(
  combat: Combat,
  actor: Actor,
  category: Action["category"],
): void {
  for (const effect of equipmentHitEffects(combat, actor, category))
    applyEquipmentEffect(combat, actor, effect);
}

export function overlimitWithEquipment(combat: Combat, actor: Actor): void {
  for (const effect of equipmentOverlimitEffects(
    combat,
    actor,
    combat.equipmentFor(actor),
  ))
    applyEquipmentEffect(combat, actor, effect);
}

export function consumeMarkWithEquipment(combat: Combat, actor: Actor): void {
  const effect = equipmentConsumeMarkEffect(combat.equipmentFor(actor));
  if (effect) applyEquipmentEffect(combat, actor, effect);
}

export function healWithEquipment(combat: Combat, actor: Actor): void {
  const effect = equipmentHealEffect(combat.equipmentFor(actor));
  if (!effect) return;
  for (const { character } of combat.members)
    combat.buff({ ...effect.buff, target: character.actor.id });
}
