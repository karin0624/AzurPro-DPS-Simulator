import type { Combat } from "./combat.ts";
import { type Action, type Actor, type Bonuses, partyTarget } from "./types.ts";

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

export function enterWithEquipment(
  combat: Combat,
  actor: Actor,
  equipment: EquipmentId,
): void {
  const entryCriticalRate = [0, 0.035, 0.05, 0.07, 0.09, 0.1, 0.11][
    combat.equipmentAffixRank(actor, 1022) ?? 0
  ];
  if (entryCriticalRate) {
    combat.buff({
      id: "1022",
      target: actor.id,
      duration: 15,
      bonuses: {
        criticalRate: entryCriticalRate,
        criticalDamageBonus: entryCriticalRate * 2,
      },
    });
  }
  if (equipment === "seigetsu-no-waon") {
    combat.buff({
      id: equipment,
      target: actor.id,
      duration: 30,
      bonuses: { exStrengthRate: 0.16 },
    });
  }
  if (equipment === "hanpuku-no-gakusho") {
    combat.buff({
      id: equipment,
      target: actor.id,
      duration: 30,
      bonuses: { attackRate: 0.12 },
    });
  }
}

export function castEquipment(
  combat: Combat,
  actor: Actor,
  category: Action["category"],
): void {
  const equipment = combat.equipmentFor(actor);
  if (
    category === "チャージ攻撃" &&
    combat.equipmentAffixRank(actor, 1024) === 3
  ) {
    const stacks = combat.buff({
      id: "EX・重鋒",
      target: actor.id,
      duration: 15,
      maxStacks: 4,
      bonuses: { exStrength: 55 },
    });
    if (stacks === 4) {
      combat.buff({
        id: "EX・重鋒 会心",
        target: actor.id,
        duration: 15,
        bonuses: { exCriticalRate: 0.1 },
      });
    }
  }
  if (equipment === "hajin-no-yushi" && category === "星極スキル") {
    combat.buff({
      id: equipment,
      target: partyTarget,
      duration: 30,
      directOnly: true,
      bonuses: { exDamageBonus: 0.2 },
    });
  }
  if (equipment === "tabiji-no-renma" && category === "星響スキル") {
    combat.buff({
      id: equipment,
      target: partyTarget,
      duration: 30,
      bonuses: { elementDamageBonus: 0.25 },
    });
  }
  if (equipment === "hanpuku-no-kanade" && category === "星響スキル") {
    combat.buff({
      id: equipment,
      target: partyTarget,
      duration: 30,
      bonuses: { chargeRecovery: 0.2 },
    });
  }
  if (
    equipment === "hokosudaki" &&
    (category === "通常攻撃" || category === "チャージ攻撃")
  ) {
    combat.buff({
      id: equipment,
      target: partyTarget,
      duration: 30,
      maxStacks: 6,
      bonuses: { damageBonus: 0.025 },
    });
  }
}

export function criticalHitWithEquipment(
  combat: Combat,
  actor: Actor,
  criticalRate: number,
): void {
  const equipment = combat.equipmentFor(actor);
  if (equipment === "hijin-no-hasei" && criticalRate > 0) {
    combat.buff(
      {
        id: equipment,
        target: actor.id,
        duration: 15,
        maxStacks: 10,
        bonuses: { criticalDamageBonus: 0.035 },
      },
      Math.min(1, criticalRate),
    );
  }
}

export function hitWithEquipment(
  combat: Combat,
  actor: Actor,
  category: Action["category"],
): void {
  if ((combat.equipmentAffixRank(actor, 1001) ?? 0) >= 10) {
    combat.buff({
      id: "累勢",
      target: actor.id,
      duration: 15,
      maxStacks: 10,
      bonuses: { damageBonus: 0.012 },
    });
  }
  const equipment = combat.equipmentFor(actor);
  if (equipment === "hanpuku-no-gakusho" && combat.isEnemyBroken) {
    combat.buff({
      id: `${equipment} ブレイク`,
      target: actor.id,
      duration: 15,
      bonuses: { attackRate: 0.08 },
    });
  }
  if (
    equipment === "suki-o-tsuku-kage" &&
    (category === "星響スキル" || category === "チャージ攻撃")
  ) {
    combat.buff({
      id: equipment,
      target: partyTarget,
      duration: 30,
      bonuses: { breakTaken: 0.35 },
    });
  }
}

export function overlimitWithEquipment(combat: Combat, actor: Actor): void {
  if (combat.equipmentAffixRank(actor, 1007) !== 10) return;
  combat.buff({
    id: "EX強度",
    target: actor.id,
    duration: 15,
    bonuses: { exCriticalRate: 0.1 },
  });
}
