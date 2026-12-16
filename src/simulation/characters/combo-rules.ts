import type { Combat } from "../combat.ts";
import type { Action, Actor, Member } from "../types.ts";

type Combo =
  | string[]
  | { ids: string[]; after?: string[]; minStage?: number; maxStage?: number };

type InputChoices = {
  combat: Combat;
  actor: Actor;
  stage: number;
  previous: string;
  add: (action: Action | undefined) => void;
  seq: (actions: readonly Action[]) => void;
  choices: Map<string, Action>;
};

type CooldownReduction = {
  seconds: number;
  minimumStage?: number;
  interval?: number;
  actions?: readonly string[];
  pending?: boolean;
};
type ChargeEffects = {
  fixed?: Readonly<Record<string, number>>;
  markLimit?: number;
  pending?: { onConsumeMarks?: number; onHit?: number };
};

type InputBounds = {
  cooldownReduction?: CooldownReduction;
  partyCooldownReduction?: { interval: number; seconds: number };
  charge?: ChargeEffects;
  readsMarks?: true;
  readsTime?: true;
  readsBattleTime?: true;
  resources?: Readonly<Record<string, readonly number[]>>;
};

export type ComboRules = {
  inputBounds?: InputBounds;
  optimalCombos: readonly Combo[];
  normalStages?: number;
  normalSequence?: readonly Action[];
  normalStageEnds?: readonly number[];
  extraSequence?: readonly Action[];
  actions?: readonly Action[];
  addChoices?: (inputs: InputChoices) => void;
  beforeDeparture?: (combat: Combat) => void;
  comboExhausted?: (
    member: Member,
    state: { c: Combat; previous?: string },
    remaining: readonly string[],
  ) => boolean;
};
