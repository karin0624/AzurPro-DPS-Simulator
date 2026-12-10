import type { Combat } from "./combat.ts";
import { frameTimes, intervalTimes } from "./timing.ts";
import type { Action, Actor, DamageElement, Hit } from "./types.ts";

export function actionHits(
  combat: Combat,
  actor: Actor,
  action: Action,
  inputAt = combat.time,
): readonly Hit[] {
  const hits =
    (typeof action.hits === "function"
      ? action.hits(combat, actor, inputAt)
      : action.hits) ?? [];
  const override = combat.timingOverride(actor, action);
  return override
    ? overrideHits(
        hits,
        override.hitTimes,
        override.hitMultipliers,
        actor,
        action,
      )
    : hits;
}

function overrideHits(
  hits: readonly Hit[],
  times: readonly number[] | undefined,
  multipliers: readonly number[] | undefined,
  actor: Actor,
  action: Action,
): readonly Hit[] {
  if (!times && !multipliers) return hits;
  if (
    (times && times.length !== hits.length) ||
    (multipliers && multipliers.length !== hits.length)
  )
    throw new RangeError(
      `${actor.id}/${action.id} has ${hits.length} hits for this phase`,
    );
  return hits.map((hit, index) => ({
    ...hit,
    at: times?.[index] ?? hit.at,
    multiplier: multipliers?.[index] ?? hit.multiplier,
  }));
}

export function actionHitsAfterEnd(
  combat: Combat,
  actor: Actor,
  action: Action,
) {
  const hits = action.hitsAfterEnd ?? [];
  const override = combat.timingOverride(actor, action);
  return override
    ? overrideHits(
        hits,
        override.afterEndHitTimes,
        override.afterEndHitMultipliers,
        actor,
        action,
      )
    : hits;
}

export function firstHitTime(hits: readonly Hit[]): number {
  return Math.min(...hits.map((hit) => hit.at));
}

export function lastHitTime(hits: readonly Hit[]): number {
  return hits.reduce((last, hit) => Math.max(last, hit.at), 0);
}

export function withFirstHit(
  hits: readonly Hit[],
  patch: Partial<Hit>,
): readonly Hit[] {
  const [first, ...rest] = hits;
  return first ? [{ ...first, ...patch }, ...rest] : hits;
}

function hitsAt(
  element: DamageElement,
  times: readonly number[],
  multiplier: number,
  charge = 0,
  breakMultiplier?: number,
): Hit[] {
  return times.map((at) => ({
    at,
    element,
    multiplier,
    charge,
    breakMultiplier,
  }));
}

export function frameHits(
  element: DamageElement,
  frames: readonly number[],
  multiplier: number,
  charge = 0,
  breakMultiplier?: number,
): Hit[] {
  return hitsAt(
    element,
    frameTimes(frames),
    multiplier,
    charge,
    breakMultiplier,
  );
}

export function intervalHits(
  element: DamageElement,
  first: number,
  interval: number,
  count: number,
  multiplier: number,
  charge = 0,
  breakMultiplier?: number,
): Hit[] {
  return hitsAt(
    element,
    intervalTimes(first, interval, count),
    multiplier,
    charge,
    breakMultiplier,
  );
}

export function evenHits(
  element: DamageElement,
  first: number,
  last: number,
  count: number,
  multiplier: number,
  charge = 0,
  breakMultiplier?: number,
): Hit[] {
  const interval = count > 1 ? (last - first) / (count - 1) : 0;
  return intervalHits(
    element,
    first,
    interval,
    count,
    multiplier,
    charge,
    breakMultiplier,
  );
}
