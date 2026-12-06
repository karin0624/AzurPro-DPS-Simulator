export const framesPerSecond = 60;

export function skillInputDelay(firstEffect: number, end: number): number {
  return Math.min(end, firstEffect + 0.1);
}

export function attackInputDelay(firstEffect: number, end: number): number {
  return Math.max(
    skillInputDelay(firstEffect, end),
    firstEffect + (end - firstEffect) * 0.55,
  );
}

export function frameTimes(frames: readonly number[]): number[] {
  return frames.map((frame) => frame / framesPerSecond);
}

export function intervalTimes(
  first: number,
  interval: number,
  count: number,
): number[] {
  return Array.from({ length: count }, (_, index) => first + index * interval);
}
