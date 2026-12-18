import { animaOptions, animaStages } from "../simulation/anima.ts";
import { actorKey, actorLabel } from "../simulation/characters/identity.ts";
import { equipmentOptions } from "../simulation/equipment.ts";
import { kiboOptions } from "../simulation/kibo.ts";
import {
  availableMembers,
  battleDurations,
  characterStages,
} from "../simulation/preset.ts";
import { characterRoles, roleNames } from "../simulation/roles.ts";
import { second } from "../simulation/timing.ts";
import {
  formula,
  hit,
  type RecordedResult,
  record,
  selectionInfo,
  summary,
  timelineOf,
} from "./analysis.ts";
import {
  migrateSimulationQuery,
  readSimulationQuery,
  type SimulationSelection,
  writeSimulationQuery,
} from "./simulation-query.ts";

function options() {
  return {
    duration: battleDurations.map((t) => t / second),
    characterStage: characterStages,
    animaStage: animaStages,
    characters: availableMembers.map(({ character, isMain }) => {
      const id = actorKey(character.actor);
      return {
        id,
        name: actorLabel(character.actor),
        main: isMain,
        role: roleNames[characterRoles[id]],
      };
    }),
    anima: Object.entries(animaOptions).map(([id, { name, role }]) => ({
      id,
      name,
      role: roleNames[role],
    })),
    equipment: Object.entries(equipmentOptions).map(([id, { name }]) => ({
      id,
      name,
    })),
    kibo: Object.entries(kiboOptions).map(([id, { kibo, shinyFactors }]) => ({
      id,
      name: actorLabel(kibo.actor),
      kiboShiny: shinyFactors.map(({ id, name }) => ({ id, name })),
    })),
  };
}

type SimulationInput = {
  url?: string;
  changes?: Record<string, string | number>;
};

function resolveSelection(
  current: SimulationSelection,
  { url, changes = {} }: SimulationInput,
) {
  const source = new URL(url ?? selectionInfo(current).url);
  if (
    source.origin !== location.origin ||
    source.pathname !== location.pathname
  )
    throw new Error("このシミュレーターの編成URLを指定してください。");
  const params = source.searchParams;
  for (const key of params.keys())
    if (params.getAll(key).length !== 1)
      throw new Error(`${key} が重複しています。`);
  migrateSimulationQuery(params);
  for (const [key, value] of Object.entries(changes)) {
    if (key === "result") throw new Error("result は計算条件ではありません。");
    if (
      key.endsWith(".kibo") &&
      !Object.hasOwn(changes, `${key}Shiny`) &&
      params.get(key) !== value
    )
      params.delete(`${key}Shiny`);
    params.set(key, String(value));
  }
  const { selection } = readSimulationQuery(params, battleDurations.at(-1));
  const canonical = new URLSearchParams();
  writeSimulationQuery(canonical, selection, true);
  for (const [key, value] of params)
    if (canonical.get(key) !== value)
      throw new Error(
        `${key}=${value} はこの編成に指定できません。get_options で選択肢とロールを確認してください。`,
      );
  return selection;
}

type Query = {
  resultId: string;
  fromSeconds?: number;
  toSeconds?: number;
  actorId?: string;
  actionId?: number;
  details?: boolean;
  candidateOffset?: number;
  offset?: number;
  limit?: number;
};
type Tool<T> = {
  name: string;
  description: string;
  inputSchema: object;
  execute: (input: T) => Promise<{
    content: { type: string; text: string }[];
    isError?: boolean;
  }>;
};
type Host = { modelContext?: { registerTool<T>(tool: Tool<T>): void } };

