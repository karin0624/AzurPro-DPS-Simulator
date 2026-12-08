import assert from "node:assert/strict";
import test from "node:test";
import { Combat } from "../src/simulation/combat.ts";
import { scenarioWithParty } from "../src/simulation/preset.ts";
import { simulate } from "../src/simulation/simulate.ts";
import type { Action } from "../src/simulation/types.ts";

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
  const { actor } = scenario.members[0].character;
  const combat = new Combat({ ...scenario, duration: 1_000 });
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
  assert.equal(combat.canFinishAction(actor, followUp, [ultimate]), true);
  assert.equal(
    combat.canFinishAction(actor, followUp, [
      {
        id: "resonance",
        name: "星響スキル",
        category: "星響スキル",
        hits: ultimate.hits,
      },
    ]),
    false,
  );
  assert.equal(combat.actionDeadline, 1_000);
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
