import { second } from "../simulation/combat.ts";
import { simulate } from "../simulation/simulate.ts";
import {
  readBattleTimeline,
  runBattleCase,
} from "../validation/battle-case.ts";
import type {
  BattleTimeline,
  JsonValue,
  TimelineClock,
  TimelineEvent,
  TimelinePhase,
  TimelineRange,
} from "../validation/timeline.ts";
import { timelineFromSimulation } from "../validation/timeline-simulation.ts";
import {
  type SimulationSelection,
  scenarioFromSelection,
  writeSimulationQuery,
} from "./simulation-query.ts";

const phases: Record<TimelinePhase, string> = {
  input: "入力",
  activation: "発動",
  hit: "命中",
  effect: "効果",
  switch: "交代",
  state: "状態",
};
const number = new Intl.NumberFormat("ja");

function describeTime(
  clock: TimelineClock,
  [start, end]: TimelineRange,
): string {
  const range = start === end ? String(start) : `${start}–${end}`;
  const unit = clock.unit === "ms" ? "ms" : "フレーム";
  const rate = clock.framesPerSecond ? `（${clock.framesPerSecond} fps）` : "";
  return `${clock.id} ${range} ${unit}${rate}`;
}

function appendNote(parent: HTMLElement, text: string): void {
  const note = document.createElement("small");
  note.textContent = text;
  parent.append(note);
}

function timelineRow(
  event: TimelineEvent,
  clocks: readonly TimelineClock[],
): HTMLTableRowElement {
  const row = document.createElement("tr");
  const time = row.insertCell();
  for (const clock of clocks) {
    if (!Object.hasOwn(event.time, clock.id)) continue;
    const value = document.createElement("div");
    value.textContent = describeTime(clock, event.time[clock.id]);
    time.append(value);
  }
  if (!time.hasChildNodes()) time.textContent = "時刻不明";
  row.insertCell().textContent = event.actorId;
  const action = row.insertCell();
  const status =
    event.status === "candidate"
      ? "候補"
      : event.status === "absent"
        ? "観測なし"
        : undefined;
  action.textContent = [
    event.label ?? event.skillId,
    phases[event.phase],
    status,
  ]
    .filter(Boolean)
    .join(" · ");
  if (event.label && event.label !== event.skillId)
    appendNote(action, event.skillId);
  for (const alternative of event.alternatives ?? [])
    appendNote(
      action,
      `別候補 ${alternative.actorId} / ${alternative.skillId}`,
    );
  const chronology = [
    event.id,
    event.inputId && `入力 ${event.inputId}`,
    event.parentId && `発動 ${event.parentId}`,
    event.after?.length && `${event.after.join("、")} の後`,
    event.concurrentGroup && `同時 ${event.concurrentGroup}`,
  ];
  appendNote(action, chronology.filter(Boolean).join(" · "));
  if (typeof event.details?.damage === "number")
    appendNote(action, `ダメージ ${number.format(event.details.damage)}`);
  for (const evidence of event.evidence ?? []) appendNote(action, evidence);
  return row;
}

