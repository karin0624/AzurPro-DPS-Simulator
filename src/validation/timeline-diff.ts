import {
  type BattleTimeline,
  type JsonValue,
  type TimelineClock,
  type TimelineEvent,
  type TimelineIdentity,
  type TimelinePhase,
  type TimelineRange,
  timelinePhases,
} from "./timeline.ts";
import { alignIdentities } from "./timeline-alignment.ts";

type Side = "left" | "right";
type Confidence = "confirmed" | "candidate" | "ambiguous";
type Order = "ordered" | "unordered" | "inverted" | "indeterminate";

export type TimelineDifference = {
  kind:
    | "substitution"
    | "left-only"
    | "right-only"
    | "inversion"
    | "order-unknown"
    | "explicit-absence"
    | "ambiguous";
  phases: TimelinePhase[];
  leftIds: string[];
  rightIds: string[];
};

type ClockComparison = {
  clock: string;
  unit: TimelineClock["unit"];
  window?: string;
  left: TimelineRange;
  right: TimelineRange;
  delta: TimelineRange;
  gap: number;
  tolerance: number;
};

export type TimelineMatch = {
  leftId: string;
  rightId: string;
  phase: TimelinePhase;
  confidence: Confidence;
  order: Order;
  timing: {
    status: "within-tolerance" | "outside-tolerance" | "unavailable";
    clocks: ClockComparison[];
  };
};

export type TimelineUncompared = {
  side: Side;
  eventId: string;
  reason:
    | "outside-coverage"
    | "candidate"
    | "parent-unmatched"
    | "absence-unverified";
};

type AbsenceComparison = {
  side: Side;
  eventId: string;
  status: "supported" | "contradicted" | "unverified";
  counterpartIds: string[];
};

type EffectDifference = {
  leftId: string;
  rightId: string;
  field: string;
  left: JsonValue;
  right: JsonValue;
};

type Pair = {
  left: TimelineEvent;
  right: TimelineEvent;
  confidence: Confidence;
  order: Order;
};

type Snapshot = {
  timeline: BattleTimeline;
  events: ReadonlyMap<string, TimelineEvent>;
  indices: ReadonlyMap<string, number>;
};

function snapshot(timeline: BattleTimeline): Snapshot {
  return {
    timeline,
    events: new Map(timeline.events.map((event) => [event.id, event])),
    indices: new Map(timeline.events.map((event, index) => [event.id, index])),
  };
}

const confirmed = (event: TimelineEvent) =>
  event.status === undefined || event.status === "confirmed";

function identity(event: TimelineIdentity, phase: TimelinePhase): string {
  return JSON.stringify([phase, event.actorId, event.skillId]);
}

function key(event: TimelineEvent): string {
  return identity(event, event.phase);
}

function possibilities(event: TimelineEvent): string[] {
  return [
    key(event),
    ...(event.alternatives ?? []).map((alt) => identity(alt, event.phase)),
  ];
}

function indexOf(snapshot: Snapshot, event: TimelineEvent) {
  return snapshot.indices.get(event.id) ?? -1;
}

function anchorPosition(
  anchors: readonly Pair[],
  moved: Pair,
  side: Side,
  snapshot: Snapshot,
): number {
  const at = indexOf(snapshot, moved[side]);
  let low = 0;
  let high = anchors.length;
  while (low < high) {
    const center = Math.floor((low + high) / 2);
    if (indexOf(snapshot, anchors[center][side]) < at) low = center + 1;
    else high = center;
  }
  return low;
}

function sharedClocks(
  left: BattleTimeline,
  right: BattleTimeline,
): TimelineClock[] {
  const clocks = new Map(right.clocks.map((clock) => [clock.id, clock]));
  return left.clocks.flatMap((clock) => {
    const other = clocks.get(clock.id);
    if (!other || clock.unit !== other.unit) return [];
    if (
      clock.framesPerSecond !== undefined &&
      other.framesPerSecond !== undefined &&
      clock.framesPerSecond !== other.framesPerSecond
    )
      return [];
    return [clock.framesPerSecond === undefined ? other : clock];
  });
}

function eventRange(
  event: TimelineEvent,
  clock: string,
): TimelineRange | undefined {
  return Object.hasOwn(event.time, clock) ? event.time[clock] : undefined;
}

