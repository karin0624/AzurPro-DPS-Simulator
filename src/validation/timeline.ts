export type JsonValue =
  | string
  | number
  | boolean
  | null
  | readonly JsonValue[]
  | { readonly [key: string]: JsonValue };

export type TimelineRange = readonly [start: number, end: number];
export const timelinePhases = [
  "input",
  "activation",
  "hit",
  "effect",
  "switch",
  "state",
] as const;
export type TimelinePhase = (typeof timelinePhases)[number];

export type TimelineClock = {
  id: string;
  unit: "ms" | "frame";
  framesPerSecond?: number;
};

export type TimelineIdentity = { actorId: string; skillId: string };

export type TimelineEvent = TimelineIdentity & {
  id: string;
  phase: TimelinePhase;
  time: Readonly<Record<string, TimelineRange>>;
  status?: "confirmed" | "candidate" | "absent";
  alternatives?: readonly TimelineIdentity[];
  inputId?: string;
  parentId?: string;
  concurrentGroup?: string;
  after?: readonly string[];
  label?: string;
  evidence?: readonly string[];
  details?: Readonly<Record<string, JsonValue>>;
};

export type TimelineCoverage = {
  clock: string;
  range: TimelineRange;
  phases: readonly TimelinePhase[];
  actorId?: string;
  skillId?: string;
};

export type BattleTimeline = {
  version: 1;
  id: string;
  source: {
    kind: "observation" | "simulation";
    label: string;
    url?: string;
    notes?: string | readonly string[];
  };
  provenance?: Readonly<Record<string, JsonValue>>;
  clocks: readonly TimelineClock[];
  coverage: readonly TimelineCoverage[];
  events: readonly TimelineEvent[];
};

const phases = new Set<string>(timelinePhases);
const statuses = new Set(["confirmed", "candidate", "absent"]);

function invalid(path: string, expectation: string): never {
  throw new Error(`${path}: ${expectation}`);
}

function object(value: unknown, path: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    invalid(path, "expected an object");
  return value as Record<string, unknown>;
}

function array(value: unknown, path: string): unknown[] {
  if (!Array.isArray(value)) invalid(path, "expected an array");
  return value;
}

function requiredText(value: unknown, path: string): string {
  if (typeof value !== "string" || value.trim() === "")
    invalid(path, "expected a nonempty string");
  return value;
}

function optionalText(value: unknown, path: string): void {
  if (value !== undefined) requiredText(value, path);
}

function strings(value: unknown, path: string): string[] {
  return array(value, path).map((part, index) =>
    requiredText(part, `${path}[${index}]`),
  );
}

function number(value: unknown, path: string): number {
  if (typeof value !== "number" || !Number.isFinite(value))
    invalid(path, "expected a finite number");
  return value;
}

function range(
  value: unknown,
  path: string,
  unit: TimelineClock["unit"],
): void {
  const pair = array(value, path);
  if (pair.length !== 2) invalid(path, "expected [start, end]");
  const start = number(pair[0], `${path}[0]`);
  const end = number(pair[1], `${path}[1]`);
  if (start > end) invalid(path, "start must be at or before end");
  if (
    unit === "frame" &&
    (!Number.isSafeInteger(start) || !Number.isSafeInteger(end))
  )
    invalid(path, "frame bounds must be integers");
}

function identity(value: Record<string, unknown>, path: string): void {
  requiredText(value.actorId, `${path}.actorId`);
  requiredText(value.skillId, `${path}.skillId`);
}

function json(value: unknown, path: string, parents: Set<object>): void {
  if (typeof value === "string" || typeof value === "boolean" || value === null)
    return;
  if (typeof value === "number") {
    number(value, path);
    return;
  }
  if (typeof value !== "object") invalid(path, "expected a JSON value");
  if (parents.has(value)) invalid(path, "JSON values cannot contain cycles");
  parents.add(value);
  for (const [key, child] of Object.entries(value))
    json(child, `${path}.${key}`, parents);
  parents.delete(value);
}

