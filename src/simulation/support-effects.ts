import { actionDuration, type Combat, second } from "./combat.ts";
import { actionHits } from "./hits.ts";
import type { MarkDemand } from "./marks.ts";
import type { Action, Actor, Hit, PartyBuff } from "./types.ts";

function affectsHit(
  combat: Combat,
  effect: PartyBuff,
  action: Action,
  hit: Hit,
) {
  if (effect.category && effect.category !== action.category) return false;
  if (effect.elements && !effect.elements.includes(hit.element)) return false;
  if (effect.duringBreak && !combat.isEnemyBroken) return false;
  const {
    breakEfficiency,
    breakTaken,
    chargeRecovery: _chargeRecovery,
    cooldownReduction: _cooldownReduction,
    resonanceCooldownReduction: _resonanceCooldownReduction,
    ...damage
  } = effect.bonuses ?? {};
  return (
    Object.values(damage).some((bonus) => bonus > 0) ||
    (combat.hasBreakBonus &&
      !combat.isEnemyBroken &&
      (hit.breakMultiplier ?? 0) > 0 &&
      ((breakEfficiency ?? 0) > 0 || (breakTaken ?? 0) > 0))
  );
}

export function supportEffectsBeforeHit(
  combat: Combat,
  actions: MarkDemand["actions"],
  recipients: readonly Actor[],
  deadline = combat.actionDeadline,
): number {
  const affected = new Set(recipients);
  const hits: {
    cast: number;
    actor: Actor;
    action: Action;
    at: number;
    hit: Hit;
  }[] = [];
  const buffs: { actor: Actor; at: number; effect: PartyBuff }[] = [];
  for (const [cast, [actor, action, offset = 0]] of actions.entries()) {
    const start = combat.time + Math.round(offset * second);
    const actionHitsAt = actionHits(combat, actor, action);
    const end =
      start + Math.round(actionDuration(action, actionHitsAt) * second);
    for (const effect of action.partyBuffsOnStart?.(combat, actor) ?? [])
      buffs.push({ actor, at: start, effect });
    if (action.partyBuffOnEnd)
      buffs.push({ actor, at: end, effect: action.partyBuffOnEnd });
    for (const [origin, group] of [
      [start, actionHitsAt],
      [end, action.hitsAfterEnd ?? []],
    ] as const) {
      for (const hit of group) {
        const at = origin + Math.round(hit.at * second);
        if (at >= deadline) continue;
        if (hit.multiplier > 0 && affected.has(actor))
          hits.push({ cast, actor, action, at, hit });
        if (hit.partyBuff) buffs.push({ actor, at, effect: hit.partyBuff });
      }
    }
  }

  hits.sort((a, b) => a.at - b.at);
  const applied = new Set<string>();
  for (const { actor: source, at: begins, effect } of buffs) {
    const ends = begins + effect.duration * second;
    const firstHits = new Set<number>();
    for (const { cast, actor, action, at, hit } of hits) {
      if (
        source === actor ||
        firstHits.has(cast) ||
        !affectsHit(combat, effect, action, hit)
      )
        continue;
      firstHits.add(cast);
      if (begins < at && at < ends && !combat.hasPartyBuffAt(effect, at))
        applied.add(`${cast}:${effect.id}`);
    }
  }
  return applied.size;
}