function compareTiming(
  pair: Pair,
  clocks: readonly TimelineClock[],
  toleranceMs: number,
): TimelineMatch["timing"] {
  const comparisons = clocks.flatMap(({ id, unit, framesPerSecond }) => {
    const left = eventRange(pair.left, id);
    const right = eventRange(pair.right, id);
    if (!left || !right) return [];
    const delta: TimelineRange = [right[0] - left[1], right[1] - left[0]];
    const gap = delta[0] > 0 ? delta[0] : Math.min(delta[1], 0);
    const tolerance =
      unit === "ms"
        ? toleranceMs
        : (toleranceMs * (framesPerSecond ?? 0)) / 1_000;
    return [{ clock: id, unit, left, right, delta, gap, tolerance }];
  });
  const leftStart = eventRange(pair.left, "elapsed");
  const rightStart = eventRange(pair.right, "elapsed");
  const leftWindows = detailsObject(pair.left.details?.timing);
  const rightWindows = detailsObject(pair.right.details?.timing);
  if (
    leftStart &&
    rightStart &&
    leftWindows &&
    rightWindows &&
    clocks.some(({ id, unit }) => id === "elapsed" && unit === "ms")
  ) {
    for (const window of [
      "endAt",
      "transitionReferenceAt",
      "skillInputAt",
      "attackInputAt",
      "resonanceInputAt",
      "battleClockPause",
    ]) {
      const leftTime = leftWindows[window];
      const rightTime = rightWindows[window];
      if (typeof leftTime !== "number" || typeof rightTime !== "number")
        continue;
      const left: TimelineRange =
        window === "battleClockPause"
          ? [leftTime, leftTime]
          : [leftTime - leftStart[1], leftTime - leftStart[0]];
      const right: TimelineRange =
        window === "battleClockPause"
          ? [rightTime, rightTime]
          : [rightTime - rightStart[1], rightTime - rightStart[0]];
      const delta: TimelineRange = [right[0] - left[1], right[1] - left[0]];
      const gap = delta[0] > 0 ? delta[0] : Math.min(delta[1], 0);
      const comparison: ClockComparison = {
        clock: "elapsed",
        unit: "ms",
        window,
        left,
        right,
        delta,
        gap,
        tolerance: toleranceMs,
      };
      comparisons.push(comparison);
    }
  }
  return {
    status:
      comparisons.length === 0
        ? "unavailable"
        : comparisons.some(({ gap, tolerance }) => Math.abs(gap) > tolerance)
          ? "outside-tolerance"
          : "within-tolerance",
    clocks: comparisons,
  };
}

function detailsObject(
  value: JsonValue | undefined,
): Readonly<Record<string, JsonValue>> | undefined {
  if (
    value === undefined ||
    value === null ||
    typeof value !== "object" ||
    Array.isArray(value)
  )
    return;
  return value as Readonly<Record<string, JsonValue>>;
}

function coversRange(outer: TimelineRange, inner: TimelineRange): boolean {
  return outer[0] <= inner[0] && outer[1] >= inner[1];
}

function covered(
  event: TimelineEvent,
  timeline: BattleTimeline,
  ranges: ReadonlyMap<string, TimelineRange>,
): boolean {
  for (const [clock, extent] of ranges) {
    const windows = timeline.coverage
      .filter(
        (window) =>
          window.clock === clock &&
          window.phases.includes(event.phase) &&
          (!window.actorId || window.actorId === event.actorId) &&
          (!window.skillId || window.skillId === event.skillId),
      )
      .sort((left, right) => left.range[0] - right.range[0]);
    let through = extent[0];
    for (const { range } of windows) {
      if (range[1] < through) continue;
      if (range[0] > through) break;
      through = range[1];
      if (through >= extent[1]) return true;
    }
  }
  return false;
}

function isCovered(
  event: TimelineEvent,
  other: BattleTimeline,
  clocks: readonly TimelineClock[],
  previous?: TimelineEvent,
  next?: TimelineEvent,
): boolean {
  const ranges = new Map<string, TimelineRange>();
  if (previous && next) {
    for (const { id } of other.clocks) {
      const start = eventRange(previous, id);
      const end = eventRange(next, id);
      if (start && end && start[1] < end[0]) ranges.set(id, [start[0], end[1]]);
    }
    if (ranges.size) return covered(event, other, ranges);
  }
  for (const clock of clocks) {
    const extent = eventRange(event, clock.id);
    if (extent) ranges.set(clock.id, extent);
  }
  return covered(event, other, ranges);
}