function saveTimeline(timeline: BattleTimeline): void {
  const file = new Blob([JSON.stringify(timeline, null, 2), "\n"], {
    type: "application/json",
  });
  const url = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = url;
  link.download = `${timeline.id.replace(/[^\p{L}\p{N}_.-]+/gu, "_")}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

function assumptionRows(provenance: BattleTimeline["provenance"]) {
  const evidenceLabels: Readonly<Record<string, string>> = {
    hypothesis: "仮定",
    unknown: "未確認",
  };
  const noteLabels: Readonly<Record<string, string>> = {
    default: "既定値",
    computed: "採用",
    unsupported: "未実装",
    ignored: "計算対象外",
  };
  const rows = (
    entries: JsonValue | undefined,
    kind: "state" | "status",
    labels: Readonly<Record<string, string>>,
  ) =>
    Array.isArray(entries)
      ? entries.flatMap((value: JsonValue) => {
          if (
            value === null ||
            typeof value !== "object" ||
            Array.isArray(value)
          )
            return [];
          const entry = value as Readonly<Record<string, JsonValue>>;
          const status = entry[kind];
          if (
            typeof status !== "string" ||
            !Object.hasOwn(labels, status) ||
            typeof entry.path !== "string"
          )
            return [];
          const text = [labels[status], entry.path];
          if (
            typeof entry.value === "string" ||
            typeof entry.value === "number" ||
            typeof entry.value === "boolean"
          )
            text.push(String(entry.value));
          if (typeof entry.reason === "string") text.push(entry.reason);
          if (typeof entry.detail === "string") text.push(entry.detail);
          return [text.join(" · ")];
        })
      : [];
  return [
    ...rows(provenance?.evidence, "state", evidenceLabels),
    ...rows(provenance?.notes, "status", noteLabels),
  ];
}

export function createBattleFiles() {
  const files = document.querySelector("#battle-files");
  const openTimeline = files?.querySelector<HTMLButtonElement>(
    '[data-file-open="timeline"]',
  );
  const openCase = files?.querySelector<HTMLButtonElement>(
    '[data-file-open="case"]',
  );
  const saveSimulation = files?.querySelector<HTMLButtonElement>(
    "#save-simulation-timeline",
  );
  const saveLoaded = files?.querySelector<HTMLButtonElement>(
    "#save-loaded-timeline",
  );
  const closeLoaded = files?.querySelector<HTMLButtonElement>(
    "#close-loaded-timeline",
  );
  const notice = files?.querySelector("#battle-file-status");
  const loaded = files?.querySelector<HTMLElement>("#loaded-timeline");
  const heading = loaded?.querySelector("#loaded-timeline-heading");
  const summary = loaded?.querySelector("#loaded-timeline-summary");
  const assumptions = loaded?.querySelector<HTMLDetailsElement>(
    "#loaded-timeline-assumptions",
  );
  const coverage = loaded?.querySelector<HTMLDetailsElement>(
    "#loaded-timeline-coverage",
  );
  const rows = loaded?.querySelector("tbody");

  let simulation: SimulationSelection | undefined;
  let current: BattleTimeline | undefined;
  let opener: HTMLButtonElement | undefined;
  let request = 0;

  function status(text: string, error = false): void {
    if (!notice) return;
    notice.textContent = text;
    notice.toggleAttribute("data-error", error);
  }

  function show(timeline: BattleTimeline, metrics?: string): void {
    current = timeline;
    if (heading) heading.textContent = timeline.source.label;
    const details = assumptionRows(timeline.provenance);
    if (summary) {
      const source =
        timeline.source.kind === "observation" ? "実測" : "シミュレーション";
      const notes = [timeline.source.notes ?? []].flat();
      summary.textContent = [
        source,
        metrics,
        details.length > 0 && `計算条件 ${details.length}件`,
        timeline.source.url,
        ...notes,
      ]
        .filter(Boolean)
        .join(" · ");
    }
    if (assumptions) {
      assumptions.hidden = details.length === 0;
      assumptions.open = false;
      assumptions.querySelector("ul")?.replaceChildren(
        ...details.map((text) => {
          const item = document.createElement("li");
          item.textContent = text;
          return item;
        }),
      );
    }
    if (coverage) {
      coverage.hidden = timeline.coverage.length === 0;
      coverage.open = false;
      const clocks = new Map(timeline.clocks.map((clock) => [clock.id, clock]));
      const items = timeline.coverage.map(
        ({ clock, range, phases: measured, actorId, skillId }) => {
          const item = document.createElement("li");
          const measuredClock = clocks.get(clock);
          if (measuredClock)
            item.textContent = [
              describeTime(measuredClock, range),
              measured.map((phase) => phases[phase]).join("・"),
              actorId,
              skillId,
            ]
              .filter(Boolean)
              .join(" · ");
          return item;
        },
      );
      coverage.querySelector("ul")?.replaceChildren(...items);
    }
    if (rows) {
      const body = document.createDocumentFragment();
      for (const event of timeline.events)
        body.append(timelineRow(event, timeline.clocks));
      rows.replaceChildren(body);
    }
    if (loaded) loaded.hidden = false;
  }

  for (const [kind, button] of [
    ["timeline", openTimeline],
    ["case", openCase],
  ] as const) {
    const input = files?.querySelector<HTMLInputElement>(
      `[data-file-input="${kind}"]`,
    );
    if (!button || !input) continue;
    button.addEventListener("click", () => input.click());
    input.addEventListener("change", async () => {
      const file = input.files?.[0];
      if (!file) return;
      input.value = "";
      const pending = ++request;
      status(`${file.name} を読み込んでいます。`);
      try {
        const text = await file.text();
        if (pending !== request) return;
        const data: unknown = JSON.parse(text);
        if (kind === "case") {
          const { timeline, summary } = runBattleCase(data);
          const { durationMs, totalDamage, damagePerSecond } = summary;
          show(
            timeline,
            `${durationMs / second}秒 · 総ダメージ ${number.format(totalDamage)} · 平均DPS ${number.format(damagePerSecond)}`,
          );
        } else {
          show(readBattleTimeline(data));
        }
        opener = button;
        status(
          `${file.name} を読み込みました。${current?.events.length ?? 0}件。`,
        );
      } catch (error) {
        if (pending !== request) return;
        const reason =
          error instanceof SyntaxError
            ? "JSONの形式を確認してください。"
            : error instanceof Error
              ? error.message
              : String(error);
        status(`${file.name} を読み込めません。${reason}`, true);
      }
    });
  }

  saveSimulation?.addEventListener("click", () => {
    if (!simulation) return;
    const query = new URLSearchParams();
    writeSimulationQuery(query, simulation, false);
    const seconds = simulation.duration / second;
    const result = simulate(scenarioFromSelection(simulation), { trace: true });
    const timeline = timelineFromSimulation(result, {
      id: `simulation-${seconds}s`,
      label: `${seconds}秒の計算結果`,
      duration: simulation.duration,
      provenance: { query: query.toString() },
    });
    saveTimeline(timeline);
  });
  saveLoaded?.addEventListener("click", () => {
    if (current) saveTimeline(current);
  });
  closeLoaded?.addEventListener("click", () => {
    request += 1;
    current = undefined;
    if (loaded) loaded.hidden = true;
    rows?.replaceChildren();
    status("");
    opener?.focus();
  });

  return {
    setSimulation(selection: SimulationSelection) {
      simulation = selection;
      if (saveSimulation) saveSimulation.disabled = false;
    },
    clearSimulation() {
      simulation = undefined;
      if (saveSimulation) saveSimulation.disabled = true;
    },
  };
}