export function parseTimeline(value: unknown): BattleTimeline {
  const timeline = object(value, "timeline");
  if (timeline.version !== 1) invalid("timeline.version", "expected 1");
  requiredText(timeline.id, "timeline.id");
  const source = object(timeline.source, "timeline.source");
  if (source.kind !== "observation" && source.kind !== "simulation")
    invalid("timeline.source.kind", "expected observation or simulation");
  requiredText(source.label, "timeline.source.label");
  optionalText(source.url, "timeline.source.url");
  if (Array.isArray(source.notes))
    strings(source.notes, "timeline.source.notes");
  else optionalText(source.notes, "timeline.source.notes");
  if (timeline.provenance !== undefined)
    json(
      object(timeline.provenance, "timeline.provenance"),
      "timeline.provenance",
      new Set(),
    );

  const clocks = new Map<string, TimelineClock["unit"]>();
  for (const [index, raw] of array(
    timeline.clocks,
    "timeline.clocks",
  ).entries()) {
    const path = `timeline.clocks[${index}]`;
    const clock = object(raw, path);
    const id = requiredText(clock.id, `${path}.id`);
    if (clocks.has(id)) invalid(`${path}.id`, "duplicate clock ID");
    if (clock.unit !== "ms" && clock.unit !== "frame")
      invalid(`${path}.unit`, "expected ms or frame");
    if (
      clock.framesPerSecond !== undefined &&
      (clock.unit !== "frame" ||
        number(clock.framesPerSecond, `${path}.framesPerSecond`) <= 0)
    )
      invalid(
        `${path}.framesPerSecond`,
        "expected a positive rate on a frame clock",
      );
    clocks.set(id, clock.unit);
  }

  for (const [index, raw] of array(
    timeline.coverage,
    "timeline.coverage",
  ).entries()) {
    const path = `timeline.coverage[${index}]`;
    const coverage = object(raw, path);
    const unit = clocks.get(requiredText(coverage.clock, `${path}.clock`));
    if (!unit) invalid(`${path}.clock`, "unknown clock ID");
    range(coverage.range, `${path}.range`, unit);
    const included = strings(coverage.phases, `${path}.phases`);
    if (included.length === 0 || included.some((phase) => !phases.has(phase)))
      invalid(`${path}.phases`, "expected one or more known phases");
    optionalText(coverage.actorId, `${path}.actorId`);
    optionalText(coverage.skillId, `${path}.skillId`);
  }

  const events = new Map<string, Record<string, unknown>>();
  for (const [index, raw] of array(
    timeline.events,
    "timeline.events",
  ).entries()) {
    const path = `timeline.events[${index}]`;
    const event = object(raw, path);
    const id = requiredText(event.id, `${path}.id`);
    if (events.has(id)) invalid(`${path}.id`, "duplicate event ID");
    identity(event, path);
    if (typeof event.phase !== "string" || !phases.has(event.phase))
      invalid(`${path}.phase`, "unknown phase");
    const time = object(event.time, `${path}.time`);
    for (const [clock, bounds] of Object.entries(time)) {
      const unit = clocks.get(clock);
      if (!unit) invalid(`${path}.time.${clock}`, "unknown clock ID");
      range(bounds, `${path}.time.${clock}`, unit);
    }
    if (
      event.status !== undefined &&
      (typeof event.status !== "string" || !statuses.has(event.status))
    )
      invalid(`${path}.status`, "unknown status");
    if (
      event.status === "absent" &&
      Object.keys(time).length === 0 &&
      event.parentId === undefined
    )
      invalid(
        `${path}.time`,
        "absence requires a time range or a parent event",
      );
    if (event.alternatives !== undefined) {
      if (event.status !== "candidate")
        invalid(
          `${path}.alternatives`,
          "alternatives require candidate status",
        );
      for (const [index, choice] of array(
        event.alternatives,
        `${path}.alternatives`,
      ).entries()) {
        const choicePath = `${path}.alternatives[${index}]`;
        identity(object(choice, choicePath), choicePath);
      }
    }
    optionalText(event.inputId, `${path}.inputId`);
    optionalText(event.parentId, `${path}.parentId`);
    optionalText(event.concurrentGroup, `${path}.concurrentGroup`);
    optionalText(event.label, `${path}.label`);
    if (event.evidence !== undefined)
      strings(event.evidence, `${path}.evidence`);
    if (event.details !== undefined)
      json(
        object(event.details, `${path}.details`),
        `${path}.details`,
        new Set(),
      );
    if (event.after !== undefined) {
      for (const previous of strings(event.after, `${path}.after`)) {
        if (!events.has(previous))
          invalid(
            `${path}.after`,
            `event ${previous} must precede ${id} in the list`,
          );
      }
    }
    events.set(id, event);
  }

  for (const [id, event] of events) {
    if (event.inputId !== undefined) {
      const input = events.get(event.inputId as string);
      if (
        input?.phase !== "input" ||
        input.status === "absent" ||
        (event.phase !== "activation" && event.phase !== "switch")
      )
        invalid(
          `timeline.events.${id}.inputId`,
          "expected an activation or switch linked to an input",
        );
    }
    if (event.parentId === undefined) continue;
    const parent = events.get(event.parentId as string);
    if (
      parent?.phase !== "activation" ||
      parent.status === "absent" ||
      (event.phase !== "hit" && event.phase !== "effect")
    )
      invalid(
        `timeline.events.${id}.parentId`,
        "expected a hit or effect linked to an activation",
      );
  }
  return value as BattleTimeline;
}