function explicitlyAfter(
  snapshot: Snapshot,
  first: TimelineEvent,
  second: TimelineEvent,
): boolean {
  const pending = [...(second.after ?? [])];
  const visited = new Set<string>();
  const index = indexOf(snapshot, first);
  while (pending.length) {
    const id = pending.pop();
    if (id === undefined || visited.has(id)) continue;
    if (id === first.id) return true;
    visited.add(id);
    if ((snapshot.indices.get(id) ?? -1) > index)
      pending.push(...(snapshot.events.get(id)?.after ?? []));
  }
  return false;
}

type Relation = "before" | "after" | "unordered" | "unknown";

function relativeOrder(
  snapshot: Snapshot,
  first: TimelineEvent,
  second: TimelineEvent,
): Relation {
  const listed = indexOf(snapshot, first) < indexOf(snapshot, second);
  if (listed && explicitlyAfter(snapshot, first, second)) return "before";
  if (!listed && explicitlyAfter(snapshot, second, first)) return "after";
  if (first.concurrentGroup && first.concurrentGroup === second.concurrentGroup)
    return "unordered";
  if (snapshot.timeline.source.kind === "simulation")
    return listed ? "before" : "after";
  let comparable = false;
  let before = false;
  let after = false;
  for (const [clock, left] of Object.entries(first.time)) {
    const right = eventRange(second, clock);
    if (!right) continue;
    comparable = true;
    before ||= left[1] < right[0];
    after ||= right[1] < left[0];
  }
  if (before && !after) return "before";
  if (after && !before) return "after";
  if (comparable) return "unknown";
  return listed ? "before" : "after";
}

function namedGroups(
  events: readonly TimelineEvent[],
  identityKey = key,
): Map<string, TimelineEvent[]> {
  const named = new Map<string, TimelineEvent[]>();
  for (const event of events) {
    const name = identityKey(event);
    const group = named.get(name);
    if (group) group.push(event);
    else named.set(name, [event]);
  }
  return named;
}

function indexKey(
  left: TimelineEvent[],
  right: TimelineEvent[],
): (event: TimelineEvent) => string {
  const hasIndex = ({ details, phase }: TimelineEvent) =>
    phase === "hit" && Number.isSafeInteger(details?.index);
  if (!left.some(hasIndex) || !right.some(hasIndex)) return key;
  const leftGroups = namedGroups(left);
  const rightGroups = namedGroups(right);
  const indexed = new Set<string>();
  for (const [name, events] of leftGroups) {
    const opposite = rightGroups.get(name);
    if (opposite && events.every(hasIndex) && opposite.every(hasIndex))
      indexed.add(name);
  }
  return (event) => {
    const name = key(event);
    return indexed.has(name) ? `${name}:${event.details?.index}` : name;
  };
}

function clockOrderConflicts(
  snapshot: Snapshot,
  events: readonly TimelineEvent[],
): boolean {
  if (snapshot.timeline.source.kind === "simulation") return false;
  const latest = new Map<string, number>();
  for (const event of events) {
    for (const [clock, [start, end]] of Object.entries(event.time)) {
      const recent = latest.get(clock) ?? -Infinity;
      if (end < recent) return true;
      latest.set(clock, Math.max(start, recent));
    }
  }
  return false;
}

function sameValue(left: JsonValue, right: JsonValue): boolean {
  if (left === right) return true;
  if (
    left === null ||
    right === null ||
    typeof left !== "object" ||
    typeof right !== "object"
  )
    return false;
  if (Array.isArray(left) !== Array.isArray(right)) return false;
  const leftEntries = Object.entries(left);
  const rightValues = right as Readonly<Record<string, JsonValue>>;
  return (
    leftEntries.length === Object.keys(right).length &&
    leftEntries.every(
      ([name, value]) =>
        Object.hasOwn(right, name) && sameValue(value, rightValues[name]),
    )
  );
}

const effectFields = new Set([
  "before",
  "after",
  "damage",
  "breakDamage",
  "duringBreak",
  "stance",
  "stanceBefore",
  "stanceAfter",
  "stanceDamage",
  "marks",
  "marksBefore",
  "marksAfter",
  "lastObtainedMark",
  "buffs",
  "modifiers",
]);

