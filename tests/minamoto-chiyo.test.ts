import assert from "node:assert/strict";
import test from "node:test";
import { type Combat, second } from "../src/simulation/combat.ts";
import { actionFor, performActions, soloBattle } from "./characters/actions.ts";
import { minamotoChiyoId, minamotoChiyoName } from "./characters/identities.ts";

const fromThird = ["normal-3", "normal-4", "normal-5"];
const normals = ["normal-1", "normal-2", ...fromThird];

function multipliers(combat: Combat) {
  return combat.timeline
    .filter((entry) => entry.category)
    .map(
      (entry) =>
        Math.round(
          entry.damageEvents.reduce(
            (total, hit) => total + hit.calculation.multiplier,
            0,
          ) * 1000,
        ) / 1000,
    );
}

test(`${minamotoChiyoName}は通常攻撃で業火を4、1、1の順に消費し、闇の刻印が2つあれば刻印を保ったまま鬼手が強化される`, () => {
  for (const marks of [1, 2]) {
    const combat = soloBattle(minamotoChiyoId, 0);
    combat.switchTo(combat.main);
    assert.equal(combat.resource("業火"), 2);
    if (marks === 2) combat.gainMarks("dark", 1);
    performActions(combat, combat.main, "resonance", "charged");
    assert.equal(combat.resource("業火"), 6);
    performActions(combat, combat.main, ...normals, ...normals);
    assert.equal(combat.countMarks("dark"), marks);
    assert.equal(combat.resource("業火"), 0);
    const normal = [0.42, 1.05, 6.405, 2.016, 2.52];
    const enhanced =
      marks === 2 ? [17.745, 4.851, 5.355] : [13.965, 3.906, 4.41];
    assert.deepEqual(multipliers(combat), [
      2.1,
      7.77,
      5.565,
      0.42,
      1.05,
      ...enhanced,
      ...normal,
    ]);
  }
});

test("星響、星極、通常攻撃5段目は次のチャージ攻撃だけを短縮する", () => {
  for (const sequence of [["resonance"], ["ultimate"], normals]) {
    const combat = soloBattle(minamotoChiyoId, 0);
    combat.gainFixedCharge(combat.main.character.actor, 100);
    performActions(
      combat,
      combat.main,
      "charged",
      ...sequence,
      "charged",
      "charged",
    );
    const [before, shortened, after] = combat.timeline
      .filter((entry) => entry.category === "チャージ攻撃")
      .map((entry) => entry.damageEvents[0].at - entry.at);
    assert.equal(before, after);
    assert.ok(shortened < before);
  }
});

test("調律1で星響から通常攻撃3段目につなぎ、調律2でフルチャージからもつながる", () => {
  for (const stage of [1, 2]) {
    const combat = soloBattle(minamotoChiyoId, stage);
    combat.switchTo(combat.main);
    performActions(combat, combat.main, "resonance", ...fromThird);
    assert.equal(combat.resource("業火"), stage === 2 ? 2 : 0);
    assert.equal(combat.buffStacks("第一歩：決意を固める", minamotoChiyoId), 6);
    performActions(
      combat,
      combat.main,
      "charged",
      ...(stage === 2 ? fromThird : normals),
    );
    assert.equal(combat.countMarks("dark"), stage);
    assert.equal(multipliers(combat)[5], stage === 2 ? 11.13 : 5.565);
    combat.advanceUntil(combat.time + 15 * second);
    assert.equal(combat.buffStacks("第一歩：決意を固める", minamotoChiyoId), 0);
  }
});

test("調律6の星極は業火を使い切って6つ補い、通常攻撃3〜5段目の本体だけを強化する", () => {
  const combat = soloBattle(minamotoChiyoId, 6);
  combat.switchTo(combat.main);
  combat.gainFixedCharge(combat.main.character.actor, 100);
  performActions(combat, combat.main, "ultimate");
  assert.equal(combat.resource("業火"), 6);
  assert.equal(combat.buffStacks("第四歩：騒がしい出会い", minamotoChiyoId), 3);
  let previous = "ultimate";
  for (const id of fromThird) {
    const action = actionFor(combat, combat.main, id, previous);
    combat.perform(combat.main, combat.main.character.actor, action);
    previous = id;
  }
  assert.equal(combat.countMarks("dark"), 2);
  assert.equal(combat.resource("業火"), 2);
  assert.deepEqual(multipliers(combat), [2.1, 25.2, 24.15, 6.867, 7.875]);
  assert.equal(combat.buffStacks("第四歩：騒がしい出会い", minamotoChiyoId), 6);
});

test("通常攻撃を連打すると初撃から約6秒で鬼手が終わり、約8.6秒で2段階チャージの9発目が当たる", () => {
  const combat = soloBattle(minamotoChiyoId, 0, { 業火: 6 });
  const { main } = combat;
  combat.switchTo(main);
  combat.gainMarks("dark", 4);
  for (const [index, id] of [...normals, "charged"].entries()) {
    const action = actionFor(combat, main, id, normals[index - 1]);
    combat.advanceUntil(Math.max(combat.time, combat.inputReadyAt(action)));
    combat.startAction(main, action);
  }
  combat.advanceUntil(combat.time + 3 * second);
  const hits = combat.timeline
    .filter(
      (entry) =>
        entry.category === "通常攻撃" || entry.category === "チャージ攻撃",
    )
    .map((entry) => entry.damageEvents);
  const first = hits[0][0].at;
  const times = hits.map((group) =>
    group.map((hit) => Math.round((hit.at - first) / 100) / 10),
  );
  assert.deepEqual(
    times.map((group) => group[0]),
    [0, 0.3, 0.9, 3.4, 4.5, 6.8],
  );
  assert.equal(times[4].at(-1), 6);
  assert.deepEqual(
    hits[5].map((hit) => hit.calculation.multiplier),
    [0.945, 0.42, 0.42, ...Array(6).fill(0.63)],
  );
  assert.deepEqual(times[5], [6.8, 7.1, 7.3, 8.1, 8.2, 8.3, 8.4, 8.5, 8.6]);
});

test("星響から1.4秒後、星極から演出込みで4.95秒後に通常攻撃を開始できる", () => {
  for (const [id, delay] of [
    ["resonance", 1400],
    ["ultimate", 4950],
  ] as const) {
    const combat = soloBattle(minamotoChiyoId);
    const { main } = combat;
    combat.switchTo(main);
    combat.gainFixedCharge(main.character.actor, 100);
    const start = combat.time;
    combat.startAction(main, actionFor(combat, main, id));
    assert.equal(combat.inputReadyAt({ category: "通常攻撃" }) - start, delay);
    if (id === "ultimate") assert.equal(combat.inputReadyAt() - start, delay);
  }
});
