import type { ActionTiming } from "./types.ts";
import { BattleClock as VerifiedClock } from "./verified/BattleClock.js";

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
  readonly #clock: InstanceType<typeof VerifiedClock>;

  constructor(duration: number | BattleClock) {
    if (duration instanceof BattleClock) {
      this.#clock = duration.#clock.Fork();
      return;
    }
    if (!Number.isSafeInteger(duration) || duration < 0)
      throw new RangeError("戦闘時間はミリ秒単位の非負整数で指定してください");
    this.#clock = new VerifiedClock();
    this.#clock.Init(duration);
  }

  get deadline(): number {
    return this.#clock.Deadline();
  }

  fork(): BattleClock {
    return new BattleClock(this);
  }

  applyAction(at: number, action: ClockAction): void {
    const length = uncountedTime(action);
    if (!length) return;
    if (
      !Number.isSafeInteger(at) ||
      at < 0 ||
      !Number.isSafeInteger(length) ||
      !this.#clock.CanApply(at, length)
    )
      throw new RangeError("戦闘時計の停止時刻または停止時間が不正です");
    this.#clock.Apply(at, length);
  }

  elapsedAt(at: number): number {
    if (Number.isSafeInteger(at) && at >= 0) return this.#clock.ElapsedAt(at);
    if (at <= 0 || !Number.isFinite(at)) return at;
    // Pauses start and end on integer milliseconds, so each tick is linear.
    const tick = Math.floor(at);
    if (!Number.isSafeInteger(tick + 1))
      throw new RangeError("時刻が範囲外です");
    const before = this.#clock.ElapsedAt(tick);
    return before === this.#clock.ElapsedAt(tick + 1)
      ? before
      : before + (at - tick);
  }

  actionAt(elapsed: number): number {
    if (elapsed <= 0 || !Number.isFinite(elapsed)) return elapsed;
    const tick = Math.ceil(elapsed);
    if (!Number.isSafeInteger(tick + (this.deadline - this.#clock.duration)))
      throw new RangeError("時刻が範囲外です");
    return elapsed + (this.#clock.ActionAt(tick) - tick);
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
