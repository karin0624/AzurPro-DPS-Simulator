import assert from "node:assert/strict";
import test from "node:test";
import { canFinishAction } from "../src/simulation/break-decisions.ts";
import { Combat } from "../src/simulation/combat.ts";
import { inputAction } from "../src/simulation/execution.ts";
import { preset, scenarioWithParty } from "../src/simulation/preset.ts";
import {
  advanceTo,
  project,
  projectAction,
  projectedState,
  projectResult,
  runDecision,
} from "../src/simulation/search.ts";
import { simulate } from "../src/simulation/simulate.ts";
import type { Action, Member, Scenario } from "../src/simulation/types.ts";

const opener = {
  id: "normal",
  name: "通常攻撃",
  category: "通常攻撃",
  hits: [
    {
      at: 0.2,
      element: "fire",
      multiplier: 1,
      breakMultiplier: 1,
      grantsMarks: { fire: 1 },
    },
  ],
} satisfies Action;
const ultimate = {
  id: "ultimate",
  name: "星極スキル",
  category: "星極スキル",
  battleClockPause: 0.3,
  chargeCost: 100,
  cooldown: 10,
  hits: [
    {
      at: 0.1,
      element: "fire",
      multiplier: 1,
      breakMultiplier: 1,
      consumes: { fire: 1 },
    },
  ],
} satisfies Action;

function scenario(character: Partial<Member["character"]> = {}): Scenario {
  return {
    ...preset,
    duration: 1_000,
    enemy: {
      level: 100,
      defense: 1_000,
      stance: { max: 200, breakDuration: 500, damageMultiplier: 1.5 },
    },
    members: [
      {
        ...preset.members[0],
        disabledKibo: true,
        disabledEquipment: true,
        disabledAnima: true,
        character: {
          actor: {
            id: "main",
            name: "主力",
            level: 100,
            baseAttack: 100,
            breakValue: 100,
          },
          elements: ["fire"],
          normalAttack: opener,
          ultimate,
          rotation: () => [opener],
          ...character,
        },
      },
    ],
  };
}

test("同じ入力列の刻印・体勢・ダメージが探索と通常実行で一致する", () => {
  const battle = { ...scenario(), duration: 2_500 };
  const createCombat = () => {
    const state = new Combat(battle, {
      initialState: { opening: "already-active" },
    });
    state.gainFixedCharge(state.main.character.actor, 100);
    assert.notEqual(inputAction(state, state.main, opener), undefined);
    state.advanceUntil(200);
    return state;
  };
  const source = createCombat();
  const startingState = source.traceDecisionState();
  const normal = createCombat();
  assert.notEqual(inputAction(normal, normal.main, ultimate), undefined);
  normal.advanceUntil(normal.actionDeadline);
  const expected = {
    result: normal.result(),
    state: normal.traceDecisionState(),
  };
  assert.ok(expected.result.damageEvents.length > 2);
  function* play() {
    assert.notEqual(yield* projectAction(source.main, ultimate), undefined);
    const state = yield* projectedState();
    yield* advanceTo(state.actionDeadline);
    return {
      result: yield* projectResult(),
      state: state.traceDecisionState(),
    };
  }
  assert.deepEqual(runDecision(project(source, play())), expected);
  assert.deepEqual(source.traceDecisionState(), startingState);
});

const startingState = {
  opening: "already-active",
  charges: { main: 100 },
} as const;
const normalInput = {
  kind: "action",
  actorId: "main",
  actionId: "normal",
} as const;
const ultimateInput = {
  kind: "action",
  actorId: "main",
  actionId: "ultimate",
} as const;

