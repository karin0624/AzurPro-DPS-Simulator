import type { ActionTiming } from "./types.ts";

export const second = 1_000;
export const framesPerSecond = 60;
type ClockAction = ActionTiming & { name: string };

/** @see [Clock pauses](../../docs/specs/mechanics.md#星極スキルの停止時間) */
function uncountedTime(action: ClockAction): number {
  if (action.category !== "星極スキル") return 0;
  const pause = Math.round(action.battleClockPause * second);
  if (!Number.isFinite(pause) || pause <= 0)
    throw new RangeError(
      `${action.name}の戦闘時計の停止時間が正しく設定されていません`,
    );
  return pause;
}

export class BattleClock {
  private readonly duration: number;
  private pauses: { start: number; end: number }[] = [];
  private paused = 0;

  constructor(duration: number) {
    this.duration = duration;
  }

  get deadline(): number {
    return this.duration + this.paused;
  }

  fork(): BattleClock {
    const branch = new BattleClock(this.duration);
    branch.paused = this.paused;
    branch.pauses = this.pauses;
    return branch;
  }

  private pauseExtension(at: number, length: number): number {
    if (length <= 0 || at >= this.deadline) return 0;
    const previous = this.pauses.at(-1);
    const start = Math.max(at, previous?.end ?? 0);
    return Math.max(0, at + length - start);
  }

  applyAction(at: number, action: ClockAction): void {
    const length = uncountedTime(action);
    const added = this.pauseExtension(at, length);
    if (!added) return;
    this.pauses = this.pauses.slice();
    this.paused += added;
    const end = at + length;
    const previous = this.pauses.at(-1);
    if (previous && previous.end >= at)
      this.pauses[this.pauses.length - 1] = { start: previous.start, end };
    else this.pauses.push({ start: at, end });
  }

  elapsedAt(at: number): number {
    const last = this.pauses.at(-1);
    if (!last) return at;
    if (at >= last.start) return at - this.paused + Math.max(0, last.end - at);
    const paused = this.pauses.reduce(
      (total, { start, end }) => total + Math.max(0, Math.min(at, end) - start),
      0,
    );
    return at - paused;
  }

  actionAt(elapsed: number): number {
    let at = elapsed;
    for (const { start, end } of this.pauses) {
      if (at <= start) break;
      at += end - start;
    }
    return at;
  }
}

/** @see [Input timing](../../docs/specs/mechanics.md#入力と着弾) */
export function skillInputDelay(firstEffect: number, end: number): number {
  return Math.min(end, firstEffect + 0.1);
}

/** @see [Attack input timing](../../docs/specs/mechanics.md#入力と着弾) */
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
