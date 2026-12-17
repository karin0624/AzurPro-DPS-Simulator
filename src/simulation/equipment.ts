import { actorKey } from "./characters/identity.ts";
import type { Combat } from "./combat.ts";
import {
  type Action,
  type Actor,
  type Bonuses,
  type PartyBuff,
  partyTarget,
} from "./types.ts";

export const hanpukuChargeRecovery = 0.2;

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

type EquipmentEffect = {
  buff: PartyBuff;
  target?: "self";
  requiresBuff?: { id: string; stacks: number };
  requiresBreak?: boolean;
};

export type EquipmentId = keyof typeof definitions;
export const equipmentOptions: Record<EquipmentId, Equipment> = definitions;

function equipmentEntryEffects(
  combat: Combat,
  actor: Actor,
): readonly EquipmentEffect[] {
  const equipment = combat.equipmentFor(actor);
  const effects: EquipmentEffect[] = [];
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
  /** @see [Equipment affixes](../../docs/specs/mechanics.md#比較に使う条件) */
  if (combat.equipmentAffixRank(actor, 1023) === 4) {
    effects.push({
      target: "self",
      buff: {
        id: "1023",
        duration: 15,
        bonuses: { exStrength: 150, exCriticalRate: 0.07 },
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

function equipmentCastEffects(
  combat: Combat,
  actor: Actor,
  category: Action["category"],
): EquipmentEffect[] {
  const effects: EquipmentEffect[] = [];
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
        requiresBuff: { id: "EX・重鋒", stacks: 4 },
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
      buff: {
        id: equipment,
        duration: 30,
        bonuses: { chargeRecovery: hanpukuChargeRecovery },
      },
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

/** @see [Equipment affixes](../../docs/specs/mechanics.md#比較に使う条件) */
function equipmentCriticalEffects(
  combat: Combat,
  actor: Actor,
  category: Action["category"],
): EquipmentEffect[] {
  const effects: EquipmentEffect[] = [];
  const equipment = combat.equipmentFor(actor);
  if (equipment === "hijin-no-hasei") {
    effects.push({
      target: "self",
      buff: {
        id: equipment,
        duration: 15,
        maxStacks: 10,
        bonuses: { criticalDamageBonus: 0.035 },
      },
    });
  }
  if (category === "通常攻撃" && combat.equipmentAffixRank(actor, 1025) === 3) {
    effects.push({
      target: "self",
      buff: {
        id: "1025",
        duration: 15,
        maxStacks: 5,
        bonuses: { attackRate: 0.03, criticalDamageBonus: 0.05 },
      },
    });
  }
  return effects;
}

function equipmentHitEffects(
  combat: Combat,
  actor: Actor,
  category: Action["category"],
): EquipmentEffect[] {
  const effects: EquipmentEffect[] = [];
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
): EquipmentEffect[] {
  const effects: EquipmentEffect[] = [];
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
): EquipmentEffect | undefined {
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

function applyEquipmentEffect(
  combat: Combat,
  actor: Actor,
  { buff, target, requiresBuff, requiresBreak }: EquipmentEffect,
  stacks = 1,
): void {
  if (requiresBreak && !combat.isEnemyBroken) return;
  if (
    requiresBuff &&
    combat.buffStacks(requiresBuff.id, actorKey(actor)) < requiresBuff.stacks
  )
    return;
  combat.buff(
    { ...buff, target: target === "self" ? actorKey(actor) : partyTarget },
    stacks,
  );
}

export function enterWithEquipment(combat: Combat, actor: Actor): void {
  for (const effect of equipmentEntryEffects(combat, actor))
    applyEquipmentEffect(combat, actor, effect);
}

export function castEquipment(
  combat: Combat,
  actor: Actor,
  category: Action["category"],
): void {
  for (const effect of equipmentCastEffects(combat, actor, category))
    applyEquipmentEffect(combat, actor, effect);
}

export function criticalHitWithEquipment(
  combat: Combat,
  actor: Actor,
  criticalRate: number,
  category: Action["category"],
): void {
  if (criticalRate <= 0) return;
  for (const effect of equipmentCriticalEffects(combat, actor, category))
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

export function healWithEquipment(
  combat: Combat,
  actor: Actor,
  recipient?: Actor,
): void {
  const equipment = combat.equipmentFor(actor);
  if (equipment !== "jihi-no-hikari") return;
  for (const { character } of combat.members) {
    if (recipient && character.actor !== recipient) continue;
    combat.buff({
      id: equipment,
      target: actorKey(character.actor),
      duration: 30,
      bonuses: { attackRate: 0.15 },
    });
  }
}
