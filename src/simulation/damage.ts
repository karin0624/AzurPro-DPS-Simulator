import type { Actor, Bonuses, Element, Enemy } from "./types.ts";

export function attackPower(actor: Actor, bonuses: Bonuses): number {
  return (
    actor.baseAttack * (1 + (bonuses.attackRate ?? 0)) +
    (actor.flatAttack ?? 0) +
    (bonuses.flatAttack ?? 0)
  );
}

function exStrength(bonuses: Bonuses): number {
  return (bonuses.exStrength ?? 0) * (1 + (bonuses.exStrengthRate ?? 0));
}

export function trueDamage(
  actor: Actor,
  bonuses: Bonuses,
  multiplier: number,
): number {
  return (
    attackPower(actor, bonuses) * multiplier * (1 + exStrength(bonuses) / 4_000)
  );
}

export function expectedDamage(
  actor: Actor,
  enemy: Enemy,
  bonuses: Bonuses,
  element: Element,
  multiplier: number,
  overlimit = false,
): number {
  const defense =
    enemy.defense *
    Math.max(0, 1 - (bonuses.defenseReduction ?? 0)) *
    Math.max(0, 1 - (bonuses.defensePenetration ?? 0));
  const defenseConstant = 500 + 5 * actor.level;
  const defenseMultiplier = defenseConstant / (defenseConstant + defense);
  const levelMultiplier = 0.96 ** Math.max(0, enemy.level - actor.level);
  const criticalRate = overlimit
    ? bonuses.exCriticalRate
    : bonuses.criticalRate;
  const criticalDamage = overlimit ? 2 : (bonuses.criticalDamage ?? 1.5);
  const criticalMultiplier =
    1 + Math.min(1, Math.max(0, criticalRate ?? 0)) * (criticalDamage - 1);
  const strength = exStrength(bonuses);
  const strengthMultiplier = overlimit
    ? Math.max(1, 1 + strength / 100)
    : 1 + strength / 4_000;
  const damageBonus =
    (bonuses.damageBonus ?? 0) + (overlimit ? (bonuses.exDamageBonus ?? 0) : 0);

  return (
    attackPower(actor, bonuses) *
    multiplier *
    defenseMultiplier *
    levelMultiplier *
    (enemy.affinity?.[element] ?? 1) *
    (1 + (bonuses.elementDamageBonus ?? 0) + (bonuses.damageTaken ?? 0)) *
    (1 + damageBonus) *
    strengthMultiplier *
    criticalMultiplier
  );
}
