import {
  type Actor,
  type Bonuses,
  type DamageElement,
  type Enemy,
  elementNames,
} from "./types.ts";

export type DamageBonuses = Bonuses & {
  temporaryAttackRate?: number;
  temporaryFlatAttack?: number;
  temporaryExStrength?: number;
};

type DefenseStats = { base: number; rate: number };

export type DamageInput = {
  actor: Actor;
  bonuses: DamageBonuses;
  multiplier: number;
} & (
  | { kind: "true" }
  | {
      kind: "normal" | "ex";
      enemy: Enemy;
      element: DamageElement;
      defense?: DefenseStats;
    }
);

type DamageModifiers = {
  breakMultiplier: number;
  pursuitStacks: number;
};
export type DamageCalculation = DamageInput & DamageModifiers;

export type DamageFactor = {
  label: string;
  value: number;
  expression?: string;
};
type DamageFormula = {
  format: (value: number) => string;
  factors: DamageFactor[];
};

export function attackPower(actor: Actor, bonuses: DamageBonuses): number {
  const attack =
    actor.baseAttack * (1 + (bonuses.attackRate ?? 0)) +
    (actor.flatAttack ?? 0) +
    (bonuses.flatAttack ?? 0);
  return (
    attack * (1 + (bonuses.temporaryAttackRate ?? 0)) +
    (bonuses.temporaryFlatAttack ?? 0)
  );
}

export function defensePower({ base, rate }: DefenseStats): number {
  return base * (1 + rate);
}

function exStrength(actor: Actor, bonuses: DamageBonuses): number {
  return (
    ((actor.baseExStrength ?? 0) + (bonuses.exStrength ?? 0)) *
      (1 + (bonuses.exStrengthRate ?? 0)) +
    (bonuses.temporaryExStrength ?? 0)
  );
}

