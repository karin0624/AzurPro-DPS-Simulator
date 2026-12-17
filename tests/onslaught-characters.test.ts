import assert from "node:assert/strict";
import test from "node:test";
import { actionFor, performActions, soloBattle } from "./characters/actions.ts";
import { morwynId, morwynName } from "./characters/identities.ts";

test(`${morwynName}は星閃と星響のどちらからでも追撃を出し、通常攻撃の4段目につなげる`, () => {
  for (const previous of ["entry", "resonance"]) {
    const combat = soloBattle(morwynId);
    const { main } = combat;
    combat.switchTo(main);
    if (previous === "resonance") performActions(combat, main, previous);
    combat.gainMarks("lightning", 2);
    let last = previous;
    for (const [id, marks] of [
      ["follow-up", 1],
      ["normal-4", 0],
      ["normal-5", 1],
    ] as const) {
      combat.perform(
        main,
        main.character.actor,
        actionFor(combat, main, id, last),
      );
      assert.equal(combat.countMarks("lightning"), marks);
      last = id;
    }
    assert.equal(
      combat
        .result()
        .damageEvents.filter(({ calculation }) => calculation.kind === "ex")
        .length,
      2,
    );
  }
});

test(`${morwynName}は煌めきがなくても通常攻撃の5段目で雷の刻印を獲得する`, () => {
  const combat = soloBattle(morwynId);
  combat.gainMarks("lightning", 1);
  performActions(
    combat,
    combat.main,
    "normal-1",
    "normal-2",
    "normal-3",
    "normal-4",
    "normal-5",
  );
  assert.equal(combat.countMarks("lightning"), 2);
});

test(`${morwynName}は雷の刻印を持っているとチャージ攻撃で星極チャージを追加回復する`, () => {
  for (const marks of [0, 1]) {
    const combat = soloBattle(morwynId);
    const { main } = combat;
    const { actor } = main.character;
    combat.gainFixedCharge(actor, 95);
    if (marks) combat.gainMarks("lightning", marks);
    performActions(combat, main, "charged");
    assert.equal(
      combat.ready(actor, actionFor(combat, main, "ultimate")),
      marks === 1,
    );
    assert.equal(combat.countMarks("lightning"), marks);
  }
});

test(`${morwynName}の星極は雷と風の刻印でそれぞれEXダメージを与え、星閃と星響2回分を回復する`, () => {
  const combat = soloBattle(morwynId, 6);
  const { main } = combat;
  const { actor, onEntry } = main.character;
  assert.ok(onEntry);
  const resonance = actionFor(combat, main, "resonance");
  combat.switchTo(main);
  performActions(
    combat,
    main,
    "resonance",
    "follow-up",
    "resonance",
    "follow-up",
  );
  assert.equal(combat.buffStacks("幻惑", morwynId), 2);
  assert.equal(combat.ready(actor, resonance), false);
  assert.equal(combat.ready(actor, onEntry), false);

  combat.gainMarks("lightning", 3);
  combat.gainMarks("wind", 1);
  combat.gainFixedCharge(actor, 100);
  performActions(combat, main, "ultimate");
  const events = combat
    .result()
    .damageEvents.flatMap(({ calculation }) =>
      calculation.kind === "ex"
        ? [[calculation.element, calculation.multiplier]]
        : [],
    );
  assert.deepEqual(events.sort(), [
    ["lightning", 0.8],
    ["wind", 0.4],
  ]);
  assert.equal(combat.countMarks("lightning"), 1);
  assert.equal(combat.countMarks("wind"), 0);
  assert.equal(combat.buffStacks("幻惑", morwynId), 0);
  assert.equal(combat.ready(actor, onEntry), true);
  assert.equal(combat.ready(actor, resonance), true);
  performActions(combat, main, "resonance");
  assert.equal(combat.ready(actor, resonance), true);
  performActions(combat, main, "resonance");
  assert.equal(combat.ready(actor, resonance), false);
});
