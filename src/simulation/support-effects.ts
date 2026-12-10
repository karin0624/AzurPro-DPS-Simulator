import type { Combat, ObservedBuff, ObservedHit } from "./combat.ts";
import {
  type Action,
  type Actor,
  type Buff,
  type DamageElement,
  type Element,
  elements,
  partyTarget,
} from "./types.ts";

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
      target: actor.id,
      duration: 15,
      bonuses: { defensePenetration: 0.003 * count },
    };
  if (element === "wood")
    return {
      id: "木のEX",
      target: partyTarget,
      duration: 15,
      bonuses: { exStrengthRate: 0.03 * count },
    };
}

function affectsDamage(
  buff: Buff,
  {
    actor,
    hit,
    duringBreak,
    canDamageStance,
  }: Pick<ObservedHit, "actor" | "hit" | "duringBreak" | "canDamageStance">,
  element: DamageElement,
  category?: Action["category"],
  ex = false,
): boolean {
  if (buff.category && buff.category !== category) return false;
  if (buff.elements && !buff.elements.includes(element)) return false;
  if (buff.duringBreak && !duringBreak) return false;
  const {
    attackRate = 0,
    flatAttack = 0,
    defenseRate = 0,
    criticalRate = 0,
    criticalDamageBonus = 0,
    exCriticalRate = 0,
    exDamageBonus = 0,
    breakEfficiency = 0,
    breakTaken = 0,
    chargeRecovery: _chargeRecovery,
    cooldownReduction: _cooldownReduction,
    resonanceCooldownReduction: _resonanceCooldownReduction,
    ...damage
  } = buff.bonuses ?? {};
  const affectsStance =
    canDamageStance && (breakEfficiency > 0 || breakTaken > 0);
  if (!ex && hit.multiplier <= 0) return affectsStance;
  if (buff.onDamage && !ex && buff.target === actor.id) return true;
  if (Object.values(damage).some((bonus) => bonus > 0)) return true;
  if (ex)
    return (
      exCriticalRate > 0 ||
      exDamageBonus > 0 ||
      attackRate > 0 ||
      flatAttack > 0
    );
  return (
    (hit.scalesWithDefense
      ? defenseRate > 0
      : attackRate > 0 || flatAttack > 0) ||
    criticalRate > 0 ||
    (criticalDamageBonus > 0 && (actor.bonuses?.criticalRate ?? 0) > 0) ||
    affectsStance
  );
}

export function affectsHit(
  buff: Buff,
  observed: Pick<
    ObservedHit,
    | "actor"
    | "category"
    | "hit"
    | "consumed"
    | "duringBreak"
    | "canDamageStance"
  >,
): boolean {
  const { actor, category, hit, consumed } = observed;
  if (buff.target !== partyTarget && buff.target !== actor.id) return false;
  return (
    affectsDamage(buff, observed, hit.element, category) ||
    elements.some(
      (element) =>
        !!consumed[element] &&
        affectsDamage(buff, observed, element, undefined, true),
    )
  );
}

export type SupportEffectCoverage = (hit: string, buff: Buff) => boolean;

type SupportEffectStacks = (hit: string, buff: Buff) => number;

function hitKeys(hits: readonly ObservedHit[], firstNewCast: number) {
  const castKeys = new Map<number, string>();
  const castOccurrences = new Map<string, number>();
  const hitOccurrences = new Map<string, number>();
  const byId = new Map<string, ObservedHit>();
  for (const observed of hits.toSorted((a, b) => a.cast - b.cast)) {
    const { actor, action, cast, phase, index, order } = observed;
    let key: string;
    if (cast < firstNewCast) {
      key = JSON.stringify(["pending", cast, order, phase, index]);
    } else {
      let castKey = castKeys.get(cast);
      if (castKey === undefined) {
        const actionKey = JSON.stringify([actor.id, action?.id ?? phase]);
        const occurrence = castOccurrences.get(actionKey) ?? 0;
        castOccurrences.set(actionKey, occurrence + 1);
        castKey = `${actionKey}/${occurrence}`;
        castKeys.set(cast, castKey);
      }
      key = `${castKey}/${phase}/${index ?? ""}`;
    }
    const occurrence = hitOccurrences.get(key) ?? 0;
    hitOccurrences.set(key, occurrence + 1);
    byId.set(`${key}/${occurrence}`, observed);
  }
  return byId;
}

export function supportCoverage(
  hits: readonly ObservedHit[],
  recipients: readonly Actor[],
  firstNewCast: number,
) {
  const affected = new Set(recipients);
  const relevant = hits.filter(({ actor }) => affected.has(actor));
  let keys: ReturnType<typeof hitKeys> | undefined;
  const byId = () => (keys ??= hitKeys(relevant, firstNewCast));
  const stacksAtHit: SupportEffectStacks = (id, buff) => {
    const observed = byId().get(id);
    if (!observed || !affectsHit(buff, observed)) return 0;
    let stacks = 0;
    for (const applied of observed.buffs)
      if (applied.id === buff.id && affectsHit(applied, observed))
        stacks += applied.stacks;
    return Math.min(stacks, buff.maxStacks ?? 1);
  };
  const covers: SupportEffectCoverage = (id, buff) => {
    const observed = byId().get(id);
    return (
      !!observed &&
      (!affectsHit(buff, observed) ||
        stacksAtHit(id, buff) >= (buff.maxStacks ?? 1))
    );
  };
  function* providedBuffs(
    providers: readonly Actor[],
    accepts: (buff: ObservedBuff) => boolean = () => true,
    reference?: SupportEffectCoverage,
  ): Generator<ObservedBuff> {
    const applies = (hit: ObservedHit, buff: ObservedBuff) =>
      buff.cast !== undefined &&
      buff.cast >= firstNewCast &&
      !!buff.source &&
      providers.includes(buff.source) &&
      accepts(buff) &&
      affectsHit(buff, hit);
    if (!reference) {
      for (const hit of relevant)
        for (const buff of hit.buffs) if (applies(hit, buff)) yield buff;
      return;
    }
    if (!relevant.some((hit) => hit.buffs.some((buff) => applies(hit, buff))))
      return;
    for (const [id, hit] of byId())
      for (const buff of hit.buffs)
        if (applies(hit, buff) && !reference(id, buff)) yield buff;
  }
  return {
    covers,
    providedBuffs,
    provides: (...args: Parameters<typeof providedBuffs>) =>
      providedBuffs(...args).next().done === false,
  };
}
