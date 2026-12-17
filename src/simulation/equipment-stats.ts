import { recommendedEquipment } from "./characters/equipment.ts";
import type { StatSource } from "./stats.ts";

type EquipmentPiece = {
  main: StatSource;
  affixes: Partial<Record<number, number>>;
};

/** @see [Equipment stats](../../docs/specs/mechanics.md#比較に使う条件) */
const legendaryEquipmentAtLevel15: Record<number, EquipmentPiece> = {
  1468611: {
    main: { bonuses: { attackRate: 0.3 }, elementBonuses: { wind: 0.36 } },
    affixes: { 1001: 1, 1007: 3, 1014: 4, 1015: 2 },
  },
  1460111: {
    main: { flatHp: 3150 },
    affixes: { 1004: 6, 1007: 4 },
  },
  1460211: {
    main: { flatDefense: 148 },
    affixes: { 1005: 3, 1008: 3, 1015: 4 },
  },
  1460511: {
    main: { bonuses: { attackRate: 0.3 }, elementBonuses: { wind: 0.36 } },
    affixes: { 1001: 2, 1008: 3, 1014: 2, 1024: 1 },
  },
  1460811: {
    main: { bonuses: { exStrength: 320 }, elementBonuses: { wind: 0.36 } },
    affixes: { 1005: 3, 1007: 3, 1024: 2 },
  },
  1469011: {
    main: { bonuses: { chargeRecovery: 0.3 }, elementBonuses: { wood: 0.36 } },
    affixes: { 1005: 3, 1006: 4, 1012: 3 },
  },
  1465911: {
    main: { flatHp: 3150 },
    affixes: { 1003: 3, 1005: 3, 1016: 2 },
  },
  1466011: {
    main: { flatDefense: 148 },
    affixes: { 1001: 1, 1003: 2, 1006: 3, 1013: 3, 1016: 2 },
  },
  1466211: {
    main: { elementBonuses: { wood: 0.36 } },
    affixes: { 1001: 2, 1003: 2, 1006: 3, 1012: 1, 1016: 2 },
  },
  1466511: {
    main: {
      bonuses: { cooldownReduction: 0.1 },
      elementBonuses: { wood: 0.36 },
    },
    affixes: { 1001: 3, 1003: 3, 1005: 4, 1012: 2 },
  },
  1469111: {
    main: { bonuses: { chargeRecovery: 0.3 }, elementBonuses: { light: 0.36 } },
    affixes: { 1001: 3, 1002: 3, 1008: 2, 1013: 3 },
  },
  1464911: {
    main: { flatHp: 3150 },
    affixes: { 1001: 2, 1003: 2, 1004: 2, 1006: 5 },
  },
  1465011: {
    main: { flatDefense: 148 },
    affixes: { 1001: 1, 1002: 3, 1003: 3, 1004: 2, 1006: 2 },
  },
  1465311: {
    main: { bonuses: { attackRate: 0.3 }, elementBonuses: { light: 0.36 } },
    affixes: { 1003: 1, 1004: 3, 1013: 3, 1014: 2 },
  },
  1465711: {
    main: { bonuses: { chargeRecovery: 0.3 }, elementBonuses: { light: 0.36 } },
    affixes: { 1001: 4, 1004: 3, 1014: 4 },
  },
  1468811: {
    main: { bonuses: { exStrength: 320 }, elementBonuses: { ice: 0.36 } },
    affixes: { 1007: 4, 1008: 3, 1020: 2 },
  },
  1465111: {
    main: { bonuses: { attackRate: 0.3 }, elementBonuses: { ice: 0.36 } },
    affixes: { 1002: 2, 1003: 2, 1004: 4, 1006: 2 },
  },
  1465511: {
    main: { bonuses: { chargeRecovery: 0.3 }, elementBonuses: { ice: 0.36 } },
    affixes: { 1001: 4, 1002: 2, 1004: 2, 1013: 3 },
  },
  1468111: {
    main: { bonuses: { attackRate: 0.3 }, elementBonuses: { fire: 0.36 } },
    affixes: { 1002: 4, 1009: 2, 1014: 4 },
  },
  1461711: {
    main: { flatHp: 3150 },
    affixes: { 1002: 3, 1004: 2, 1017: 3 },
  },
  1461811: {
    main: { flatDefense: 148 },
    affixes: { 1002: 3, 1006: 2, 1017: 3 },
  },
  1462111: {
    main: { bonuses: { attackRate: 0.3 }, elementBonuses: { fire: 0.36 } },
    affixes: { 1004: 2, 1010: 6, 1014: 2 },
  },
  1462411: {
    main: {
      bonuses: { criticalDamageBonus: 0.29 },
      elementBonuses: { fire: 0.36 },
    },
    affixes: { 1006: 2, 1009: 6, 1014: 4 },
  },
  1465211: {
    main: { bonuses: { attackRate: 0.3 }, elementBonuses: { fire: 0.36 } },
    affixes: { 1003: 1, 1004: 3, 1006: 3, 1013: 2 },
  },
  1465611: {
    main: { bonuses: { chargeRecovery: 0.3 }, elementBonuses: { fire: 0.36 } },
    affixes: { 1001: 3, 1004: 3, 1013: 4 },
  },
  1468411: {
    main: {
      bonuses: { chargeRecovery: 0.3 },
      elementBonuses: { lightning: 0.36 },
    },
    affixes: { 1001: 3, 1002: 4, 1009: 2 },
  },
  1460311: {
    main: { bonuses: { attackRate: 0.3 }, elementBonuses: { lightning: 0.36 } },
    affixes: { 1003: 1, 1004: 3, 1006: 3, 1013: 2 },
  },
  1460611: {
    main: {
      bonuses: { chargeRecovery: 0.3 },
      elementBonuses: { lightning: 0.36 },
    },
    affixes: { 1001: 3, 1004: 3, 1013: 4 },
  },
  1468711: {
    main: { bonuses: { chargeRecovery: 0.3 }, elementBonuses: { fire: 0.36 } },
    affixes: { 1002: 6, 1004: 2, 1007: 3, 1012: 1, 1015: 1 },
  },
  1468211: {
    main: { bonuses: { attackRate: 0.3 }, elementBonuses: { earth: 0.36 } },
    affixes: { 1002: 4, 1019: 3, 1020: 3 },
  },
  1462511: {
    main: { flatHp: 3150 },
    affixes: { 1002: 3, 1004: 3, 1019: 3 },
  },
  1462611: {
    main: { flatDefense: 148 },
    affixes: { 1002: 3, 1006: 3, 1019: 3 },
  },
  1462711: {
    main: {
      bonuses: { criticalDamageBonus: 0.29 },
      elementBonuses: { earth: 0.36 },
    },
    affixes: { 1004: 3, 1010: 5, 1019: 1 },
  },
  1463011: {
    main: { bonuses: { chargeRecovery: 0.3 }, elementBonuses: { earth: 0.36 } },
    affixes: { 1006: 3, 1010: 5, 1020: 3 },
  },
  1468311: {
    main: { bonuses: { attackRate: 0.3 }, elementBonuses: { water: 0.36 } },
    affixes: { 1005: 4, 1019: 3, 1020: 3 },
  },
  1464111: {
    main: { flatHp: 3150 },
    affixes: { 1001: 3, 1005: 3, 1009: 3 },
  },
  1464211: {
    main: { flatDefense: 148 },
    affixes: { 1005: 3, 1006: 3, 1009: 3 },
  },
  1464311: {
    main: { breakValue: 180, elementBonuses: { water: 0.36 } },
    affixes: { 1001: 4, 1002: 2, 1009: 2 },
  },
  1464611: {
    main: { bonuses: { chargeRecovery: 0.3 }, elementBonuses: { water: 0.36 } },
    affixes: { 1002: 4, 1006: 3, 1022: 3 },
  },
  1469211: {
    main: { bonuses: { chargeRecovery: 0.3 }, elementBonuses: { water: 0.36 } },
    affixes: { 1001: 3, 1004: 3, 1006: 2, 1016: 4 },
  },
  1466111: {
    main: { elementBonuses: { water: 0.36 } },
    affixes: { 1003: 1, 1004: 3, 1006: 5, 1013: 3 },
  },
  1466411: {
    main: {
      bonuses: { cooldownReduction: 0.1 },
      elementBonuses: { water: 0.36 },
    },
    affixes: { 1001: 2, 1005: 3, 1012: 3, 1016: 2 },
  },
  1467311: {
    main: { flatHp: 3150 },
    affixes: { 1003: 3, 1006: 2, 1016: 3 },
  },
  1467411: {
    main: { flatDefense: 148 },
    affixes: { 1001: 3, 1002: 2, 1006: 1, 1016: 3 },
  },
  1467611: {
    main: { defenseRate: 0.37, elementBonuses: { earth: 0.36 } },
    affixes: { 1001: 3, 1002: 4, 1012: 3, 1013: 2 },
  },
  1467811: {
    main: { bonuses: { chargeRecovery: 0.3 }, elementBonuses: { earth: 0.36 } },
    affixes: { 1003: 3, 1005: 3, 1006: 3, 1013: 4 },
  },
  1467911: {
    main: { bonuses: { attackRate: 0.3 }, elementBonuses: { light: 0.36 } },
    affixes: { 1009: 4, 1017: 2, 1022: 3 },
  },
  1461911: {
    main: { bonuses: { attackRate: 0.3 }, elementBonuses: { light: 0.36 } },
    affixes: { 1004: 2, 1010: 6, 1017: 2 },
  },
  1462211: {
    main: {
      bonuses: { criticalDamageBonus: 0.29 },
      elementBonuses: { light: 0.36 },
    },
    affixes: { 1006: 2, 1009: 6, 1022: 3 },
  },
  1463311: {
    main: { flatHp: 3150 },
    affixes: { 1001: 3, 1005: 4, 1009: 3 },
  },
  1463411: {
    main: { flatDefense: 148 },
    affixes: { 1005: 2, 1006: 4, 1009: 3 },
  },
  1463511: {
    main: { breakValue: 180, elementBonuses: { wind: 0.36 } },
    affixes: { 1001: 3, 1002: 2, 1009: 2, 1014: 2 },
  },
  1463811: {
    main: { bonuses: { attackRate: 0.3 }, elementBonuses: { wind: 0.36 } },
    affixes: { 1002: 4, 1014: 4 },
  },
  1463711: {
    main: { breakValue: 180, elementBonuses: { lightning: 0.36 } },
    affixes: { 1002: 2, 1009: 2, 1016: 5 },
  },
  1463911: {
    main: { bonuses: { attackRate: 0.3 }, elementBonuses: { lightning: 0.36 } },
    affixes: { 1001: 2, 1002: 4, 1016: 5 },
  },
  1466311: {
    main: { elementBonuses: { light: 0.36 } },
    affixes: { 1003: 5, 1005: 4, 1006: 2 },
  },
  1466611: {
    main: {
      bonuses: { cooldownReduction: 0.1 },
      elementBonuses: { light: 0.36 },
    },
    affixes: { 1005: 3, 1006: 5, 1016: 4 },
  },
  1469311: {
    main: {
      bonuses: { chargeRecovery: 0.3 },
      elementBonuses: { neutral: 0.36 },
    },
    affixes: { 1002: 6, 1004: 2, 1007: 3, 1012: 1, 1015: 1 },
  },
  1469411: {
    main: { bonuses: { attackRate: 0.3 }, elementBonuses: { neutral: 0.36 } },
    affixes: { 1002: 2, 1003: 2, 1004: 4, 1006: 2 },
  },
  1469511: {
    main: {
      bonuses: { chargeRecovery: 0.3 },
      elementBonuses: { neutral: 0.36 },
    },
    affixes: { 1001: 4, 1002: 2, 1004: 2, 1013: 3 },
  },
  1464411: {
    main: { breakValue: 180, elementBonuses: { earth: 0.36 } },
    affixes: { 1002: 2, 1006: 5, 1009: 2 },
  },
  1464711: {
    main: { bonuses: { chargeRecovery: 0.3 }, elementBonuses: { earth: 0.36 } },
    affixes: { 1002: 4, 1003: 3, 1022: 3 },
  },
  1468511: {
    main: { bonuses: { exStrength: 320 }, elementBonuses: { lightning: 0.36 } },
    affixes: { 1001: 3, 1007: 3, 1015: 4 },
  },
  1460911: {
    main: { flatHp: 3150 },
    affixes: { 1001: 3, 1004: 4, 1007: 3 },
  },
  1461011: {
    main: { flatDefense: 148 },
    affixes: { 1008: 4, 1012: 2, 1018: 3 },
  },
  1461111: {
    main: { bonuses: { exStrength: 320 }, elementBonuses: { lightning: 0.36 } },
    affixes: { 1008: 4, 1018: 4, 1023: 2 },
  },
  1461411: {
    main: {
      bonuses: { cooldownReduction: 0.1 },
      elementBonuses: { lightning: 0.36 },
    },
    affixes: { 1007: 4, 1008: 2, 1015: 2, 1023: 2 },
  },
  1461311: {
    main: { bonuses: { exStrength: 320 }, elementBonuses: { wind: 0.36 } },
    affixes: { 1008: 4, 1014: 4, 1015: 2 },
  },
  1461611: {
    main: {
      bonuses: { cooldownReduction: 0.1 },
      elementBonuses: { wind: 0.36 },
    },
    affixes: { 1007: 4, 1008: 2, 1014: 2, 1015: 2 },
  },
  1460411: {
    main: { bonuses: { attackRate: 0.3 }, elementBonuses: { fire: 0.36 } },
    affixes: { 1001: 6, 1008: 4, 1015: 2 },
  },
  1460711: {
    main: { bonuses: { exStrength: 320 }, elementBonuses: { fire: 0.36 } },
    affixes: { 1004: 2, 1005: 3, 1007: 2, 1020: 4 },
  },
  1465411: {
    main: { bonuses: { attackRate: 0.3 }, elementBonuses: { wind: 0.36 } },
    affixes: { 1002: 4, 1003: 1, 1004: 3, 1006: 4 },
  },
  1465811: {
    main: { bonuses: { chargeRecovery: 0.3 }, elementBonuses: { wind: 0.36 } },
    affixes: { 1001: 3, 1004: 3, 1013: 4 },
  },
  1468011: {
    main: { bonuses: { attackRate: 0.3 }, elementBonuses: { dark: 0.36 } },
    affixes: { 1002: 3, 1009: 2, 1017: 3, 1025: 1 },
  },
  1462011: {
    main: { bonuses: { attackRate: 0.3 }, elementBonuses: { dark: 0.36 } },
    affixes: { 1006: 2, 1010: 6, 1017: 1, 1025: 1 },
  },
  1462311: {
    main: {
      bonuses: { criticalDamageBonus: 0.29 },
      elementBonuses: { dark: 0.36 },
    },
    affixes: { 1002: 1, 1004: 2, 1009: 6, 1025: 1 },
  },
};

