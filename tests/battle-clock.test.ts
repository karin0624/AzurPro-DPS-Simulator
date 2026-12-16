import assert from "node:assert/strict";
import test from "node:test";
import { actorKey } from "../src/simulation/characters/identity.ts";
import { Combat } from "../src/simulation/combat.ts";
import { scenarioWithParty } from "../src/simulation/preset.ts";
import { BattleClock } from "../src/simulation/timing.ts";
import {
  type Action,
  type DamageEvent,
  partyTarget,
} from "../src/simulation/types.ts";
import { lanXiangziId, lurukaId, rubinaId } from "./characters/identities.ts";

function applyPause(clock: BattleClock, start: number, end: number): void {
  clock.applyAction(start, {
    name: "星極スキル",
    category: "星極スキル",
    battleClockPause: (end - start) / 1_000,
  });
}

test("停止区間が重なっても一度だけ止まり、逆変換では最初に到達した行動時刻を返す", () => {
  const duration = 5;
  const maxPause = 4;
  const step = 0.5;
  const intervals = Array.from({ length: duration }, (_, start) =>
    Array.from({ length: maxPause }, (_, index) => ({
      start,
      end: start + index + 1,
    })),
  ).flat();

  for (const first of intervals) {
    for (const second of intervals) {
      if (second.start < first.start) continue;
      const pauses = [first, second];
      const label = JSON.stringify(pauses);
      const clock = new BattleClock(duration);
      for (const { start, end } of pauses) applyPause(clock, start, end);

      const elapsedTimes = [0];
      let elapsed = 0;
      for (let at = 0; at < duration + maxPause * 2 + 1; at += step) {
        if (!pauses.some(({ start, end }) => start <= at && at < end)) {
          elapsed += step;
        }
        elapsedTimes.push(elapsed);
      }
      elapsedTimes.forEach((expected, index) => {
        const at = index * step;
        assert.equal(
          clock.elapsedAt(at),
          expected,
          `${label} elapsedAt(${at})`,
        );
      });
      for (const time of new Set(elapsedTimes)) {
        assert.equal(
          clock.actionAt(time),
          elapsedTimes.indexOf(time) * step,
          `${label} actionAt(${time})`,
        );
      }
      assert.equal(
        clock.deadline,
        elapsedTimes.indexOf(duration) * step,
        label,
      );
    }
  }
});

test("終了時刻より前の星極だけが終了時刻を延ばす", () => {
  const clock = new BattleClock(5);
  clock.applyAction(2, { name: "通常攻撃", category: "通常攻撃" });
  assert.equal(clock.deadline, 5);
  assert.equal(clock.elapsedAt(2), 2);
  assert.equal(clock.actionAt(2), 2);

  applyPause(clock, 4, 7);
  assert.equal(clock.deadline, 8);
  applyPause(clock, 6, 9);
  assert.equal(clock.deadline, 10);
  applyPause(clock, 10, 14);
  applyPause(clock, 11, 15);
  assert.equal(clock.deadline, 10);
  assert.equal(clock.elapsedAt(10), 5);
  assert.equal(clock.elapsedAt(11), 6);
});

test("分岐した戦闘時計はそれぞれの停止区間で進む", () => {
  const clock = new BattleClock(20);
  applyPause(clock, 3, 7);
  const branch = clock.fork();

  applyPause(clock, 5, 10);
  applyPause(branch, 11, 16);
  assert.equal(clock.deadline, 27);
  assert.equal(clock.elapsedAt(8), 3);
  assert.equal(clock.actionAt(7), 14);
  assert.equal(branch.deadline, 29);
  assert.equal(branch.elapsedAt(8), 4);
  assert.equal(branch.actionAt(7), 11);
});

test("停止前の端数と無期限の時刻をそのまま返す", () => {
  const clock = new BattleClock(5);
  assert.equal(clock.actionAt(0.1), 0.1);
  assert.equal(clock.actionAt(Infinity), Infinity);
  applyPause(clock, 2, 4);
  assert.equal(clock.actionAt(Infinity), Infinity);
  assert.equal(clock.elapsedAt(Infinity), Infinity);
});

test("星極演出中にもクールダウンが進み、着弾とDPSは戦闘時計で集計する", () => {
  const party = scenarioWithParty([rubinaId, lurukaId, lanXiangziId]);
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
  const combat = new Combat({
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
        },
      },
    ],
  });

  const [member] = combat.members;
  combat.switchTo(member);
  combat.startAction(member, resonance);
  combat.advanceUntil(combat.inputReadyAt(ultimate));
  combat.startAction(member, ultimate);
  combat.advanceUntil(Math.max(5000, combat.inputReadyAt(resonance)));
  assert.ok(combat.ready(actor, resonance));
  combat.startAction(member, resonance);
  combat.advanceUntil(combat.actionDeadline);
  const result = combat.result();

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
  const scenario = scenarioWithParty([rubinaId, lurukaId, lanXiangziId]);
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
  assert.equal(combat.actionDeadline, 1_000);
  const paused = combat.fork();
  paused.switchTo(member, { waitForEffects: false });
  paused.startAction(member, ultimate);
  assert.equal(paused.actionDeadline, 2_000);
  for (const [start, fits] of [
    [1_800, true],
    [1_801, false],
  ] as const) {
    const branch = paused.fork();
    branch.advanceUntil(start);
    branch.startAction(member, followUp);
    branch.advanceUntil(branch.actionDeadline);
    const hits: DamageEvent[] = branch
      .result()
      .damageEvents.filter(
        (event) =>
          event.actor === actor && event.category === followUp.category,
      );
    assert.deepEqual(
      hits.map((event) => event.at),
      fits ? [1000] : [],
    );
  }
});

test("星極演出をまたぐ予約命中では強化・弱体とブレイクが計測時間の期限まで有効", () => {
  const scenario = scenarioWithParty([rubinaId, lurukaId, lanXiangziId]);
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
    target: actorKey(actor),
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

test("停止時間が0以下または無効な星極を計算に使えない", () => {
  const scenario = scenarioWithParty([rubinaId, lurukaId, lanXiangziId]);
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