/** @see [Damage coefficients](../../docs/specs/mechanics.md#ダメージ計算の係数) */
export function calculateDamage(
  input: DamageInput & Partial<DamageModifiers>,
  formula?: DamageFormula,
): number {
  const {
    actor,
    bonuses,
    multiplier,
    kind,
    breakMultiplier = 1,
    pursuitStacks = 0,
  } = input;
  const defense = kind === "true" ? undefined : input.defense;
  const power = defense ? defensePower(defense) : attackPower(actor, bonuses);
  const strength = exStrength(actor, bonuses);
  const strengthMultiplier =
    kind === "ex" ? Math.max(1, 1 + strength / 100) : 1 + strength / 4_000;

  if (formula) {
    const { format: n, factors } = formula;
    factors.push(
      {
        label: defense ? "防御力" : "攻撃力",
        value: power,
        expression: defense
          ? `基準の防御力 ${n(defense.base)} × (1 + 防御力増加 ${n(defense.rate)})`
          : `(基礎攻撃力 ${n(actor.baseAttack)} × (1 + 攻撃力増加 ${n(bonuses.attackRate ?? 0)}) + 固定攻撃力 ${n(actor.flatAttack ?? 0)} + 固定攻撃力加算 ${n(bonuses.flatAttack ?? 0)}) × (1 + 戦闘中の攻撃力増加 ${n(bonuses.temporaryAttackRate ?? 0)}) + 戦闘中の固定攻撃力 ${n(bonuses.temporaryFlatAttack ?? 0)}`,
      },
      { label: "スキル倍率", value: multiplier },
    );
  }

  let damage = power * multiplier;
  if (kind !== "true") {
    const { enemy, element } = input;
    const defenseReduction = bonuses.defenseReduction ?? 0;
    const defensePenetration = bonuses.defensePenetration ?? 0;
    const enemyDefense =
      enemy.defense *
      Math.max(0, 1 - defenseReduction) *
      Math.max(0, 1 - defensePenetration);
    const defenseConstant = 500 + 5 * actor.level;
    const defenseMultiplier =
      defenseConstant / (defenseConstant + enemyDefense);
    const levelMultiplier = levelReduction(actor, enemy);
    const affinity = enemy.affinity?.[element] ?? 1;
    const elementDamageBonus = bonuses.elementDamageBonus ?? 0;
    const elementDamageTaken = bonuses.elementDamageTaken ?? 0;
    const elementMultiplier = 1 + (elementDamageBonus + elementDamageTaken);
    const damageBonus = bonuses.damageBonus ?? 0;
    const damageTaken = bonuses.damageTaken ?? 0;
    const exDamageBonus = kind === "ex" ? (bonuses.exDamageBonus ?? 0) : 0;
    const damageMultiplier = 1 + (damageBonus + damageTaken + exDamageBonus);
    const criticalRate =
      (kind === "ex" ? bonuses.exCriticalRate : bonuses.criticalRate) ?? 0;
    const criticalDamage =
      kind === "ex" ? 2 : 1.5 + (bonuses.criticalDamageBonus ?? 0);
    const criticalMultiplier =
      1 + Math.min(1, Math.max(0, criticalRate)) * (criticalDamage - 1);

    if (formula) {
      const { format: n, factors } = formula;
      const level = `(500 + 5 × 攻撃側Lv. ${n(actor.level)})`;
      factors.push(
        {
          label: "防御補正",
          value: defenseMultiplier,
          expression: `${level} ÷ (${level} + 敵の防御力 ${n(enemy.defense)} × max(0, 1 − 防御力低下 ${n(defenseReduction)}) × max(0, 1 − 防御貫通 ${n(defensePenetration)}))`,
        },
        {
          label: "レベル補正",
          value: levelMultiplier,
          expression: `0.96 ^ max(0, 敵Lv. ${n(enemy.level)} − 攻撃側Lv. ${n(actor.level)})`,
        },
        { label: `属性相性（${elementNames[element]}）`, value: affinity },
        {
          label: "属性ダメージ補正",
          value: elementMultiplier,
          expression: `1 + (属性ダメージ増加 ${n(elementDamageBonus)} + 属性被ダメージ増加 ${n(elementDamageTaken)})`,
        },
        {
          label: "ダメージ補正",
          value: damageMultiplier,
          expression: `1 + (与ダメージ増加 ${n(damageBonus)} + 被ダメージ増加 ${n(damageTaken)}${kind === "ex" ? ` + EXダメージ増加 ${n(exDamageBonus)}` : ""})`,
        },
        {
          label: "EX強度補正",
          value: strengthMultiplier,
          expression: strengthExpression(actor, bonuses, kind, n),
        },
        {
          label: "会心期待値補正",
          value: criticalMultiplier,
          expression: `1 + min(1, max(0, ${kind === "ex" ? "EX会心率" : "会心率"} ${n(criticalRate)})) × (${kind === "ex" ? "EX会心ダメージ倍率 2" : `(基準の会心ダメージ倍率 1.5 + 会心ダメージ増加 ${n(bonuses.criticalDamageBonus ?? 0)})`} − 1)`,
        },
      );
    }

    damage =
      damage *
      defenseMultiplier *
      levelMultiplier *
      affinity *
      elementMultiplier *
      damageMultiplier *
      strengthMultiplier *
      criticalMultiplier;
  } else {
    formula?.factors.push({
      label: "EX強度補正",
      value: strengthMultiplier,
      expression: strengthExpression(actor, bonuses, kind, formula.format),
    });
    damage *= strengthMultiplier;
  }

  /** @see [Pursuit bonus](../../docs/specs/mechanics.md#体勢と星極チャージ) */
  const pursuitMultiplier = 1 + 0.1 * pursuitStacks;
  formula?.factors.push(
    { label: "ブレイク補正", value: breakMultiplier },
    {
      label: "追い打ち補正",
      value: pursuitMultiplier,
      expression: `1 + 0.1 × 追い打ちスタック数 ${formula.format(pursuitStacks)}`,
    },
  );
  return damage * breakMultiplier * pursuitMultiplier;
}

function strengthExpression(
  actor: Actor,
  bonuses: DamageBonuses,
  kind: DamageInput["kind"],
  n: DamageFormula["format"],
): string {
  const strength = `((基礎EX強度 ${n(actor.baseExStrength ?? 0)} + EX強度加算 ${n(bonuses.exStrength ?? 0)}) × (1 + EX強度増加 ${n(bonuses.exStrengthRate ?? 0)}) + 戦闘中のEX強度加算 ${n(bonuses.temporaryExStrength ?? 0)})`;
  return kind === "ex"
    ? `max(1, 1 + ${strength} ÷ 100)`
    : `1 + ${strength} ÷ 4,000`;
}

export function trueDamage(
  actor: Actor,
  bonuses: DamageBonuses,
  multiplier: number,
): number {
  return calculateDamage({ actor, bonuses, multiplier, kind: "true" });
}

export function expectedDamage(
  actor: Actor,
  enemy: Enemy,
  bonuses: DamageBonuses,
  element: DamageElement,
  multiplier: number,
  overlimit = false,
): number {
  return calculateDamage({
    actor,
    enemy,
    bonuses,
    element,
    multiplier,
    kind: overlimit ? "ex" : "normal",
  });
}

/** @see [Damage coefficients](../../docs/specs/mechanics.md#ダメージ計算の係数) */
export function levelReduction(actor: Actor, enemy: Enemy): number {
  return 0.96 ** Math.max(0, enemy.level - actor.level);
}
