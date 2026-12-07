import type { Actor, Bonuses } from "./types.ts";

export type StatSource = {
  baseAttack?: number;
  baseHp?: number;
  baseExStrength?: number;
  flatAttack?: number;
  flatHp?: number;
  hpRate?: number;
  bonuses?: Bonuses;
  elementBonuses?: Actor["elementBonuses"];
  actionBonuses?: Actor["actionBonuses"];
};

export const maxAscensionStats = { baseAttack: 120, baseHp: 600 };
export const maxFavorabilityStats = { flatAttack: 18, flatHp: 110 };

export function fourStarTuningStats(stage: number): StatSource {
  return {
    baseAttack: stage >= 3 ? 40 : 0,
    baseHp: stage >= 5 ? 600 : 0,
    bonuses: { chargeRecovery: stage >= 3 ? 0.04 : 0 },
  };
}

export function addBonuses<Key extends string>(
  total: Partial<Record<Key, number>>,
  source: Partial<Record<Key, number>> | undefined,
  stacks = 1,
): void {
  if (!source) return;
  for (const key of Object.keys(source) as Key[]) {
    total[key] = (total[key] ?? 0) + (source[key] ?? 0) * stacks;
  }
}

export function equipActor(base: Actor, sources: readonly StatSource[]): Actor {
  const bonuses = { ...base.bonuses };
  const elementBonuses = { ...base.elementBonuses };
  const actionBonuses = { ...base.actionBonuses };
  let baseAttack = base.baseAttack;
  let baseHp = base.baseHp ?? 0;
  let baseExStrength = base.baseExStrength ?? 0;
  let flatAttack = base.flatAttack ?? 0;
  let flatHp = 0;
  let hpRate = 0;

  for (const source of sources) {
    baseAttack += source.baseAttack ?? 0;
    baseHp += source.baseHp ?? 0;
    baseExStrength += source.baseExStrength ?? 0;
    flatAttack += source.flatAttack ?? 0;
    flatHp += source.flatHp ?? 0;
    hpRate += source.hpRate ?? 0;
    addBonuses(bonuses, source.bonuses);
    addBonuses(elementBonuses, source.elementBonuses);
    addBonuses(actionBonuses, source.actionBonuses);
  }

  return {
    ...base,
    baseAttack,
    baseHp,
    baseExStrength,
    flatAttack,
    maxHp: baseHp * (1 + hpRate) + flatHp,
    bonuses,
    elementBonuses,
    actionBonuses,
  };
}