test("分岐の終了条件を満たした命中で同時刻の残りの処理も打ち切る", () => {
  const alternative = {
    ...opener,
    id: "resonance",
    name: "星響スキル",
    category: "星響スキル",
    hits: [
      { ...opener.hits[0], multiplier: 2 },
      { ...opener.hits[0], multiplier: 3 },
      { ...opener.hits[0], at: 0.4 },
    ],
  } satisfies Action;
  const result = simulate(scenario({ resonance: alternative }), {
    initialState: startingState,
    trace: true,
    branchSearch: {
      alternatives: (_, automatic) =>
        automatic.kind === "action" && automatic.actionId === opener.id
          ? [{ kind: "action", actorId: "main", actionId: alternative.id }]
          : undefined,
      stopWhen: (combat) => combat.countMarks("fire") === 1,
    },
  });
  assert.deepEqual(result.branchSearch, {
    evaluatedCandidates: 2,
    limitReached: false,
  });
  assert.equal(result.trace?.decisions[0]?.selected.kind, "action");
  assert.deepEqual(
    result.damageEvents.map(({ at, category }) => [at, category]),
    [[200, "星響スキル"]],
  );
  assert.equal(result.timeline[0]?.marks.fire, 1);
});

test("分岐先でスターリンク攻撃を待つ間も特殊スキルの入力待ちを引き継ぐ", () => {
  const normal = {
    ...opener,
    hits: [
      { ...opener.hits[0], breakMultiplier: 0.6 },
      { ...opener.hits[0], at: 0.4, breakMultiplier: 0 },
    ],
  };
  const fight = scenario({ normalAttack: normal, rotation: () => [normal] });
  const base = fight.members[0];
  const member = {
    ...base,
    disabledKibo: undefined,
    kibo: {
      ...base.kibo,
      actor: { ...base.kibo.actor, id: "kibo", breakValue: 1 },
      special: { id: "special", name: "特殊スキル", cooldown: 12 },
      skills: [],
      onBattleStart: undefined,
      onEntry: undefined,
      jointAttack: base.kibo.jointAttack && {
        ...base.kibo.jointAttack,
        hit: { ...base.kibo.jointAttack.hit, breakMultiplier: 0.001 },
      },
    },
  };
  assert.ok(fight.enemy.stance && member.kibo.jointAttack);
  const { trace } = simulate(
    {
      ...fight,
      members: [member],
      duration: 2_000,
      enemy: {
        ...fight.enemy,
        stance: { ...fight.enemy.stance, jointAttackPoints: [0.8, 0.1] },
      },
    },
    {
      trace: true,
      initialState: {
        opening: "already-active",
        cooldowns: [{ actorId: "kibo", actionId: "special", remaining: 100 }],
      },
      branchSearch: {
        alternatives: ({ trace }, automatic) => {
          if (automatic.kind !== "joint") return;
          if (trace?.decisions.length === 1) return [{ kind: "special" }];
          if (trace?.decisions.at(-1)?.selected.kind === "special")
            return [{ kind: "wait" }];
        },
        score: ({ trace }) =>
          Number(trace?.decisions[1]?.selected.kind === "special") +
          Number(trace?.decisions[2]?.selected.kind === "wait"),
        maxDepth: 2,
        maxCandidates: 10,
      },
    },
  );
  assert.deepEqual(
    trace?.actions.map(({ actionId, at }) => [actionId, at]),
    [
      ["normal", 0],
      ["special", 200],
      ["joint", 300],
      ["normal", 1_200],
      ["normal", 1_510],
      ["normal", 1_820],
    ],
  );
});

