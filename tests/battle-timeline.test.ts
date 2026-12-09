import assert from "node:assert/strict";
import test from "node:test";
import { scenarioWithParty } from "../src/simulation/preset.ts";
import { simulate } from "../src/simulation/simulate.ts";
import {
  type BattleTimeline,
  parseTimeline,
  type TimelineEvent,
  timelinePhases,
} from "../src/validation/timeline.ts";
import { diffTimelines } from "../src/validation/timeline-diff.ts";
import { timelineFromSimulation } from "../src/validation/timeline-simulation.ts";

function action(
  id: string,
  skillId: string,
  at: number,
  attributes: Partial<TimelineEvent> = {},
): TimelineEvent {
  return {
    id,
    actorId: "rubina",
    skillId,
    phase: "activation",
    time: { battle: [at, at] },
    ...attributes,
  };
}

function timeline(
  id: string,
  events: readonly TimelineEvent[],
  attributes: Partial<BattleTimeline> = {},
): BattleTimeline {
  return parseTimeline({
    version: 1,
    id,
    source: { kind: "simulation", label: id },
    clocks: [{ id: "battle", unit: "ms" }],
    coverage: [{ clock: "battle", range: [0, 10_000], phases: timelinePhases }],
    events,
    ...attributes,
  });
}

test("行動の置換と挿入の先で再び一致し、時刻差と着弾効果を個別に報告する", () => {
  const left = timeline("left", [
    action("a", "a", 100),
    action("b", "b", 200),
    action("c", "c", 300),
    action("c-hit", "c", 325, {
      phase: "hit",
      parentId: "c",
      details: { damage: 20 },
    }),
    action("d", "d", 400),
    action("e", "e", 500),
  ]);
  const right = timeline("right", [
    action("a", "a", 4_100),
    action("x", "x", 4_200),
    action("c", "c", 4_300),
    action("c-hit", "c", 4_325, {
      phase: "hit",
      parentId: "c",
      details: { damage: 45 },
    }),
    action("d", "d", 4_400),
    action("y", "y", 4_450),
    action("e", "e", 4_500),
  ]);
  const report = diffTimelines(left, right, { timingToleranceMs: 20 });
  assert.deepEqual(
    report.matches.map(({ leftId }) => leftId),
    ["a", "c", "c-hit", "d", "e"],
  );
  assert.deepEqual(
    report.differences.map(({ kind, leftIds, rightIds }) => [
      kind,
      leftIds,
      rightIds,
    ]),
    [
      ["substitution", ["b"], ["x"]],
      ["right-only", [], ["y"]],
    ],
  );
  assert.equal(report.summary.timingOutsideTolerance, 4);
  assert.deepEqual(report.effects, [
    { leftId: "c-hit", rightId: "c-hit", field: "damage", left: 20, right: 45 },
  ]);
});

test("同じ技の複数の対応が可能なら時刻差で選ばず未確定とする", () => {
  const left = timeline(
    "film",
    [action("a1", "a", 100), action("a2", "a", 300), action("b", "b", 400)],
    {
      source: { kind: "observation", label: "film" },
      coverage: [],
    },
  );
  const right = timeline("simulation", [
    action("a1", "a", 100),
    action("a2", "a", 200),
    action("a3", "a", 300),
    action("b", "b", 400),
  ]);
  const report = diffTimelines(left, right);
  assert.deepEqual(
    report.matches.map(({ confidence }) => confidence),
    ["ambiguous", "ambiguous", "confirmed"],
  );
  assert.deepEqual(report.differences[0].leftIds.toSorted(), ["a1", "a2"]);
  assert.deepEqual(report.differences[0].rightIds.toSorted(), [
    "a1",
    "a2",
    "a3",
  ]);
  assert.equal(report.summary.sequenceDifferences, 0);
});

test("逆順、映像で識別できない前後関係、独立な同時発動を区別する", () => {
  const right = timeline("simulation", [
    action("b", "b", 100),
    action("a", "a", 200),
    action("c", "c", 350),
  ]);
  const film = (
    attributes: Partial<TimelineEvent> = {},
    second: Partial<TimelineEvent> = {},
  ) =>
    timeline(
      "film",
      [
        action("a", "a", 100, attributes),
        action("b", "b", 200, second),
        action("c", "c", 350),
      ],
      { source: { kind: "observation", label: "film" } },
    );
  assert.deepEqual(
    diffTimelines(film(), right).differences.map(({ kind }) => kind),
    ["inversion"],
  );
  const overlapping = { time: { battle: [150, 220] as const } };
  assert.deepEqual(
    diffTimelines(film(overlapping), right).differences.map(({ kind }) => kind),
    ["order-unknown"],
  );
  assert.deepEqual(
    diffTimelines(film(overlapping, { after: ["a"] }), right).differences.map(
      ({ kind }) => kind,
    ),
    ["inversion"],
  );
  const concurrent = { concurrentGroup: "one" };
  const simultaneous = diffTimelines(film(concurrent, concurrent), right);
  assert.deepEqual(simultaneous.differences, []);
  assert.deepEqual(
    simultaneous.matches.map(({ order }) => order),
    ["unordered", "unordered", "ordered"],
  );
});