function compareEffects(pair: Pair): EffectDifference[] {
  if (
    pair.confidence !== "confirmed" ||
    !pair.left.details ||
    !pair.right.details
  )
    return [];
  const right = pair.right.details;
  const difference = (
    field: string,
    left: JsonValue,
    right: JsonValue,
  ): EffectDifference => ({
    leftId: pair.left.id,
    rightId: pair.right.id,
    field,
    left,
    right,
  });
  return Object.entries(pair.left.details).flatMap(([field, left]) => {
    if (!effectFields.has(field) || !Object.hasOwn(right, field)) return [];
    const value = right[field];
    if (
      field === "marks" ||
      field === "marksBefore" ||
      field === "marksAfter"
    ) {
      const leftMarks = detailsObject(left);
      const rightMarks = detailsObject(value);
      if (leftMarks && rightMarks)
        return Object.entries(leftMarks).flatMap(([element, count]) =>
          Object.hasOwn(rightMarks, element) &&
          !sameValue(count, rightMarks[element])
            ? [difference(`${field}.${element}`, count, rightMarks[element])]
            : [],
        );
    }
    return sameValue(left, value) ? [] : [difference(field, left, value)];
  });
}

function parentGroups(
  events: readonly TimelineEvent[],
  phase: "hit" | "effect",
): Map<string, TimelineEvent[]> {
  const groups = new Map<string, TimelineEvent[]>();
  for (const event of events) {
    if (event.phase !== phase) continue;
    const parent = event.parentId ?? "";
    const group = groups.get(parent);
    if (group) group.push(event);
    else groups.set(parent, [event]);
  }
  return groups;
}

