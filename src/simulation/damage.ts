import type { Actor, Bonuses, DamageElement, Enemy } from "./types.ts";

export type DamageBonuses = Bonuses & {
  temporaryAttackRate?: number;
  temporaryFlatAttack?: number;
  temporaryExStrength?: number;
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

function exStrength(actor: Actor, bonuses: DamageBonuses): number {
  return (
    ((actor.baseExStrength ?? 0) + (bonuses.exStrength ?? 0)) *
      (1 + (bonuses.exStrengthRate ?? 0)) +
    (bonuses.temporaryExStrength ?? 0)
  );
}

export function trueDamage(
  actor: Actor,
  bonuses: DamageBonuses,
  multiplier: number,
): number {
  return (
    attackPower(actor, bonuses) *
    multiplier *
    (1 + exStrength(actor, bonuses) / 4_000)
  );
}

export function expectedDamage(
  actor: Actor,
  enemy: Enemy,
  bonuses: DamageBonuses,
  element: DamageElement,
  multiplier: number,
  overlimit = false,
  power = attackPower(actor, bonuses),
): number {
  const defense =
    enemy.defense *
    Math.max(0, 1 - (bonuses.defenseReduction ?? 0)) *
    Math.max(0, 1 - (bonuses.defensePenetration ?? 0));
  const defenseConstant = 500 + 5 * actor.level;
  const defenseMultiplier = defenseConstant / (defenseConstant + defense);
  const criticalRate = overlimit
    ? bonuses.exCriticalRate
    : bonuses.criticalRate;
  const criticalDamage = overlimit
    ? 2
    : 1.5 + (bonuses.criticalDamageBonus ?? 0);
  const criticalMultiplier =
    1 + Math.min(1, Math.max(0, criticalRate ?? 0)) * (criticalDamage - 1);
  const strength = exStrength(actor, bonuses);
  const strengthMultiplier = overlimit
    ? Math.max(1, 1 + strength / 100)
    : 1 + strength / 4_000;
  const damageBonus =
    (bonuses.damageBonus ?? 0) +
    (bonuses.damageTaken ?? 0) +
    (overlimit ? (bonuses.exDamageBonus ?? 0) : 0);
  const elementDamageBonus =
    (bonuses.elementDamageBonus ?? 0) + (bonuses.elementDamageTaken ?? 0);

  return (
    power *
    multiplier *
    defenseMultiplier *
    levelReduction(actor, enemy) *
    (enemy.affinity?.[element] ?? 1) *
    (1 + elementDamageBonus) *
    (1 + damageBonus) *
    strengthMultiplier *
    criticalMultiplier
  );
}

export function levelReduction(actor: Actor, enemy: Enemy): number {
  return 0.96 ** Math.max(0, enemy.level - actor.level);
}