test("刻印と体勢を追い、同じ入力列の次の1回だけ星極スキルに置き換える", () => {
  const original = simulate(scenario(), {
    trace: true,
    initialState: startingState,
  });
  const changed = simulate(scenario(), {
    initialState: startingState,
    intervention: {
      decision: 2,
      expected: normalInput,
      expectedActiveMemberId: "main",
      input: ultimateInput,
    },
  });
  const { trace } = changed;
  assert.ok(trace && original.trace);
  assert.equal(trace.intervention?.status, "applied");
  assert.deepEqual(
    trace.decisions.slice(0, 1),
    original.trace.decisions.slice(0, 1),
  );
  assert.deepEqual(trace.actions[0], original.trace.actions[0]);
  assert.deepEqual(trace.decisions[1]?.selected, ultimateInput);
  assert.equal(
    trace.actions.filter(({ actionId }) => actionId === "ultimate").length,
    1,
  );
  const cast = trace.actions.find(({ actionId }) => actionId === "ultimate");
  const hit = cast?.hits[0];
  assert.ok(cast && hit);
  assert.equal(cast.decision, 2);
  assert.equal(cast.source, "input");
  assert.equal(hit.at, 300);
  assert.equal(hit.battleAt, 200);
  assert.equal(hit.stanceBefore, 100);
  assert.equal(hit.stanceAfter, 0);
  assert.equal(hit.stanceDamage, 100);
  const duringBreak = trace.actions
    .flatMap(({ hits }) => hits)
    .find((hit) => hit.duringBreak && hit.breakDamage > 0);
  assert.equal(duringBreak?.stanceDamage, 0);
  assert.equal(hit.marksBefore.fire, 1);
  assert.equal(hit.marksAfter.fire, 0);
  assert.equal(
    trace.actions.find(({ actionId }) => actionId === "break")?.causedBy,
    cast.id,
  );
  assert.ok(
    trace.decisions
      .slice(2)
      .every(
        ({ selected }) =>
          selected.kind === "action" && selected.actionId === "normal",
      ),
  );
});

test("クールダウン中の差し替えと一致しない入力指定を理由付きで退ける", () => {
  const initialState = {
    ...startingState,
    cooldowns: [{ actorId: "main", actionId: "ultimate", remaining: 500 }],
  };
  const original = simulate(scenario(), { initialState });
  for (const [expected, reason] of [
    [normalInput, /Cooldown until 500/],
    [ultimateInput, /automatic input did not match/],
  ] as const) {
    const { trace, ...changed } = simulate(scenario(), {
      initialState,
      intervention: { decision: 2, expected, input: ultimateInput },
    });
    assert.equal(trace?.intervention?.status, "rejected");
    assert.match(trace?.intervention?.reason ?? "", reason);
    assert.deepEqual(changed, original);
  }
  const result = simulate(scenario(), {
    initialState,
    intervention: {
      decision: 100,
      expected: normalInput,
      input: ultimateInput,
    },
  });
  assert.equal(result.trace?.intervention?.status, "unreached");
});

test("連続する攻撃の命中と入力受付にケースの計測値を使う", () => {
  const party = {
    ...scenarioWithParty(["rubina", "nono", "luruka"]),
    duration: 20_000,
  };
  const result = simulate(party);
  const { trace: baseline, ...traced } = simulate(party, { trace: true });
  assert.deepEqual(traced, result);
  const { trace } = simulate(party, {
    trace: true,
    timingOverrides: [
      {
        actorId: "rubina",
        actionId: "enhanced-normal-8",
        hitTimes: [0.35, 0.43, 0.49, 0.66],
        attackInputDelay: 0.9,
      },
    ],
  });
  const stage8 = trace?.actions.find(
    ({ actionId }) => actionId === "enhanced-normal-8",
  );
  const stage9 = trace?.actions.find(
    ({ actionId }) => actionId === "enhanced-normal-9",
  );
  assert.ok(stage8 && stage9 && baseline);
  assert.equal(
    stage8.at,
    baseline.actions.find(({ actionId }) => actionId === "enhanced-normal-8")
      ?.at,
  );
  assert.deepEqual(
    stage8.hits.map(({ at }) => at - stage8.at),
    [350, 430, 490, 660],
  );
  assert.equal(stage9.at, stage8.timing?.attackInputAt);
  assert.equal(stage9.at - stage8.at, 900);
  assert.deepEqual(trace?.unusedOverrides, []);
});

