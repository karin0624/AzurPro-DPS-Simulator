import type { Decision } from "../simulation/search/decisions.ts";
import { simulate } from "../simulation/simulate.ts";
import { actorStats } from "../simulation/trace.ts";
import type { Actor, DamageEvent, Result } from "../simulation/types.ts";
import {
  type SimulationSelection,
  scenarioFromSelection,
} from "./simulation-query.ts";

export type ResultScenario = {
  duration: number;
  members: readonly { character: { actor: Actor }; kibo: { actor: Actor } }[];
};

export type SimulationResponse = {
  scenario: ResultScenario;
  result: Result;
  decisions?: Decision[];
};

function calculate(
  selection: SimulationSelection & { trace?: boolean },
): SimulationResponse {
  const scenario = scenarioFromSelection(selection);
  const decisions: Decision[] | undefined = selection.trace ? [] : undefined;
  const result = simulate(
    scenario,
    selection.trace ? { trace: true, decisions } : undefined,
  );
  const actors = new Map<Actor, Actor>();

  function copyActor(actor: Actor): Actor {
    const existing = actors.get(actor);
    if (existing) return existing;
    const copy = actorStats(actor);
    actors.set(actor, copy);
    return copy;
  }

  function copyDamageEvent(event: DamageEvent): DamageEvent {
    return {
      ...event,
      actor: copyActor(event.actor),
      calculation: {
        ...event.calculation,
        actor: copyActor(event.calculation.actor),
      },
    };
  }

  function copyTotals(totals: ReadonlyMap<Actor, number>): Map<Actor, number> {
    return new Map(
      [...totals].map(([actor, amount]) => [copyActor(actor), amount]),
    );
  }

  return {
    decisions,
    scenario: {
      duration: scenario.duration,
      members: scenario.members.map(({ character, kibo }) => ({
        character: { actor: copyActor(character.actor) },
        kibo: { actor: copyActor(kibo.actor) },
      })),
    },
    result: {
      ...result,
      timeline: result.timeline.map((entry) => ({
        ...entry,
        actor: copyActor(entry.actor),
        damageEvents: entry.damageEvents.map(copyDamageEvent),
      })),
      damageEvents: result.damageEvents.map(copyDamageEvent),
      stanceDamageByActor: copyTotals(result.stanceDamageByActor),
      jointAttackStanceDamageByKibo: copyTotals(
        result.jointAttackStanceDamageByKibo,
      ),
    },
  };
}

self.addEventListener(
  "message",
  ({ data }: MessageEvent<SimulationSelection>) => {
    self.postMessage(calculate(data));
  },
);