test("候補、記録範囲外、明示された不発を区別する", () => {
  const left = timeline(
    "film",
    [
      action("a", "a", 100),
      action("b-or-c", "b", 200, {
        status: "candidate",
        alternatives: [{ actorId: "rubina", skillId: "c" }],
      }),
      action("no-d", "d", 300, {
        status: "absent",
        time: { battle: [290, 310] },
      }),
    ],
    {
      source: { kind: "observation", label: "film" },
      coverage: [{ clock: "battle", range: [0, 150], phases: ["activation"] }],
    },
  );
  const right = timeline("simulation", [
    action("a", "a", 100),
    action("c", "c", 200),
    action("d", "d", 300),
    action("e", "e", 400),
  ]);
  const report = diffTimelines(left, right);
  assert.deepEqual(
    report.matches.map(({ confidence }) => confidence),
    ["confirmed", "candidate"],
  );
  assert.deepEqual(
    report.differences.map(({ kind, leftIds, rightIds }) => [
      kind,
      leftIds,
      rightIds,
    ]),
    [["explicit-absence", ["no-d"], ["d"]]],
  );
  assert.deepEqual(report.uncompared, [
    { side: "right", eventId: "e", reason: "outside-coverage" },
  ]);
});

test("入力だけを観測した場合は発動と照合せず独立に報告する", () => {
  const left = timeline("film", [
    action("pressed", "a", 100, { phase: "input" }),
  ]);
  const right = timeline("simulation", [action("cast", "a", 100)]);
  const report = diffTimelines(left, right);
  assert.deepEqual(report.matches, []);
  assert.equal(report.summary.sequenceDifferences, 1);
  assert.equal(report.summary.byPhase.input.sequenceDifferences, 1);
  assert.equal(report.summary.byPhase.activation.sequenceDifferences, 1);
});

test("別の映像時計の一致は戦闘時刻の一致として扱わない", () => {
  const left = timeline(
    "capture",
    [action("a", "a", 100, { time: { clip: [10, 12] } })],
    {
      clocks: [{ id: "clip", unit: "frame", framesPerSecond: 30 }],
      coverage: [],
    },
  );
  const right = timeline("sim", [action("a", "a", 100)]);
  const report = diffTimelines(left, right);
  assert.equal(report.matches[0].confidence, "confirmed");
  assert.equal(report.matches[0].timing.status, "unavailable");
  assert.deepEqual(report.coverage.sharedClocks, []);
});

test("着弾の発動元が書かれていなくても候補が一つなら照合する", () => {
  const left = timeline("film", [
    action("cast", "a", 100),
    action("hit", "a", 200, { phase: "hit", details: { index: 1 } }),
  ]);
  const right = timeline("sim", [
    action("cast", "a", 100),
    action("first", "a", 180, {
      phase: "hit",
      parentId: "cast",
      details: { index: 0 },
    }),
    action("second", "a", 200, {
      phase: "hit",
      parentId: "cast",
      details: { index: 1 },
    }),
  ]);
  const match = diffTimelines(left, right).matches.find(
    ({ phase }) => phase === "hit",
  );
  assert.equal(match?.rightId, "second");
  assert.equal(match?.confidence, "confirmed");
});

test("識別候補が複数の発動に対応するときは残りの発動を片側だけと確定しない", () => {
  const left = timeline("film", [
    action("unclear", "a", 100, {
      status: "candidate",
      alternatives: [{ actorId: "rubina", skillId: "b" }],
    }),
  ]);
  const right = timeline("sim", [action("a", "a", 100), action("b", "b", 110)]);
  const report = diffTimelines(left, right);
  assert.deepEqual(
    report.differences.map(({ kind, rightIds }) => [kind, rightIds]),
    [["ambiguous", ["a", "b"]]],
  );
});

test("間に時刻不明の行動がある場合でも確定した逆順を保持する", () => {
  const left = timeline(
    "film",
    [
      action("a", "a", 300),
      action("b", "b", 200, { time: { battle: [100, 300] } }),
      action("c", "c", 100),
    ],
    {
      source: { kind: "observation", label: "film" },
    },
  );
  const right = timeline("sim", [
    action("a", "a", 100),
    action("b", "b", 200),
    action("c", "c", 300),
  ]);
  assert.deepEqual(
    diffTimelines(left, right).differences.find(
      ({ kind }) => kind === "inversion",
    )?.leftIds,
    ["a", "c"],
  );
});

test("シミュレーションの入力、発動、着弾と時計をJSONで再読込できる", () => {
  const scenario = scenarioWithParty(["rubina", "han-youyou", "mitty"]);
  const result = simulate(scenario, { trace: true });
  const artifact = timelineFromSimulation(result, {
    id: "run",
    duration: scenario.duration,
    provenance: { revision: "test-revision" },
  });
  assert.equal(parseTimeline(artifact), artifact);
  const restored = parseTimeline(JSON.parse(JSON.stringify(artifact)));
  assert.equal(restored.provenance?.revision, "test-revision");
  const hit = restored.events.find(({ phase }) => phase === "hit");
  assert.ok(hit?.parentId);
  const activation = restored.events.find(({ id }) => id === hit.parentId);
  assert.equal(activation?.skillId, hit.skillId);
  assert.ok(restored.events.some(({ phase }) => phase === "input"));
  assert.ok(
    restored.events.some(
      ({ phase, inputId }) => phase === "activation" && inputId,
    ),
  );
  assert.ok(restored.events.some(({ phase }) => phase === "effect"));
  const unsupportedEffect = timeline("film", [
    action("buff", "buff:visible", 0, { phase: "effect" }),
  ]);
  assert.deepEqual(
    diffTimelines(unsupportedEffect, restored).uncompared.find(
      ({ eventId }) => eventId === "buff",
    ),
    {
      side: "left",
      eventId: "buff",
      reason: "outside-coverage",
    },
  );
  assert.ok(
    restored.events.some(({ time }) => time.elapsed[0] > time.battle[0]),
  );
  const report = diffTimelines(restored, restored);
  assert.deepEqual(report.differences, []);
  assert.deepEqual(report.uncompared, []);
  assert.equal(report.matches.length, restored.events.length);
});
