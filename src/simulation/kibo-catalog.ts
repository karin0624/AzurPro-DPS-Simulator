import data from "./kibo-catalog-data.json" with { type: "json" };
import type { Element } from "./types.ts";

export type KiboId = keyof typeof data.entries;
export type KiboFactorId = keyof typeof data.factors;

export type KiboCatalogEntry = {
  gameId: string;
  number: string;
  name: string;
  aliases: readonly string[];
  elements: readonly Element[];
  role: "攻撃" | "一撃" | "回復" | "支援";
  battleEffects: readonly string[];
  innate: KiboFactorId;
  shiny: KiboFactorId;
  shinyChoices: readonly KiboFactorId[];
  growth: {
    baseAttack: number;
    baseDefense: number;
    baseHp: number;
    baseExStrength: number;
    breakValue: number;
    criticalRate: number;
  };
  development: {
    flatAttack: number;
    flatDefense: number;
    flatHp: number;
    breakValue: number;
    criticalRate: number;
    exCriticalRate: number;
    exStrength: number;
  };
};

export const kiboCatalog = data.entries as Readonly<
  Record<KiboId, KiboCatalogEntry>
>;
export const kiboFactors = data.factors;
export const kiboBattleEffectCategories: Readonly<
  Record<string, readonly string[]>
> = data.effectCategories;
