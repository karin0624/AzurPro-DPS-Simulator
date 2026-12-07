export const framesPerSecond = 60;

export class BattleClock {
  private readonly duration: number;
  private readonly pauses: { start: number; end: number }[] = [];
  private paused = 0;

  constructor(duration: number) {
    this.duration = duration;
  }

  get deadline(): number {
    return this.duration + this.paused;
  }

  projectPauses(): Pick<BattleClock, "deadline" | "pause"> {
    const projected = new BattleClock(this.deadline);
    const last = this.pauses.at(-1);
    if (last) projected.pauses.push({ ...last });
    return projected;
  }

  deadlineAfterPause(at: number, length: number): number {
    if (at >= this.deadline) return this.deadline;
    const previous = this.pauses.at(-1);
    const start = Math.max(at, previous?.end ?? 0);
    return this.deadline + Math.max(0, at + length - start);
  }

  pause(at: number, length: number): void {
    const added = this.deadlineAfterPause(at, length) - this.deadline;
    if (!added) return;
    this.paused += added;
    const end = at + length;
    const previous = this.pauses.at(-1);
    if (previous && previous.end >= at) previous.end = end;
    else this.pauses.push({ start: at, end });
  }

  elapsedAt(at: number): number {
    const paused = this.pauses.reduce(
      (total, { start, end }) => total + Math.max(0, Math.min(at, end) - start),
      0,
    );
    return at - paused;
  }
}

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
