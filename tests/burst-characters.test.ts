import assert from "node:assert/strict";
import test from "node:test";
import { Combat } from "../src/simulation/combat.ts";
import { plannedActions, projectMarks } from "../src/simulation/marks.ts";
import { scenarioWithParty } from "../src/simulation/preset.ts";
import type { Element } from "../src/simulation/types.ts";

for (const [id, name, element] of [
  ["shalle", "シャル", "water"],
  ["peipei", "ペイペイ", "earth"],
] as const) {
  test(`${name}は同属性の刻印2つでチャージ攻撃を強化し、刻印を保持する`, () => {
    const scenario = scenarioWithParty([id, "maple", "mitty"]);
    const [main] = scenario.members;
    const { actor, rotation } = main.character;
    function attack(extraMark?: Element) {
      const combat = new Combat({
        ...scenario,
        enemy: { ...scenario.enemy, stance: undefined },
      });
      const [resonance] = rotation(combat, main);
      combat.perform(main, actor, resonance);
      if (extraMark) combat.gainMarks(extraMark, 2);
      const charged = rotation(combat, main)[0];
      const demand = projectMarks(
        combat,
        plannedActions(combat, actor, [charged]),
      ).missing;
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
      return { demand, damage: entry.damage };
    }
    const plain = attack();
    assert.ok((plain.demand[element] ?? 0) > 0);
    assert.ok((plain.demand.light ?? 0) > 0);
    for (const mark of [element, "light"] as const) {
      const enhanced = attack(mark);
      assert.deepEqual(enhanced.demand, {});
      assert.ok(enhanced.damage > plain.damage);
    }
  });
}

test("修行中はEXを伴わない地・光属性の命中でも効果を発動する", () => {
  const scenario = scenarioWithParty(["peipei", "maple", "mitty"]);
  const [main] = scenario.members;
  const { actor, rotation } = main.character;
  const combat = new Combat(scenario);
  combat.perform(main, actor, rotation(combat, main)[0]);
  assert.ok(combat.hasBuff("修行中/光", actor.id));
  assert.ok(combat.hasBuff("修行中/チャージ攻撃", actor.id));
  assert.equal(
    combat
      .result()
      .damageEvents.some(({ category }) => category.includes("EX")),
    false,
  );
});
