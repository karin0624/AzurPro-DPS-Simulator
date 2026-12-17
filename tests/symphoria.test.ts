import assert from "node:assert/strict";
import test from "node:test";
import { second } from "../src/simulation/combat.ts";
import { actionFor, performActions, soloBattle } from "./characters/actions.ts";
import { symphoriaId, symphoriaName } from "./characters/identities.ts";

const normals = ["normal-1", "normal-2", "normal-3"];

test(`${symphoriaName}は調律2から移動射撃でも風語を獲得し、10回目の命中で風の息吹を得る`, () => {
  for (const stage of [1, 2]) {
    const combat = soloBattle(symphoriaId, stage);
    const { main } = combat;
    performActions(
      combat,
      main,
      ...normals,
      "normal-1",
      "normal-2",
      "moving-shot",
    );
    assert.equal(combat.countMarks("wind"), stage === 2 ? 1 : 0);
    if (stage === 1) performActions(combat, main, "normal-1");
    assert.ok(combat.hasBuff("風の息吹", symphoriaId));
    performActions(combat, main, ...normals, ...normals);
    assert.equal(combat.countMarks("wind"), 1);
    assert.equal(
      combat.result().damageEvents.at(-1)?.calculation.bonuses
        .temporaryExStrength,
      stage === 2 ? 150 : 0,
    );
    combat.advanceUntil(combat.time + 15 * second);
    performActions(combat, main, ...normals);
    assert.equal(combat.countMarks("wind"), 1);
    assert.ok(!combat.hasBuff("風の息吹", symphoriaId));
  }
});

test("開花はチャージ攻撃が4回命中した次の一撃で発動し、風か木の刻印を1つ消費する", () => {
  const combat = soloBattle(symphoriaId, 6);
  const { main } = combat;
  combat.gainMarks("wood", 1);
  performActions(combat, main, ...normals, ...normals, "charged", "charged");
  assert.equal(combat.buffStacks("風の囁き", symphoriaId), 4);
  assert.equal(combat.countMarks("wind"), 1);
  performActions(combat, main, "charged");
  assert.equal(combat.countMarks("wind"), 0);
  assert.equal(combat.countMarks("wood"), 1);
  performActions(combat, main, "charged", "charged");
  assert.equal(combat.countMarks("wood"), 0);
  assert.deepEqual(
    combat
      .result()
      .damageEvents.filter(({ calculation }) => calculation.kind === "ex")
      .map(({ category }) => category),
    ["風属性EXダメージ", "木属性EXダメージ"],
  );
});

test("チャージ中に通常攻撃の最後の矢で風の息吹を得ても、次の2発で開花を発動できる", () => {
  const combat = soloBattle(symphoriaId, 0, { 風語: 7, 開花: 3 });
  const { main } = combat;
  combat.startAction(main, actionFor(combat, main, "normal-3", "normal-2"));
  const charge = actionFor(combat, main, "charged");
  combat.advanceUntil(combat.inputReadyAt(charge));
  assert.ok(!combat.hasBuff("風の息吹", symphoriaId));
  combat.perform(main, main.character.actor, charge);
  assert.ok(combat.hasBuff("風の息吹", symphoriaId));
  assert.equal(combat.countMarks("wind"), 0);
});

test("登場時に得た木の刻印を星響スキルで消費し、調律1から風の刻印を1つ得る", () => {
  for (const stage of [0, 1]) {
    const combat = soloBattle(symphoriaId, stage);
    combat.switchTo(combat.main);
    assert.equal(combat.countMarks("wood"), 1);
    performActions(combat, combat.main, "resonance");
    assert.equal(combat.countMarks("wood"), 0);
    assert.equal(combat.countMarks("wind"), stage);
    const hits = combat.result().damageEvents;
    assert.equal(
      hits.filter(({ actionCategory }) => actionCategory === "星響スキル")
        .length,
      14,
    );
    assert.equal(
      hits.filter(({ category }) => category === "木属性EXダメージ").length,
      1,
    );
  }
});

test("星極スキルは各属性の刻印を最大2つずつ消費し、調律4では風を消費した時だけ木のEXダメージを追加する", () => {
  for (const [stage, wind, multipliers] of [
    [3, 3, [0.8, 0.8]],
    [4, 3, [0.8, 0.4, 0.8]],
    [4, 0, [0.8]],
  ] as const) {
    const combat = soloBattle(symphoriaId, stage);
    let hits = 0;
    combat.main.character.actor.onDamage = () => {
      hits++;
    };
    combat.gainMarks("wind", wind);
    combat.gainMarks("wood", 3);
    combat.gainFixedCharge(combat.main.character.actor, 100);
    performActions(combat, combat.main, "ultimate");
    assert.equal(hits, 6);
    assert.equal(combat.countMarks("wind"), Math.max(0, wind - 2));
    assert.equal(combat.countMarks("wood"), 1);
    assert.deepEqual(
      combat
        .result()
        .damageEvents.filter(({ calculation }) => calculation.kind === "ex")
        .map(({ calculation }) => calculation.multiplier),
      multipliers,
    );
  }
});
