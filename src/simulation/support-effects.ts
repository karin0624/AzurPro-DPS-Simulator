import { actionDuration, type Combat, second } from "./combat.ts";
import { actionHits } from "./hits.ts";
import type { MarkDemand } from "./marks.ts";
import type { Action, Actor, Hit, PartyBuff } from "./types.ts";

type TimedActions = MarkDemand["actions"];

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
  actions: TimedActions,
  recipient: Actor,
): number {
  const planned = actions.map(([actor, action, offset = 0]) => {
    const time = combat.time + Math.round(offset * second);
    const mainHits = actionHits(combat, actor, action);
    const duration = actionDuration(action, mainHits);
    const hits = [
      ...mainHits,
      ...(action.hitsAfterEnd ?? []).map((hit) => ({
        ...hit,
        at: duration + hit.at,
      })),
    ];
    return { actor, action, time, duration, hits };
  });
  const attack = planned.find(
    ({ actor, hits }) =>
      actor === recipient && hits.some((hit) => hit.multiplier > 0),
  );
  if (!attack) return 0;
  const hit = attack.hits.reduce<Hit | undefined>(
    (first, hit) =>
      hit.multiplier > 0 && (!first || hit.at < first.at) ? hit : first,
    undefined,
  );
  if (!hit) return 0;
  const { action: attackAction, time: attackTime } = attack;
  const attackHit = hit;
  const hitAt = attackTime + Math.round(attackHit.at * second);
  if (hitAt >= combat.actionDeadline) return 0;
  const applicable = new Set<string>();
  function include(effect: PartyBuff, at: number) {
    if (
      at < hitAt &&
      at + effect.duration * second > hitAt &&
      affectsHit(combat, effect, attackAction, attackHit) &&
      !combat.hasPartyBuffAt(effect, hitAt)
    )
      applicable.add(effect.id);
  }

  for (const { actor, action, time, duration, hits } of planned) {
    if (actor === recipient || time >= hitAt) continue;
    for (const effect of action.partyBuffsOnStart?.(combat, actor) ?? [])
      include(effect, time);
    if (action.partyBuffOnEnd)
      include(action.partyBuffOnEnd, time + Math.round(duration * second));
    for (const hit of hits)
      if (hit.partyBuff)
        include(hit.partyBuff, time + Math.round(hit.at * second));
  }
  return applicable.size;
}
