import type { Combat } from "./combat.ts";
import { frameTimes, intervalTimes } from "./timing.ts";
import type { Action, Actor, Element, Hit } from "./types.ts";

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

function hitsAt(
  element: Element,
  times: readonly number[],
  multiplier: number,
  charge = 0,
): Hit[] {
  return times.map((at) => ({ at, element, multiplier, charge }));
}

export function frameHits(
  element: Element,
  frames: readonly number[],
  multiplier: number,
  charge = 0,
): Hit[] {
  return hitsAt(element, frameTimes(frames), multiplier, charge);
}

export function intervalHits(
  element: Element,
  first: number,
  interval: number,
  count: number,
  multiplier: number,
  charge = 0,
): Hit[] {
  return hitsAt(
    element,
    intervalTimes(first, interval, count),
    multiplier,
    charge,
  );
}

export function evenHits(
  element: Element,
  first: number,
  last: number,
  count: number,
  multiplier: number,
  charge = 0,
): Hit[] {
  const interval = count > 1 ? (last - first) / (count - 1) : 0;
  return intervalHits(element, first, interval, count, multiplier, charge);
}
