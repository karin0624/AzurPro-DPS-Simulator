import assert from "node:assert/strict";
import test from "node:test";
import { canFinishAction } from "../src/simulation/break-decisions.ts";
import { Combat, type ObservedHit } from "../src/simulation/combat.ts";
import { scenarioWithParty } from "../src/simulation/preset.ts";
import {
  type Decision,
  explore,
  runDecision,
} from "../src/simulation/search.ts";
import { simulate } from "../src/simulation/simulate.ts";
import { supportCoverage } from "../src/simulation/support-effects.ts";
import { type Action, partyTarget } from "../src/simulation/types.ts";

test("星極演出中にもクールダウンが進み、着弾とDPSは戦闘時計で集計する", () => {
  const party = scenarioWithParty(["rubina", "luruka", "lan-xiangzi"]);
  const [main] = party.members;
  const { actor, ultimate } = main.character;
  assert.ok(ultimate);
  const resonance: Action = {
    id: "resonance",
    name: "星響スキル",
    category: "星響スキル",
    cooldown: 5,
    hits: [{ at: 0, element: "fire", multiplier: 1 }],
    hitsAfterEnd: [{ at: 5, element: "fire", multiplier: 1 }],
  };
  const duration = 4_300;
  const result = simulate({
    ...party,
    duration,
    enemy: { ...party.enemy, stance: undefined },
    members: [
      {
        ...main,
        kibo: {
          ...main.kibo,
          special: { ...main.kibo.special, chargeCost: 101 },
        },
        character: {
          ...main.character,
          onEntry: undefined,
          onBattleStart: (combat) => combat.gainFixedCharge(actor, 100),
          rotation: (combat) =>
            combat.ready(actor, resonance)
              ? [resonance]
              : combat.ready(actor, ultimate)
                ? [ultimate]
                : [],
        },
      },
    ],
  });

  const sinceStart = (category: Action["category"]) =>
    result.damageEvents
      .filter((event) => event.actor === actor && event.category === category)
      .map((event) => event.at);
  const ultimateHits = sinceStart("星極スキル");
  assert.equal(ultimateHits.length, 25);
  const pause = ultimate.battleClockPause * 1_000;
  assert.equal(ultimateHits.at(-1), 5_417 - pause);
  assert.deepEqual(sinceStart("星響スキル"), [0, 5_000 - pause, 5_417 - pause]);
  assert.equal(result.damagePerSecond, result.totalDamage / 4.3);
  assert.ok(result.timeline.every((entry) => entry.at <= duration));
  assert.ok(result.damageEvents.every((event) => event.at <= duration));
});

test("直前の星極演出を除いた戦闘時計で次の攻撃が終了までに当たるか判定する", () => {
  const scenario = scenarioWithParty(["rubina", "luruka", "lan-xiangzi"]);
  const [main] = scenario.members;
  const member = {
    ...main,
    character: { ...main.character, onEntry: undefined },
    disabledKibo: true as const,
  };
  const { actor } = member.character;
  const combat = new Combat({
    ...scenario,
    members: [member],
    duration: 1_000,
  });
  const ultimate: Action = {
    id: "ultimate",
    name: "星極スキル",
    category: "星極スキル",
    battleClockPause: 1,
    hits: [{ at: 1, element: "fire", multiplier: 1 }],
  };
  const followUp: Action = {
    id: "follow-up",
    name: "通常攻撃",
    category: "通常攻撃",
    hits: [{ at: 0.2, element: "fire", multiplier: 1 }],
  };
  assert.equal(
    runDecision(canFinishAction(combat, actor, followUp, [ultimate])),
    true,
  );
  assert.equal(
    runDecision(
      canFinishAction(combat, actor, followUp, [
        {
          id: "resonance",
          name: "星響スキル",
          category: "星響スキル",
          hits: ultimate.hits,
        },
      ]),
    ),
    false,
  );
  assert.equal(combat.actionDeadline, 1_000);
  const paused = runDecision(
    explore(combat, (branch) => {
      branch.switchTo(member, { waitForEffects: false });
      branch.startAction(member, ultimate);
      return branch;
    }),
  );
  assert.equal(paused.actionDeadline, 2_000);
  for (const [start, fits] of [
    [1_800, true],
    [1_801, false],
  ] as const) {
    const result: boolean = runDecision(
      explore(paused, function* (branch): Decision<boolean> {
        branch.advanceUntil(start);
        return yield* canFinishAction(branch, actor, followUp);
      }),
    );
    assert.equal(result, fits);
  }
});

