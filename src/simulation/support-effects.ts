import { actorKey } from "./characters/identity.ts";
import type { Combat } from "./combat.ts";
import { type Actor, type Element, partyTarget } from "./types.ts";

export function markConsumptionBuff(
  combat: Combat,
  actor: Actor,
  element: Element,
  count: number,
) {
  if (element === "water" || element === "dark") {
    const effect = element === "water" ? "浸没" : "崩壊";
    return {
      id: `${effect}/${combat.resource(effect)}`,
      target: partyTarget,
      duration: 15,
      bonuses:
        element === "water"
          ? { defenseReduction: 0.005 * count }
          : { elementDamageTaken: 0.004 * count },
    };
  }
  if (element === "lightning")
    return {
      id: "雷嵐",
      target: actorKey(actor),
      duration: 15,
      bonuses: { defensePenetration: 0.003 * count },
    };
  if (element === "wood")
    return {
      id: "木のEX",
      target: partyTarget,
      duration: 15,
      /** @see [Wood mark assumption](../../docs/specs/mechanics.md#刻印の効果) */
      bonuses: { exStrengthRate: 0.03 * count },
    };
}
