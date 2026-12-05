import type { Element, Hit } from "./types.ts";

export function frameHits(
  element: Element,
  frames: readonly number[],
  multiplier: number,
  charge = 0,
): Hit[] {
  return frames.map((frame) => ({
    at: frame / 60,
    element,
    multiplier,
    charge,
  }));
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
  return Array.from({ length: count }, (_, index) => ({
    at: first + interval * index,
    element,
    multiplier,
    charge,
  }));
}