/** @see [Equipment affixes](../../docs/specs/mechanics.md#比較に使う条件) */
const affixStats: Partial<Record<number, Record<number, StatSource>>> = {
  1001: {
    3: { flatAttack: 70 },
    4: { flatAttack: 100 },
    6: { flatAttack: 190 },
    7: { flatAttack: 240 },
    8: { flatAttack: 300 },
    9: { flatAttack: 350 },
    10: { flatAttack: 390 },
  },
  1002: {
    3: { bonuses: { attackRate: 0.058 } },
    6: { bonuses: { attackRate: 0.15 } },
    7: { bonuses: { attackRate: 0.2 } },
    9: { bonuses: { attackRate: 0.29 } },
    10: { bonuses: { attackRate: 0.33 } },
    13: { bonuses: { attackRate: 0.38 } },
  },
  1003: {
    3: { flatDefense: 55 },
    6: { flatDefense: 150 },
    7: { flatDefense: 195 },
    10: { flatDefense: 305 },
  },
  1004: {
    4: { defenseRate: 0.17 },
    6: { defenseRate: 0.33 },
    10: { defenseRate: 0.68 },
    12: { defenseRate: 0.75 },
  },
  1005: {
    3: { flatHp: 550 },
    6: { flatHp: 1500 },
    10: { flatHp: 3050 },
  },
  1006: {
    4: { hpRate: 0.085 },
    6: { hpRate: 0.165 },
    7: { hpRate: 0.215 },
    8: { hpRate: 0.265 },
    9: { hpRate: 0.305 },
    10: { hpRate: 0.34 },
    11: { hpRate: 0.365 },
  },
  1007: {
    3: { bonuses: { exStrength: 50 } },
    4: { bonuses: { exStrength: 70 } },
    9: { bonuses: { exStrength: 245 } },
    10: { bonuses: { exStrength: 270 } },
  },
  1008: {
    2: { bonuses: { exCriticalRate: 0.0225 } },
    3: { bonuses: { exCriticalRate: 0.03 } },
    6: { bonuses: { exCriticalRate: 0.0825 } },
    7: { bonuses: { exCriticalRate: 0.105 } },
    10: { bonuses: { exCriticalRate: 0.17 } },
  },
  1009: {
    2: { bonuses: { criticalRate: 0.025 } },
    8: { bonuses: { criticalRate: 0.16 } },
    10: { bonuses: { criticalRate: 0.205 } },
  },
  1010: {
    6: { bonuses: { criticalDamageBonus: 0.2 } },
    10: { bonuses: { criticalDamageBonus: 0.41 } },
  },
  1012: {
    1: { bonuses: { resonanceCooldownReduction: 0.015 } },
    2: { bonuses: { resonanceCooldownReduction: 0.02 } },
    3: { bonuses: { resonanceCooldownReduction: 0.025 } },
    6: { bonuses: { resonanceCooldownReduction: 0.06 } },
  },
  1013: {
    3: { bonuses: { chargeRecovery: 0.05 } },
    4: { bonuses: { chargeRecovery: 0.07 } },
    6: { bonuses: { chargeRecovery: 0.12 } },
  },
  1014: {
    2: { actionBonuses: { 通常攻撃: 0.045, チャージ攻撃: 0.045 } },
    4: { actionBonuses: { 通常攻撃: 0.08, チャージ攻撃: 0.08 } },
    6: { actionBonuses: { 通常攻撃: 0.13, チャージ攻撃: 0.13 } },
    10: { actionBonuses: { 通常攻撃: 0.22, チャージ攻撃: 0.22 } },
  },
  1015: {
    1: { actionBonuses: { 星響スキル: 0.035, 星極スキル: 0.035 } },
    2: { actionBonuses: { 星響スキル: 0.045, 星極スキル: 0.045 } },
    6: { actionBonuses: { 星響スキル: 0.13, 星極スキル: 0.13 } },
    7: { actionBonuses: { 星響スキル: 0.16, 星極スキル: 0.16 } },
  },
  1016: {
    6: { hpRate: 0.09, bonuses: { attackRate: 0.175 } },
    8: { hpRate: 0.125, bonuses: { attackRate: 0.25 } },
    10: { hpRate: 0.15, bonuses: { attackRate: 0.3 } },
  },
  1017: {
    6: { flatDefense: 24, bonuses: { criticalDamageBonus: 0.22 } },
    10: { flatDefense: 40, bonuses: { criticalDamageBonus: 0.35 } },
  },
  1018: {
    3: { hpRate: -0.02, bonuses: { defensePenetration: 0.06 } },
    7: { hpRate: -0.04, bonuses: { defensePenetration: 0.16 } },
  },
  1019: {
    3: { defenseRate: -0.02, bonuses: { criticalRate: 0.04 } },
    10: { defenseRate: -0.055, bonuses: { criticalRate: 0.22 } },
  },
};

export const fixedEquipment = new Map(
  Object.entries(recommendedEquipment).map(([character, pieces]) => {
    const affixes: Partial<Record<number, number>> = {};
    const stats: StatSource[] = [];
    for (const id of pieces) {
      const piece = legendaryEquipmentAtLevel15[id];
      stats.push(piece.main);
      for (const [affix, rank] of Object.entries(piece.affixes)) {
        const key = Number(affix);
        affixes[key] = (affixes[key] ?? 0) + (rank ?? 0);
      }
    }
    for (const [affix, rank] of Object.entries(affixes)) {
      const bonus = equipmentAffixStats(Number(affix), rank ?? 0);
      if (bonus) stats.push(bonus);
    }
    return [character, { affixes, stats }];
  }),
);

export function equipmentAffixStats(id: number, rank: number) {
  return affixStats[id]?.[rank];
}