test("星極演出をまたぐ予約命中では強化・弱体とブレイクが計測時間の期限まで有効", () => {
  const scenario = scenarioWithParty(["rubina", "luruka", "lan-xiangzi"]);
  const [main] = scenario.members;
  const member = {
    ...main,
    character: { ...main.character, onEntry: undefined },
    kibo: { ...main.kibo, skills: [] },
  };
  const { actor } = member.character;
  const combat = new Combat({
    ...scenario,
    members: [member],
    duration: 3_000,
    enemy: {
      ...scenario.enemy,
      stance: {
        max: 1,
        breakDuration: 900,
        breakEndDuration: 100,
        damageMultiplier: 1.5,
      },
    },
  });
  combat.switchTo(member);
  combat.startAction(member, {
    id: "break",
    name: "体勢削り",
    hits: [{ at: 0, element: "fire", multiplier: 0, breakMultiplier: 1 }],
  });
  combat.buff({
    id: "attack-buff",
    target: actor.id,
    duration: 1,
    bonuses: { exStrength: 50 },
  });
  combat.buff({
    id: "enemy-debuff",
    target: partyTarget,
    duration: 1,
    bonuses: { defenseReduction: 0.2 },
  });
  const impact = { element: "wind", multiplier: 1 } as const;
  combat.startAction(member, {
    id: "pending",
    name: "予約命中",
    hitsAfterEnd: [0.8, 1.4, 1.95, 2].map((at) => ({ at, ...impact })),
  });
  while (combat.time < 400) combat.wait(400);
  const ultimate = {
    id: "ultimate",
    name: "星極スキル",
    category: "星極スキル",
    battleClockPause: 1,
    hits: [{ at: 0.6, ...impact }],
  } satisfies Action;
  assert.equal(
    runDecision(
      canFinishAction(combat, actor, ultimate, [], combat.breakDamageEnd),
    ),
    true,
  );
  assert.equal(
    runDecision(
      canFinishAction(
        combat,
        actor,
        { id: "attack", name: "通常攻撃", hits: ultimate.hits },
        [],
        combat.breakDamageEnd,
      ),
    ),
    false,
  );
  combat.startAction(member, ultimate);
  while (combat.time < 2_000) combat.wait(2_000);

  const result = combat.result();
  const pending = result.timeline.find((event) => event.action === "予約命中");
  assert.ok(pending);
  assert.deepEqual(
    pending.damageEvents.map(({ at, calculation, duringBreak }) => [
      at,
      calculation.bonuses.temporaryExStrength ?? 0,
      calculation.bonuses.defenseReduction ?? 0,
      duringBreak,
    ]),
    [
      [400, 50, 0.2, true],
      [400, 50, 0.2, true],
      [950, 50, 0.2, true],
      [1_000, 0, 0, false],
    ],
  );
  assert.deepEqual(result.breakWindows, [{ start: 0, end: 900 }]);
});

test("支援の事前判定でも星極演出をまたぐ付与の期限を計測時間で比較する", () => {
  const scenario = scenarioWithParty(["rubina", "luruka", "lan-xiangzi"]);
  const [main, support] = scenario.members.map((member) => ({
    ...member,
    character: { ...member.character, onEntry: undefined, onExit: undefined },
    disabledKibo: true as const,
  }));
  const actor = main.character.actor;
  const supplier = support.character.actor;
  const combat = new Combat({ ...scenario, members: [main, support] });
  const buff = {
    id: "attack-buff",
    duration: 0.6,
    bonuses: { damageBonus: 0.2 },
  };
  const supportAction = {
    id: "support",
    name: "支援",
    partyBuffsOnStart: () => [buff],
  } satisfies Action;
  const attack = {
    id: "attack",
    name: "攻撃",
    hits: [{ at: 0.7, element: "fire", multiplier: 1 }],
  } satisfies Action;
  for (const [action, expected] of [
    [attack, false],
    [{ ...attack, category: "星極スキル", battleClockPause: 1 }, true],
  ] as const) {
    const hits: ObservedHit[] = [];
    runDecision(
      explore(
        combat,
        (branch) => {
          branch.switchTo(support, { waitForEffects: false });
          branch.startAction(support, supportAction);
          branch.advanceUntil(400);
          branch.switchTo(main, { waitForEffects: false });
          branch.startAction(main, action);
          branch.advanceUntil(1_100);
        },
        {
          observe: {
            hit: (_, hit) => {
              hits.push(hit);
            },
          },
        },
      ),
    );
    assert.equal(hits.find((hit) => hit.action === action)?.at, 1_100);
    assert.equal(
      supportCoverage(hits, [actor], combat.timeline.length).provides([
        supplier,
      ]),
      expected,
    );
  }
});

test("停止時間が0以下または無効な星極を計算に使えない", () => {
  const scenario = scenarioWithParty(["rubina", "luruka", "lan-xiangzi"]);
  const [member] = scenario.members;
  const { ultimate } = member.character;
  assert.ok(ultimate);
  const combat = new Combat(scenario);
  combat.switchTo(member);
  for (const battleClockPause of [0, -1, Infinity, Number.NaN]) {
    assert.throws(
      () => combat.startAction(member, { ...ultimate, battleClockPause }),
      { name: "RangeError" },
    );
  }
});
