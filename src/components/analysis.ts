import { animaOptions } from "../simulation/anima.ts";
import { actorKey, actorLabel } from "../simulation/characters/identity.ts";
import { calculateDamage, type DamageFactor } from "../simulation/damage.ts";
import { equipmentOptions } from "../simulation/equipment.ts";
import { kiboOptions, resolveKiboShiny } from "../simulation/kibo.ts";
import { availableMembers } from "../simulation/preset.ts";
import type { Decision } from "../simulation/search/decisions.ts";
import { second } from "../simulation/timing.ts";
import type { CombatTrace } from "../simulation/trace.ts";
import type { Actor, DamageEvent } from "../simulation/types.ts";
import {
  type SimulationSelection,
  writeSimulationQuery,
} from "./simulation-query.ts";
import type { SimulationResponse } from "./simulation-worker.ts";

export type AnalysisDetails = { trace: CombatTrace; decisions: Decision[] };
export type RecordedResult = AnalysisDetails & { data: SimulationResponse };

export function selectionInfo(
  selection: SimulationSelection,
  calculated = true,
) {
  const url = new URL(location.pathname, location.origin);
  writeSimulationQuery(url.searchParams, selection, calculated);
  const members = selection.members.map(({ id, loadout }, i) => {
    const character = availableMembers.find(
      (m) => actorKey(m.character.actor) === id,
    );
    return {
      slot: ["main", "support1", "support2"][i],
      id,
      name: character && actorLabel(character.character.actor),
      ...loadout,
      kiboName: actorLabel(kiboOptions[loadout.kibo].kibo.actor),
      kiboShinyName: resolveKiboShiny(loadout.kibo, loadout.kiboShiny).name,
      animaName: animaOptions[loadout.anima].name,
      equipmentName: equipmentOptions[loadout.equipment].name,
    };
  });
  return {
    url: url.href,
    durationSeconds: selection.duration / second,
    members,
  };
}

export async function record(
  selection: SimulationSelection,
): Promise<RecordedResult> {
  const worker = new Worker(
    new URL("./simulation-worker.ts", import.meta.url),
    { type: "module" },
  );
  try {
    const data = await new Promise<SimulationResponse>((resolve, reject) => {
      worker.onmessage = (event) => resolve(event.data);
      worker.onerror = worker.onmessageerror = () =>
        reject(new Error("計算に失敗しました。"));
      worker.postMessage({ ...selection, trace: true });
    });
    const {
      result: { trace },
      decisions,
    } = data;
    if (!trace || !decisions)
      throw new Error("計算の詳細を取得できませんでした。");
    return { data, trace, decisions };
  } finally {
    worker.terminate();
  }
}

function identity(actor: Actor) {
  return { actorId: actorKey(actor), actorName: actorLabel(actor) };
}

export function summary(
  selection: SimulationSelection,
  { data, trace }: RecordedResult,
) {
  const { result, scenario } = data;
  const byActor = scenario.members.flatMap(({ character, kibo }) =>
    [character.actor, kibo.actor].map((actor) => ({
      ...identity(actor),
      memberId: actorKey(character.actor),
      damage: result.damageEvents.reduce(
        (sum, e) => (e.actor === actor ? sum + e.damage : sum),
        0,
      ),
      stanceDamage: result.stanceDamageByActor.get(actor) ?? 0,
      jointAttackStanceDamage: result.jointAttackStanceDamageByKibo.get(actor),
    })),
  );
  const actions = new Map<
    string,
    {
      count: number;
      damage: number;
      action: string;
      actorId: string;
      actorName: string;
      memberId: string;
    }
  >();
  for (const entry of result.timeline) {
    const key = [entry.memberId, actorKey(entry.actor), entry.action].join("/");
    const item = actions.get(key) ?? {
      ...identity(entry.actor),
      memberId: entry.memberId,
      action: entry.action,
      count: 0,
      damage: 0,
    };
    item.count++;
    item.damage += entry.damage;
    actions.set(key, item);
  }
  return {
    source: {
      name: "アズールプロミリア DPSシミュレーター",
      url: new URL(location.pathname, location.origin).href,
    },
    selection: selectionInfo(selection),
    initialState: trace.initialState,
    summary: {
      totalDamage: result.totalDamage,
      damagePerSecond: result.damagePerSecond,
      byActor,
      byAction: [...actions.values()],
      damageDuringBreak: result.damageEvents.reduce(
        (sum, e) => (e.duringBreak ? sum + e.damage : sum),
        0,
      ),
    },
    breakWindows: result.breakWindows.map(({ start, end }) => ({
      startSeconds: start / second,
      endSeconds: end / second,
    })),
  };
}

export function timelineOf({ data, trace, decisions }: RecordedResult) {
  const ids = new Map(
    decisions.flatMap((d) => d.timelineIndices.map((i) => [i, d.id] as const)),
  );
  let next = 0;
  return data.result.timeline.map((entry, id) => ({
    id,
    timeSeconds: entry.at / second,
    ...identity(entry.actor),
    memberId: entry.memberId,
    action: entry.action,
    category: entry.category,
    damage: entry.damage,
    decisionId: ids.get(id),
    damageEventIds: entry.damageEvents.map(() => next++),
    ...trace.actions[id],
  }));
}

export function formula(event: DamageEvent) {
  const factors: DamageFactor[] = [];
  calculateDamage(event.calculation, { format: String, factors });
  return { kind: event.calculation.kind, factors };
}

export function hit(event: DamageEvent, id: number, effectIds: number[]) {
  return {
    id,
    timeSeconds: event.at / second,
    ...identity(event.actor),
    category: event.category,
    damage: event.damage,
    duringBreak: event.duringBreak,
    effectIds,
  };
}

function download(selection: SimulationSelection, recorded: RecordedResult) {
  const timeline = timelineOf(recorded);
  const formulas: ReturnType<typeof formula>[] = [];
  const ids = new Map<string, number>();
  const damageEvents = recorded.data.result.timeline.flatMap((entry, i) =>
    entry.damageEvents.map((event, j) => {
      const value = formula(event);
      const key = JSON.stringify(value);
      let formulaId = ids.get(key);
      if (formulaId === undefined) {
        formulaId = formulas.push(value) - 1;
        ids.set(key, formulaId);
      }
      return {
        ...hit(
          event,
          timeline[i].damageEventIds[j],
          timeline[i].damageEffectIds[j],
        ),
        formulaId,
      };
    }),
  );
  return new Blob(
    [
      JSON.stringify({
        ...summary(selection, recorded),
        timeline,
        damageEvents,
        formulas,
        effects: recorded.trace.effects,
        decisions: recorded.decisions,
      }),
    ],
    { type: "application/json" },
  );
}

export function analysisFor(
  selection: SimulationSelection,
  { result }: SimulationResponse,
) {
  let pending: Promise<RecordedResult> | undefined;
  const details = () =>
    (pending ??= record(selection)
      .then((recorded) => {
        const actual = recorded.data.result;
        if (
          actual.totalDamage !== result.totalDamage ||
          actual.timeline.length !== result.timeline.length ||
          actual.timeline.some((entry, i) => {
            const original = result.timeline[i];
            return (
              original.at !== entry.at ||
              original.memberId !== entry.memberId ||
              original.action !== entry.action ||
              entry.damage !== original.damage
            );
          })
        )
          throw new Error("再計算の結果が一致しませんでした。");
        return recorded;
      })
      .catch((error) => {
        pending = undefined;
        throw error;
      }));
  return {
    url: selectionInfo(selection).url,
    details,
    save: async () => download(selection, await details()),
  };
}