export function registerTools(
  getSelection: () => SimulationSelection | undefined,
  state: () => string,
) {
  const context =
    (document as Host).modelContext ?? (navigator as Host).modelContext;
  if (!context?.registerTool) return;
  const selections = new Map<string, SimulationSelection>();
  const results = new Map<
    string,
    RecordedResult & { timeline: ReturnType<typeof timelineOf> }
  >();
  function current() {
    const selection = getSelection();
    if (!selection) throw new Error("編成を取得できませんでした。");
    return selection;
  }
  async function result(id: string) {
    const cached = results.get(id);
    if (cached) return cached;
    const selection = selections.get(id);
    if (!selection)
      throw new Error(
        "このページに結果がありません。simulate で再計算してください。",
      );
    const recorded = await record(selection);
    const data = { ...recorded, timeline: timelineOf(recorded) };
    results.set(id, data);
    if (results.size > 2) results.delete(results.keys().next().value as string);
    return data;
  }
  function add<T>(
    name: string,
    description: string,
    properties: object,
    required: string[],
    run: (input: T) => unknown,
  ) {
    context?.registerTool({
      name,
      description,
      inputSchema: {
        type: "object",
        properties,
        required,
        additionalProperties: false,
      },
      async execute(input: T) {
        try {
          const data = await run(input);
          return { content: [{ type: "text", text: JSON.stringify(data) }] };
        } catch (error) {
          return {
            isError: true,
            content: [
              {
                type: "text",
                text: error instanceof Error ? error.message : String(error),
              },
            ],
          };
        }
      },
    });
  }
  add(
    "get_current_party",
    "現在の編成、URL、戦闘時間（秒）、計算状態を取得します。",
    {},
    [],
    () => ({
      ...selectionInfo(current(), state() === "complete"),
      status: state(),
    }),
  );
  add(
    "get_options",
    "編成に指定できるIDと名称。主力とサポートを区別し、アニマは同じロール、キボの因子はそのキボの選択肢から指定します。duration は秒。",
    {},
    [],
    options,
  );
  add<SimulationInput>(
    "simulate",
    "画面の編成または指定URLの編成を計算します。条件と初期状態、集計、resultId を返します。詳細は同じページの get_timeline、get_damage_details で取得できます。",
    {
      url: { type: "string", description: "このサイトの編成URL" },
      changes: {
        type: "object",
        description:
          "変更する条件のみ。duration（秒）、main、support1、support2 または main.characterStage のように枠名と characterStage, kibo, kiboShiny, anima, animaStage, equipment をドットで連結。",
        additionalProperties: { type: ["number", "string"] },
      },
    },
    [],
    async (input) => {
      const selection = resolveSelection(current(), input);
      const resultId = crypto.randomUUID();
      selections.set(resultId, selection);
      const data = await result(resultId);
      return {
        resultId,
        ...summary(selection, data),
        initialEffects: data.trace.initialState.effectIds.map(
          (id) => data.trace.effects[id],
        ),
      };
    },
  );
  const resultId = {
    type: "string",
    description: "simulate が返した resultId",
  };
  const actionId = {
    type: "integer",
    minimum: 0,
    description: "get_timeline の id",
  };
  const seconds = { type: "number", minimum: 0 };
  add<Query>(
    "get_timeline",
    "行動一覧を取得。fromSeconds 以上 toSeconds 未満。details=true で効果の期間、状態変化、発動条件、選択理由も取得。詳細は actionId で絞り込めます。",
    {
      resultId,
      actionId,
      fromSeconds: seconds,
      toSeconds: seconds,
      actorId: { type: "string" },
      details: { type: "boolean" },
      candidateOffset: {
        type: "integer",
        minimum: 0,
        description:
          "判定候補の開始位置。続きは同じ actionId を使い、candidateOffset に前回の nextCandidateOffset を指定（20件ずつ）。",
      },
      offset: { type: "integer", minimum: 0 },
      limit: { type: "integer", minimum: 1, maximum: 100 },
    },
    ["resultId"],
    async ({
      resultId,
      fromSeconds = 0,
      toSeconds = Infinity,
      actorId,
      actionId,
      details,
      candidateOffset = 0,
      offset = 0,
      limit = details ? 1 : 30,
    }) => {
      const data = await result(resultId);
      if (fromSeconds >= toSeconds)
        throw new Error("終了時刻は開始時刻より後にしてください。");
      const matches = data.timeline.filter(
        (a) =>
          a.timeSeconds >= fromSeconds &&
          a.timeSeconds < toSeconds &&
          (actorId === undefined || a.actorId === actorId) &&
          (actionId === undefined || a.id === actionId),
      );
      if (actionId !== undefined && !matches.length)
        throw new Error("指定条件に該当する行動がありません。");
      const rows = matches.slice(offset, offset + limit);
      const nextOffset =
        offset + rows.length < matches.length
          ? offset + rows.length
          : undefined;
      if (!details)
        return {
          nextOffset,
          timeline: rows.map(
            ({
              id,
              timeSeconds,
              actorId,
              actorName,
              memberId,
              action,
              damage,
              decisionId,
            }) => ({
              id,
              timeSeconds,
              actorId,
              actorName,
              memberId,
              action,
              damage,
              decisionId,
            }),
          ),
        };
      const ids = new Set(
        rows.flatMap((a) => [
          ...a.effectIds,
          ...a.damageEffectIds.flat(),
          ...a.grantedEffectIds,
        ]),
      );
      return {
        nextOffset,
        timeline: rows,
        effects: Array.from(ids, (id) => data.trace.effects[id]),
        decisions: data.decisions
          .filter((d) => rows.some((a) => a.decisionId === d.id))
          .map(({ candidates, ...decision }) => ({
            ...decision,
            candidates: candidates.slice(candidateOffset, candidateOffset + 20),
            nextCandidateOffset:
              candidateOffset + 20 < candidates.length
                ? candidateOffset + 20
                : undefined,
          })),
      };
    },
  );
  add<Query>(
    "get_damage_details",
    "指定行動の各命中の時刻、ダメージ計算式（factors の積）、補正、効果を取得します。",
    { resultId, actionId },
    ["resultId", "actionId"],
    async ({ resultId, actionId }) => {
      const data = await result(resultId);
      const action =
        actionId === undefined ? undefined : data.timeline[actionId];
      if (!action) throw new Error("行動IDが見つかりません。");
      const events = data.data.result.timeline[action.id].damageEvents;
      const ids = new Set(action.damageEffectIds.flat());
      return {
        action,
        effects: Array.from(ids, (id) => data.trace.effects[id]),
        hits: events.map((e, i) => ({
          ...hit(e, action.damageEventIds[i], action.damageEffectIds[i]),
          ...formula(e),
        })),
      };
    },
  );
}
