import type { Decision } from "./search/decisions.ts";
import type { Element, Marks } from "./types.ts";

export type InitialCooldown = {
  actorId: string;
  actionId: string;
  remaining: number;
  charges?: number;
  shared?: boolean;
};

export type InitialState = {
  opening?: "battle-start" | "already-active";
  battleStartEffects?: boolean;
  activeMemberId?: string;
  stance?: number;
  marks?: Marks;
  lastObtainedMark?: Element;
  charges?: Readonly<Record<string, number>>;
  resources?: Readonly<Record<string, number>>;
  cooldowns?: readonly InitialCooldown[];
};

export type ActionTimingOverride = {
  actorId: string;
  actionId: string;
  effectDuration?: number;
  transitionReference?: number;
  hitTimes?: readonly number[];
  afterEndHitTimes?: readonly number[];
  skillInputDelay?: number;
  attackInputDelay?: number;
  battleClockPause?: number;
  hitMultipliers?: readonly number[];
  afterEndHitMultipliers?: readonly number[];
};

export type SimulationOptions = {
  decisions?: Decision[];
  trace?: boolean;
  initialState?: InitialState;
  timingOverrides?: readonly ActionTimingOverride[];
};
