import type { Combat } from "./combat.ts";
import { frameTimes, intervalTimes } from "./timing.ts";
import type { Action, Actor, DamageElement, Hit } from "./types.ts";

export function actionHits(
  combat: Combat,
  actor: Actor,
  action: Action,
): readonly Hit[] {
  return (
    (typeof action.hits === "function"
      ? action.hits(combat, actor)
      : action.hits) ?? []
  );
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
