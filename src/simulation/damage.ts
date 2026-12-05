import type { Actor, Bonuses, Element, Enemy } from "./types.ts";

export function expectedDamage(
  actor: Actor,
  enemy: Enemy,
  bonuses: Bonuses,
  element: Element,
  multiplier: number,
  overlimit = false,
): number {
  const attack =
    actor.baseAttack * (1 + (bonuses.attackRate ?? 0)) +
    (actor.flatAttack ?? 0);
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
  const exStrength =
    (bonuses.exStrength ?? 0) * (1 + (bonuses.exStrengthRate ?? 0));
  const exMultiplier = overlimit
    ? (1 + exStrength / 100) * (1 + (bonuses.exDamageBonus ?? 0))
    : 1;

  return (
    attack *
    multiplier *
    defenseMultiplier *
    levelMultiplier *
    (enemy.affinity?.[element] ?? 1) *
    (1 + (bonuses.elementDamageBonus ?? 0) + (bonuses.damageTaken ?? 0)) *
    (1 + (bonuses.damageBonus ?? 0)) *
    (1 + exStrength / 4_000) *
    exMultiplier *
    criticalMultiplier
  );
}