test("行動の長さを変えると星極スキルの終了時刻の事前判定も変わる", () => {
  const party = scenario({
    rotation: function* (combat) {
      return combat.ready(combat.main.character.actor, ultimate) &&
        (yield* canFinishAction(combat, combat.main.character.actor, ultimate, [
          opener,
        ]))
        ? [opener, ultimate]
        : [opener];
    },
  });
  const slowOpener = {
    actorId: "main",
    actionId: "normal",
    skillInputDelay: 1.1,
  };
  const original = simulate(party, {
    initialState: startingState,
    trace: true,
  });
  const excluded = simulate(party, {
    initialState: startingState,
    trace: true,
    timingOverrides: [slowOpener],
  });
  const longer = simulate(
    { ...party, duration: 1_350 },
    {
      initialState: startingState,
      trace: true,
      timingOverrides: [slowOpener],
    },
  );
  assert.ok(
    original.trace?.actions.some(({ actionId }) => actionId === "ultimate"),
  );
  assert.ok(
    excluded.trace?.actions.every(({ actionId }) => actionId !== "ultimate"),
  );
  const cast = longer.trace?.actions.find(
    ({ actionId }) => actionId === "ultimate",
  );
  assert.equal(cast?.at, 1_100);
  assert.equal(cast?.hits[0]?.at, 1_200);
  assert.equal(cast?.hits[0]?.battleAt, 1_100);
});

test("シャルの投げ槍は勇毅がない入力時点では選べない", () => {
  const party = {
    ...scenarioWithParty(["shalle", "abby", "starborn"]),
    duration: 2_500,
  };
  const options = {
    trace: true,
    initialState: { opening: "already-active" },
  } as const;
  const result = simulate(party, options);
  const first = result.trace?.decisions[0];
  assert.ok(first);
  const spear = {
    kind: "action",
    actorId: "shalle",
    actionId: "charged-spear",
  } as const;
  const { trace } = simulate(party, {
    ...options,
    intervention: {
      decision: first.id,
      expected: first.automatic,
      input: spear,
    },
  });
  assert.equal(trace?.intervention?.status, "rejected");
  assert.match(trace?.intervention?.reason ?? "", /勇毅/);
  const reachable = simulate(
    { ...party, members: party.members.slice(0, 1), duration: 5_000 },
    options,
  );
  const onField = reachable.trace?.decisions.find(
    ({ selected }) =>
      selected.kind === "action" && selected.actionId === "charged-spear",
  );
  assert.ok(onField);
  assert.ok(
    onField.available.some(
      (input) => input.kind === "action" && input.actionId === "charged-spear",
    ),
  );
});

test("スターリンク攻撃は担当キボと最後の体勢減少まで記録する", () => {
  const battle = scenario({
    jointAttack: { element: "earth", multiplier: 1, breakMultiplier: 0.2 },
  });
  const [main] = battle.members;
  const { trace } = simulate(
    {
      ...battle,
      enemy: {
        ...battle.enemy,
        stance: {
          max: 200,
          breakDuration: 500,
          damageMultiplier: 1.5,
          jointAttackPoints: [0.5],
        },
      },
      members: [
        {
          ...main,
          disabledKibo: undefined,
          kibo: {
            actor: {
              id: "main/kibo",
              name: "キボ",
              level: 100,
              baseAttack: 100,
              breakValue: 25,
            },
            skills: [],
            special: { id: "special", name: "特殊スキル", chargeCost: 100 },
            jointAttack: {
              name: "スターリンク攻撃",
              hit: { element: "earth", multiplier: 1, breakMultiplier: 1 },
            },
          },
        },
      ],
    },
    {
      trace: true,
      initialState: { opening: "already-active", stance: 80 },
    },
  );
  const joint = trace?.actions.filter(({ actionId }) => actionId === "joint");
  assert.deepEqual(
    joint?.map(({ actorId, memberId, decision, hits }) => [
      actorId,
      memberId,
      decision,
      hits[0]?.stanceBefore,
      hits[0]?.stanceAfter,
    ]),
    [
      ["main", "main", 1, 80, 60],
      ["main/kibo", "main", 1, 60, 0],
    ],
  );
  const cast = joint?.[1];
  const broken = trace?.actions.find(({ actionId }) => actionId === "break");
  assert.equal(broken?.causedBy, cast?.id);
  assert.equal(cast?.hits[0]?.stanceDamage, 60);
  assert.equal(cast?.hits[0]?.breakDamage, 25);
});