export function diffTimelines(
  left: BattleTimeline,
  right: BattleTimeline,
  options: { timingToleranceMs?: number } = {},
) {
  const tolerance = options.timingToleranceMs ?? 0;
  if (!Number.isFinite(tolerance) || tolerance < 0)
    throw new Error("timingToleranceMs must be a finite nonnegative number");
  const clocks = sharedClocks(left, right);
  const leftSnapshot = snapshot(left);
  const rightSnapshot = snapshot(right);
  const pairs: Pair[] = [];
  const differences: TimelineDifference[] = [];
  const uncompared: TimelineUncompared[] = [];
  const absences: AbsenceComparison[] = [];
  const leftHandled = new Set<string>();
  const rightHandled = new Set<string>();
  const leftUnresolvedChildren = new Set<string>();
  const rightUnresolvedChildren = new Set<string>();
  const coveredGaps: { left: TimelineEvent[]; right: TimelineEvent[] }[] = [];

  function addPair(
    left: TimelineEvent,
    right: TimelineEvent,
    confidence: Confidence,
  ): Pair {
    leftHandled.add(left.id);
    rightHandled.add(right.id);
    const pair: Pair = {
      left,
      right,
      confidence,
      order: confidence === "confirmed" ? "ordered" : "indeterminate",
    };
    pairs.push(pair);
    return pair;
  }

  function difference(
    kind: TimelineDifference["kind"],
    leftEvents: readonly TimelineEvent[],
    rightEvents: readonly TimelineEvent[],
  ): void {
    differences.push({
      kind,
      phases: [
        ...new Set([...leftEvents, ...rightEvents].map(({ phase }) => phase)),
      ],
      leftIds: leftEvents.map(({ id }) => id),
      rightIds: rightEvents.map(({ id }) => id),
    });
    for (const { id } of leftEvents) leftHandled.add(id);
    for (const { id } of rightEvents) rightHandled.add(id);
  }

  function checkOrder(first: Pair, second: Pair, sameIdentity: boolean): void {
    const leftOrder = relativeOrder(leftSnapshot, first.left, second.left);
    const rightOrder = relativeOrder(rightSnapshot, first.right, second.right);
    const flexible = [leftOrder, rightOrder].some(
      (order) => order === "unordered" || order === "unknown",
    );
    if (flexible && sameIdentity) {
      first.confidence = second.confidence = "ambiguous";
      first.order = second.order = "indeterminate";
      difference(
        "ambiguous",
        [first.left, second.left],
        [first.right, second.right],
      );
      return;
    }
    if (first.confidence !== "confirmed" || second.confidence !== "confirmed")
      return;
    if (leftOrder === "unordered" || rightOrder === "unordered") {
      if (first.order === "ordered") first.order = "unordered";
      if (second.order === "ordered") second.order = "unordered";
    } else if (leftOrder === "unknown" || rightOrder === "unknown") {
      if (first.order !== "inverted") first.order = "indeterminate";
      if (second.order !== "inverted") second.order = "indeterminate";
      difference(
        "order-unknown",
        [first.left, second.left],
        [first.right, second.right],
      );
    } else if (leftOrder !== rightOrder) {
      first.order = "inverted";
      second.order = "inverted";
      difference(
        "inversion",
        [first.left, second.left],
        [first.right, second.right],
      );
    }
  }

  function compareLane(
    leftEvents: readonly TimelineEvent[],
    rightEvents: readonly TimelineEvent[],
  ) {
    const leftConfirmed = leftEvents.filter(confirmed);
    const rightConfirmed = rightEvents.filter(confirmed);
    const exactKey = indexKey(leftConfirmed, rightConfirmed);
    const { matches, ambiguousLeft, ambiguousRight } = alignIdentities(
      leftConfirmed.map(exactKey),
      rightConfirmed.map(exactKey),
    );
    const anchors: Pair[] = [];
    for (const { left, right } of matches) {
      const ambiguous = ambiguousLeft.has(left) || ambiguousRight.has(right);
      const pair = addPair(
        leftConfirmed[left],
        rightConfirmed[right],
        ambiguous ? "ambiguous" : "confirmed",
      );
      if (!ambiguous) anchors.push(pair);
    }
    const leftAmbiguity = namedGroups(
      [...ambiguousLeft].map((index) => leftConfirmed[index]),
      exactKey,
    );
    const rightAmbiguity = namedGroups(
      [...ambiguousRight].map((index) => rightConfirmed[index]),
      exactKey,
    );
    for (const [name, events] of leftAmbiguity)
      difference("ambiguous", events, rightAmbiguity.get(name) ?? []);

    const leftResidual = namedGroups(
      leftConfirmed.filter(({ id }) => !leftHandled.has(id)),
      exactKey,
    );
    const rightResidual = namedGroups(
      rightConfirmed.filter(({ id }) => !rightHandled.has(id)),
      exactKey,
    );
    const moved: Pair[] = [];
    const leftIdentities = namedGroups(leftConfirmed, exactKey);
    const rightIdentities = namedGroups(rightConfirmed, exactKey);
    for (const [name, events] of leftResidual) {
      const opposite = rightResidual.get(name);
      if (!opposite) continue;
      if (
        leftIdentities.get(name)?.length === 1 &&
        rightIdentities.get(name)?.length === 1
      )
        moved.push(addPair(events[0], opposite[0], "confirmed"));
      else difference("ambiguous", events, opposite);
    }

    const inspected = new Set<string>();
    const comparePair = (one: Pair, two: Pair) => {
      const [first, second] =
        indexOf(leftSnapshot, one.left) < indexOf(leftSnapshot, two.left)
          ? [one, two]
          : [two, one];
      const key = JSON.stringify([first.left.id, second.left.id]);
      if (inspected.has(key)) return;
      inspected.add(key);
      checkOrder(first, second, exactKey(first.left) === exactKey(second.left));
    };
    const byLeft = [...anchors, ...moved].sort(
      (one, two) =>
        indexOf(leftSnapshot, one.left) - indexOf(leftSnapshot, two.left),
    );
    for (let index = 1; index < byLeft.length; index++)
      comparePair(byLeft[index - 1], byLeft[index]);
    const byRight = [...byLeft].sort(
      (one, two) =>
        indexOf(rightSnapshot, one.right) - indexOf(rightSnapshot, two.right),
    );
    if (
      clockOrderConflicts(
        leftSnapshot,
        byLeft.map(({ left }) => left),
      ) ||
      clockOrderConflicts(
        rightSnapshot,
        byRight.map(({ right }) => right),
      )
    ) {
      for (const [index, first] of byLeft.entries()) {
        for (let next = index + 1; next < byLeft.length; next++) {
          const second = byLeft[next];
          const leftOrder = relativeOrder(
            leftSnapshot,
            first.left,
            second.left,
          );
          const rightOrder = relativeOrder(
            rightSnapshot,
            first.right,
            second.right,
          );
          if (
            (leftOrder === "before" && rightOrder === "after") ||
            (leftOrder === "after" && rightOrder === "before")
          )
            comparePair(first, second);
        }
      }
    }
    const linearOrder =
      left.source.kind === "simulation" &&
      right.source.kind === "simulation" &&
      !byLeft.some(
        ({ left, right }) => left.concurrentGroup || right.concurrentGroup,
      );
    const inverted = new Int32Array(anchors.length + 1);
    for (const move of moved) {
      const leftAt = anchorPosition(anchors, move, "left", leftSnapshot);
      const rightAt = anchorPosition(anchors, move, "right", rightSnapshot);
      const start = Math.min(leftAt, rightAt);
      const end = Math.max(leftAt, rightAt);
      if (linearOrder && start < end) {
        comparePair(move, anchors[start]);
        inverted[start]++;
        inverted[end]--;
      } else {
        for (let index = start; index < end; index++)
          comparePair(move, anchors[index]);
      }
    }
    let inversions = 0;
    for (const [index, anchor] of anchors.entries()) {
      inversions += inverted[index];
      if (inversions > 0) anchor.order = "inverted";
    }

    const gapAnchors = anchors.filter(
      ({ confidence }) => confidence === "confirmed",
    );
    let leftStart = 0;
    let rightStart = 0;
    for (let index = 0; index <= gapAnchors.length; index++) {
      const previous = gapAnchors[index - 1];
      const next = gapAnchors[index];
      let leftEnd = leftStart;
      let rightEnd = rightStart;
      while (
        leftEnd < leftEvents.length &&
        leftEvents[leftEnd].id !== next?.left.id
      )
        leftEnd++;
      while (
        rightEnd < rightEvents.length &&
        rightEvents[rightEnd].id !== next?.right.id
      )
        rightEnd++;
      const leftGap = leftEvents
        .slice(leftStart, leftEnd)
        .filter(({ id }) => !leftHandled.has(id));
      const rightGap = rightEvents
        .slice(rightStart, rightEnd)
        .filter(({ id }) => !rightHandled.has(id));
      const leftPositive = leftGap.filter(({ status }) => status !== "absent");
      const rightPositive = rightGap.filter(
        ({ status }) => status !== "absent",
      );
      const leftOptions = new Map<TimelineEvent, Set<TimelineEvent>>();
      const rightOptions = new Map<TimelineEvent, Set<TimelineEvent>>();
      const register = (left: TimelineEvent, right: TimelineEvent) => {
        if (
          !possibilities(left).some((identity) =>
            possibilities(right).includes(identity),
          )
        )
          return;
        const choicesOfLeft = leftOptions.get(left) ?? new Set<TimelineEvent>();
        const choicesOfRight =
          rightOptions.get(right) ?? new Set<TimelineEvent>();
        choicesOfLeft.add(right);
        choicesOfRight.add(left);
        leftOptions.set(left, choicesOfLeft);
        rightOptions.set(right, choicesOfRight);
      };
      for (const event of leftPositive.filter(
        ({ status }) => status === "candidate",
      ))
        for (const other of rightPositive) register(event, other);
      for (const event of rightPositive.filter(
        ({ status }) => status === "candidate",
      ))
        for (const other of leftPositive) register(other, event);
      const unresolvedLeft = new Set<TimelineEvent>();
      const unresolvedRight = new Set<TimelineEvent>();
      for (const [event, targets] of leftOptions) {
        const [target] = targets;
        if (targets.size === 1 && rightOptions.get(target)?.size === 1)
          addPair(event, target, "candidate");
        else {
          unresolvedLeft.add(event);
          for (const possible of targets) unresolvedRight.add(possible);
        }
      }
      if (unresolvedLeft.size)
        difference("ambiguous", [...unresolvedLeft], [...unresolvedRight]);

      const leftMissing = leftPositive.filter(
        (event) => confirmed(event) && !leftHandled.has(event.id),
      );
      const rightMissing = rightPositive.filter(
        (event) => confirmed(event) && !rightHandled.has(event.id),
      );
      const leftCovered = leftMissing.filter((event) =>
        isCovered(event, right, clocks, previous?.right, next?.right),
      );
      const rightCovered = rightMissing.filter((event) =>
        isCovered(event, left, clocks, previous?.left, next?.left),
      );
      if (leftCovered.length || rightCovered.length)
        coveredGaps.push({ left: leftCovered, right: rightCovered });
      leftStart = leftEnd + 1;
      rightStart = rightEnd + 1;
    }
    return [...anchors, ...moved];
  }

  const primaryPhases = new Set<TimelinePhase>([
    "activation",
    "switch",
    "state",
  ]);
  const activations = compareLane(
    left.events.filter(({ phase }) => primaryPhases.has(phase)),
    right.events.filter(({ phase }) => primaryPhases.has(phase)),
  );
  compareLane(
    left.events.filter(({ phase }) => phase === "input"),
    right.events.filter(({ phase }) => phase === "input"),
  );
  const parents = new Map<string, string>();
  for (const pair of activations) {
    if (pair.left.phase !== "activation" || pair.confidence !== "confirmed")
      continue;
    parents.set(pair.left.id, pair.right.id);
  }
  const reversedParents = new Map(
    [...parents].map(([leftId, rightId]) => [rightId, leftId]),
  );

  function assignOrphans(
    groups: Map<string, TimelineEvent[]>,
    opposite: Map<string, TimelineEvent[]>,
    oppositeParents: Map<string, string>,
    snapshot: Snapshot,
    unresolved: Set<string>,
    otherUnresolved: Set<string>,
  ): void {
    const orphans = groups.get("");
    if (!orphans?.length) return;
    const oppositeOrphans = namedGroups(opposite.get("") ?? []);
    const linked = namedGroups(
      [...opposite.entries()].flatMap(([id, events]) =>
        id ? events.filter(confirmed) : [],
      ),
    );
    const remaining: TimelineEvent[] = [];
    for (const event of orphans) {
      const choices = linked.get(key(event)) ?? [];
      const parentIds = new Set(choices.map(({ parentId }) => parentId));
      const [parentId] = parentIds;
      const paired = parentId && oppositeParents.get(parentId);
      if (
        confirmed(event) &&
        !oppositeOrphans.has(key(event)) &&
        parentIds.size === 1 &&
        paired
      ) {
        const children = groups.get(paired) ?? [];
        children.push(event);
        children.sort(
          (left, right) => indexOf(snapshot, left) - indexOf(snapshot, right),
        );
        groups.set(paired, children);
      } else {
        remaining.push(event);
        if (choices.length) {
          unresolved.add(event.id);
          for (const choice of choices) otherUnresolved.add(choice.id);
        }
      }
    }
    groups.set("", remaining);
  }

  for (const phase of ["hit", "effect"] as const) {
    const leftChildren = parentGroups(left.events, phase);
    const rightChildren = parentGroups(right.events, phase);
    assignOrphans(
      leftChildren,
      rightChildren,
      reversedParents,
      leftSnapshot,
      leftUnresolvedChildren,
      rightUnresolvedChildren,
    );
    assignOrphans(
      rightChildren,
      leftChildren,
      parents,
      rightSnapshot,
      rightUnresolvedChildren,
      leftUnresolvedChildren,
    );
    compareLane(leftChildren.get("") ?? [], rightChildren.get("") ?? []);
    for (const [leftId, rightId] of parents) {
      const leftEvents = leftChildren.get(leftId);
      const rightEvents = rightChildren.get(rightId);
      if (leftEvents || rightEvents)
        compareLane(leftEvents ?? [], rightEvents ?? []);
    }
  }

  function compareAbsence(
    absent: TimelineEvent,
    event: TimelineEvent,
    side: Side,
  ): boolean {
    if (!confirmed(event) || key(absent) !== key(event)) return false;
    const parentMatches =
      absent.parentId &&
      event.parentId &&
      (side === "left"
        ? parents.get(absent.parentId) === event.parentId
        : parents.get(event.parentId) === absent.parentId);
    if (absent.parentId && !parentMatches) return false;
    if (parentMatches && Object.keys(absent.time).length === 0) return true;
    return clocks.some(({ id }) => {
      const outer = eventRange(absent, id);
      const inner = eventRange(event, id);
      return outer && inner && coversRange(outer, inner);
    });
  }

  function checkAbsences(
    timeline: BattleTimeline,
    other: BattleTimeline,
    side: Side,
  ): void {
    const declarations = timeline.events.filter(
      ({ status }) => status === "absent",
    );
    if (declarations.length === 0) return;
    const evidence = namedGroups(other.events.filter(confirmed));
    const candidates = other.events.filter(
      ({ status }) => status === "candidate",
    );
    for (const absent of declarations) {
      const observed = evidence.get(key(absent)) ?? [];
      const conflicts = observed.filter((event) =>
        compareAbsence(absent, event, side),
      );
      const handled = side === "left" ? leftHandled : rightHandled;
      if (conflicts.length) {
        if (side === "left")
          difference("explicit-absence", [absent], conflicts);
        else difference("explicit-absence", conflicts, [absent]);
      }
      const status = conflicts.length
        ? "contradicted"
        : !absent.parentId &&
            observed.length === 0 &&
            !candidates.some((candidate) =>
              possibilities(candidate).includes(key(absent)),
            ) &&
            isCovered(absent, other, clocks)
          ? "supported"
          : "unverified";
      if (status === "supported") handled.add(absent.id);
      absences.push({
        side,
        eventId: absent.id,
        status,
        counterpartIds: conflicts.map(({ id }) => id),
      });
    }
  }

  checkAbsences(left, right, "left");
  checkAbsences(right, left, "right");
  for (const gap of coveredGaps) {
    const left = gap.left.filter(
      ({ id }) => !leftHandled.has(id) && !leftUnresolvedChildren.has(id),
    );
    const right = gap.right.filter(
      ({ id }) => !rightHandled.has(id) && !rightUnresolvedChildren.has(id),
    );
    if (
      left.length === 1 &&
      right.length === 1 &&
      left[0].phase === right[0].phase
    ) {
      difference("substitution", left, right);
    } else {
      for (const event of left) difference("left-only", [event], []);
      for (const event of right) difference("right-only", [], [event]);
    }
  }
  for (const [side, timeline, handled] of [
    ["left", left, leftHandled],
    ["right", right, rightHandled],
  ] as const) {
    for (const event of timeline.events) {
      if (handled.has(event.id)) continue;
      const reason =
        event.status === "candidate"
          ? "candidate"
          : event.status === "absent"
            ? "absence-unverified"
            : (side === "left"
                  ? leftUnresolvedChildren
                  : rightUnresolvedChildren
                ).has(event.id) ||
                (event.parentId &&
                  !(side === "left" ? parents : reversedParents).has(
                    event.parentId,
                  ))
              ? "parent-unmatched"
              : "outside-coverage";
      uncompared.push({ side, eventId: event.id, reason });
    }
  }

  pairs.sort(
    (one, two) =>
      indexOf(leftSnapshot, one.left) - indexOf(leftSnapshot, two.left),
  );
  const matches: TimelineMatch[] = pairs.map((pair) => ({
    leftId: pair.left.id,
    rightId: pair.right.id,
    phase: pair.left.phase,
    confidence: pair.confidence,
    order: pair.order,
    timing: compareTiming(pair, clocks, tolerance),
  }));
  const effects = pairs.flatMap(compareEffects);
  function counts(phases: ReadonlySet<TimelinePhase>) {
    const compared = matches.filter(({ phase }) => phases.has(phase));
    const changed = differences.filter((difference) =>
      difference.phases.some((phase) => phases.has(phase)),
    );
    return {
      confirmedMatches: compared.filter(
        ({ confidence }) => confidence === "confirmed",
      ).length,
      uncertainMatches: compared.filter(
        ({ confidence }) => confidence !== "confirmed",
      ).length,
      sequenceDifferences: changed.filter(
        ({ kind }) => kind !== "ambiguous" && kind !== "order-unknown",
      ).length,
      unresolvedDifferences: changed.filter(
        ({ kind }) => kind === "ambiguous" || kind === "order-unknown",
      ).length,
      timingOutsideTolerance: compared.filter(
        ({ confidence, timing }) =>
          confidence === "confirmed" && timing.status === "outside-tolerance",
      ).length,
      uncompared: uncompared.filter(({ side, eventId }) => {
        const event = (
          side === "left" ? leftSnapshot : rightSnapshot
        ).events.get(eventId);
        return event && phases.has(event.phase);
      }).length,
    };
  }
  return {
    leftId: left.id,
    rightId: right.id,
    coverage: {
      left: left.coverage,
      right: right.coverage,
      sharedClocks: clocks,
    },
    matches,
    differences,
    uncompared,
    absences,
    effects,
    summary: {
      ...counts(primaryPhases),
      effectDifferences: effects.length,
      byPhase: Object.fromEntries(
        timelinePhases.map((phase) => [phase, counts(new Set([phase]))]),
      ),
    },
  };
}

export type TimelineDiff = ReturnType<typeof diffTimelines>;
