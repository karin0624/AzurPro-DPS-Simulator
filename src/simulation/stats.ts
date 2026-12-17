import type { Actor, Bonuses } from "./types.ts";

export type StatSource = {
  baseAttack?: number;
  baseDefense?: number;
  baseHp?: number;
  baseExStrength?: number;
  breakValue?: number;
  flatAttack?: number;
  flatDefense?: number;
  flatHp?: number;
  defenseRate?: number;
  hpRate?: number;
  bonuses?: Bonuses;
  elementBonuses?: Actor["elementBonuses"];
  actionBonuses?: Actor["actionBonuses"];
};

export const maxAscensionStats = {
  baseAttack: 120,
  baseDefense: 30,
  baseHp: 600,
};
export const maxFavorabilityStats = { flatAttack: 18, flatHp: 110 };

export type TuningStats = Record<3 | 5, StatSource>;

export const fourStarTuningStats: TuningStats = {
  3: { baseAttack: 40, bonuses: { chargeRecovery: 0.04 } },
  5: { baseDefense: 50, baseHp: 600 },
};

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
  let baseDefense = base.baseDefense ?? 0;
  let baseHp = base.baseHp ?? 0;
  let baseExStrength = base.baseExStrength ?? 0;
  let breakValue = base.breakValue ?? 0;
  let flatAttack = base.flatAttack ?? 0;
  let flatDefense = 0;
  let flatHp = 0;
  let defenseRate = 0;
  let hpRate = 0;

  for (const source of sources) {
    baseAttack += source.baseAttack ?? 0;
    baseDefense += source.baseDefense ?? 0;
    baseHp += source.baseHp ?? 0;
    baseExStrength += source.baseExStrength ?? 0;
    breakValue += source.breakValue ?? 0;
    flatAttack += source.flatAttack ?? 0;
    flatDefense += source.flatDefense ?? 0;
    flatHp += source.flatHp ?? 0;
    defenseRate += source.defenseRate ?? 0;
    hpRate += source.hpRate ?? 0;
    addBonuses(bonuses, source.bonuses);
    addBonuses(elementBonuses, source.elementBonuses);
    addBonuses(actionBonuses, source.actionBonuses);
  }

  return {
    ...base,
    baseAttack,
    baseDefense,
    baseHp,
    baseExStrength,
    breakValue,
    defense: baseDefense * (1 + defenseRate) + flatDefense,
    flatAttack,
    maxHp: baseHp * (1 + hpRate) + flatHp,
    bonuses,
    elementBonuses,
    actionBonuses,
  };
}