test("出場済みの開始では登場時の星閃を省いて戦闘開始効果だけ適用できる", () => {
  const party = {
    ...scenarioWithParty(
      ["shalle", "abby", "starborn"],
      [{ characterStage: 6 }],
    ),
    duration: 200,
  };
  const activeMemberId = "shalle";
  const stocks = [
    { opening: "already-active", activeMemberId },
    { opening: "already-active", activeMemberId, battleStartEffects: true },
    { opening: "battle-start", activeMemberId },
  ] as const;
  const [midpoint, deployed, opening] = stocks.map((initialState) =>
    simulate(party, { trace: true, initialState }),
  );
  assert.doesNotMatch(
    midpoint.trace?.decisions[0]?.stateFingerprint ?? "",
    /栄光の名を戴く/,
  );
  assert.match(
    deployed.trace?.decisions[0]?.stateFingerprint ?? "",
    /栄光の名を戴く/,
  );
  assert.ok(
    deployed.trace?.actions.every(
      ({ actorId, actionId }) => actorId !== "shalle" || actionId !== "entry",
    ),
  );
  const switchedIn = opening.trace?.actions.find(
    ({ actorId, actionId }) => actorId === "shalle" && actionId === "switch",
  );
  const entry = opening.trace?.actions.find(
    ({ actorId, actionId }) => actorId === "shalle" && actionId === "entry",
  );
  assert.ok(switchedIn && entry);
  assert.equal(entry.causedBy, switchedIn.id);
});

test("次の着弾まで一度待っても入力待ちの通常攻撃を続ける", () => {
  const first: Action = {
    ...opener,
    id: "normal-1",
    hitsAfterEnd: [{ at: 0.001, element: "fire", multiplier: 1 }],
  };
  const second: Action = { ...opener, id: "normal-2" };
  const party = scenario({ rotation: () => [first, second] });
  const initialState = { opening: "already-active" } as const;
  const expectedInput = {
    kind: "action",
    actorId: "main",
    actionId: second.id,
  } as const;
  const wait = { kind: "wait" } as const;
  const { trace, ...ordinary } = simulate(party, {
    initialState,
    intervention: {
      decision: 2,
      expected: expectedInput,
      input: wait,
    },
  });
  const {
    trace: searchedTrace,
    branchSearch,
    ...searched
  } = simulate(party, {
    initialState,
    trace: true,
    branchSearch: {
      alternatives: (combat, automatic) =>
        combat.trace?.decisions.length === 1 &&
        automatic.kind === "action" &&
        automatic.actionId === expectedInput.actionId
          ? [wait]
          : undefined,
      score: (combat) =>
        Number(combat.trace?.decisions[1]?.selected.kind === wait.kind),
      maxDepth: 1,
      maxCandidates: 2,
    },
  });
  assert.ok(trace && searchedTrace);
  const { intervention, ...ordinaryTrace } = trace;
  assert.equal(intervention?.status, "applied");
  assert.deepEqual(branchSearch, {
    evaluatedCandidates: 2,
    limitReached: false,
  });
  assert.deepEqual(searched, ordinary);
  assert.deepEqual(searchedTrace, ordinaryTrace);
  assert.deepEqual(
    trace.actions
      .filter(({ source }) => source === "input")
      .slice(0, 2)
      .map(({ actionId, at }) => [actionId, at]),
    [
      ["normal-1", 0],
      ["normal-2", 201],
    ],
  );
});
