import assert from "node:assert/strict";
import test from "node:test";
import { actorKey } from "../src/simulation/characters/identity.ts";
import { Combat } from "../src/simulation/combat.ts";
import { scenarioWithParty } from "../src/simulation/preset.ts";
import type { Element } from "../src/simulation/types.ts";
import { actionFor, performActions } from "./characters/actions.ts";
import {
  mapleId,
  mittyId,
  peipeiId,
  peipeiName,
  rubinaId,
  rubinaName,
  shalleId,
  shalleName,
} from "./characters/identities.ts";

for (const [id, name, element] of [
  [shalleId, shalleName, "water"],
  [peipeiId, peipeiName, "earth"],
] as const) {
  test(`${name}は同属性の刻印2つでチャージ攻撃を強化し、刻印を保持する`, () => {
    const scenario = scenarioWithParty([id, mapleId, mittyId]);
    const [main] = scenario.members;
    const { actor } = main.character;
    function attack(extraMark?: Element) {
      const combat = new Combat({
        ...scenario,
        enemy: { ...scenario.enemy, stance: undefined },
      });
      const resonance = actionFor(combat, main, "resonance");
      combat.perform(main, actor, resonance);
      if (extraMark) combat.gainMarks(extraMark, 2);
      const charged = actionFor(
        combat,
        main,
        id === shalleId ? "charged-spear" : "enhanced-charged-1",
        "resonance",
      );
      const stock = [combat.countMarks(element), combat.countMarks("light")];
      combat.perform(main, actor, charged);
      assert.deepEqual(
        [combat.countMarks(element), combat.countMarks("light")],
        stock,
      );
      const entry = combat.timeline.findLast(
        (e) => e.actor === actor && e.category === "チャージ攻撃",
      );
      assert.ok(entry);
      return entry.damage;
    }
    const plain = attack();
    assert.ok(plain > 0);
    for (const mark of [element, "light"] as const) {
      const enhanced = attack(mark);
      assert.ok(enhanced > plain);
    }
  });
}

test("修行中はEXを伴わない地・光属性の命中でも効果を発動する", () => {
  const scenario = scenarioWithParty([peipeiId, mapleId, mittyId]);
  const [main] = scenario.members;
  const { actor } = main.character;
  const combat = new Combat(scenario);
  performActions(combat, main, "resonance");
  assert.ok(combat.hasBuff("in-training/光", actorKey(actor)));
  assert.ok(combat.hasBuff("in-training/チャージ攻撃", actorKey(actor)));
  assert.equal(
    combat
      .result()
      .damageEvents.some(({ category }) => category.includes("EX")),
    false,
  );
});

test(`${rubinaName}は火の刻印が待ち時間中でもリロードして強化通常攻撃を撃つ`, () => {
  const scenario = scenarioWithParty([rubinaId, mapleId, mittyId]);
  const [main] = scenario.members;
  const { actor } = main.character;
  const combat = new Combat(scenario);
  const resonance = actionFor(combat, main, "resonance");
  combat.perform(main, actor, resonance);
  function performNext(id: string) {
    const action = actionFor(combat, main, id);
    combat.perform(main, actor, action);
    const entry = combat.timeline.at(-1);
    assert.ok(entry);
    return entry;
  }
  const first = performNext("charged");
  assert.equal(first.marks.fire, 1);
  assert.equal(performNext("enhanced-normal-1").action, "強化通常攻撃");
  const stacks = combat.buffStacks("レッドホット", actorKey(actor));
  const reload = performNext("charged");
  assert.equal(reload.action, "チャージ攻撃");
  assert.ok(reload.at - first.at < 10_000);
  assert.equal(reload.marks.fire, undefined);
  assert.equal(combat.buffStacks("レッドホット", actorKey(actor)), stacks + 1);
  const shot = performNext("enhanced-normal-1");
  assert.equal(shot.action, "強化通常攻撃");
  assert.ok(shot.damage > 0);
  while (combat.time < first.at + 10_000) combat.wait(first.at + 10_000);
  assert.equal(performNext("charged").marks.fire, 1);
});
