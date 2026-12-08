import assert from "node:assert/strict";
import test from "node:test";
import { Combat } from "../src/simulation/combat.ts";
import { plannedActions, projectMarks } from "../src/simulation/marks.ts";
import { scenarioWithParty } from "../src/simulation/preset.ts";
import { simulate } from "../src/simulation/simulate.ts";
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
  assert.ok(combat.hasBuff("in-training/光", actor.id));
  assert.ok(combat.hasBuff("in-training/チャージ攻撃", actor.id));
  assert.equal(
    combat
      .result()
      .damageEvents.some(({ category }) => category.includes("EX")),
    false,
  );
});

test("ペイペイは戦闘終了までに最終撃が間に合うよう星極の順番を変える", () => {
  const scenario = scenarioWithParty(["peipei", "maple", "mitty"]);
  const [main] = scenario.members;
  function opening(duration: number, charge: number) {
    const result = simulate({
      ...scenario,
      duration,
      enemy: { ...scenario.enemy, stance: undefined },
      members: [
        {
          ...main,
          character: {
            ...main.character,
            onEntry: undefined,
            onBattleStart: (combat, actor) =>
              combat.gainFixedCharge(actor, charge),
          },
        },
      ],
    });
    const firstUltimate = result.timeline.find(
      ({ actor, category }) =>
        actor === main.character.actor && category === "星極スキル",
    );
    const hits = result.damageEvents
      .filter(
        ({ actor, category }) =>
          actor === main.character.actor && category === "星極スキル",
      )
      .slice(0, 11);
    assert.equal(hits.length, 11);
    assert.ok(firstUltimate);
    assert.equal(hits[10].at - firstUltimate.at, 1_067);
    return result.timeline
      .filter(
        ({ actor, category }) => actor === main.character.actor && category,
      )
      .map(({ action }) => action);
  }
  assert.equal(opening(2_200, 100)[0], "ペイペイ大気弾");
  for (const charge of [99, 100])
    assert.deepEqual(opening(8_000, charge).slice(0, 3), [
      "陰陽巡気",
      "ペイペイ大気弾",
      "強化チャージ攻撃 1段目",
    ]);
  assert.deepEqual(opening(60_000, 100).slice(0, 6), [
    "陰陽巡気",
    "強化チャージ攻撃 1段目",
    "強化チャージ攻撃 2段目",
    "強化チャージ攻撃 3段目",
    "強化チャージ攻撃 4段目",
    "ペイペイ大気弾",
  ]);
});

test("ペイペイはブレイクに収まる段までチャージして星極を挟み、1段目からつなぐ", () => {
  const scenario = scenarioWithParty(["peipei", "maple", "mitty"]);
  const [main] = scenario.members;
  const { stance } = scenario.enemy;
  assert.ok(stance);
  const charges = [1, 2, 3, 4].map((stage) => `強化チャージ攻撃 ${stage}段目`);
  for (const [breakDuration, beforeUltimate] of [
    [2_000, 1],
    [4_000, 2],
    [9_000, 4],
  ]) {
    const { timeline, damageEvents } = simulate({
      ...scenario,
      duration: 18_000,
      members: [
        {
          ...main,
          kibo: {
            ...main.kibo,
            skills: [],
            special: { ...main.kibo.special, chargeCost: 100 },
          },
          character: {
            ...main.character,
            onEntry: undefined,
            onBattleStart: (combat, actor) =>
              combat.gainFixedCharge(actor, 100),
          },
        },
      ],
      enemy: {
        ...scenario.enemy,
        stance: {
          ...stance,
          max: 100,
          breakDuration,
          jointAttackPoints: [],
        },
      },
    });
    const actions = timeline
      .filter(
        ({ actor, category }) => actor === main.character.actor && category,
      )
      .map(({ action }) => action);
    assert.deepEqual(actions.slice(0, beforeUltimate + 6), [
      "陰陽巡気",
      ...charges.slice(0, beforeUltimate),
      "ペイペイ大気弾",
      ...charges,
    ]);
    const ultimateHits = damageEvents.filter(
      ({ actor, category }) =>
        actor === main.character.actor && category === "星極スキル",
    );
    assert.equal(ultimateHits.length, 11);
    assert.ok(ultimateHits.every(({ duringBreak }) => duringBreak));
  }
});

test("ルビーナは火の刻印が待ち時間中でもリロードして強化通常攻撃を撃つ", () => {
  const scenario = scenarioWithParty(["rubina", "maple", "mitty"]);
  const [main] = scenario.members;
  const { actor, rotation } = main.character;
  const combat = new Combat(scenario);
  const [, resonance] = rotation(combat, main);
  combat.perform(main, actor, resonance);
  function performNext() {
    const [action] = rotation(combat, main);
    const projected = projectMarks(
      combat,
      plannedActions(combat, actor, [action]),
    );
    combat.perform(main, actor, action);
    assert.equal(combat.countMarks("fire"), projected.stock.fire);
    const entry = combat.timeline.at(-1);
    assert.ok(entry);
    return entry;
  }
  const first = performNext();
  assert.equal(first.marks.fire, 1);
  assert.equal(performNext().action, "強化通常攻撃");
  const stacks = combat.buffStacks("レッドホット", actor.id);
  const reload = performNext();
  assert.equal(reload.action, "チャージ攻撃");
  assert.ok(reload.at - first.at < 10_000);
  assert.equal(reload.marks.fire, undefined);
  assert.equal(combat.buffStacks("レッドホット", actor.id), stacks + 1);
  const shot = performNext();
  assert.equal(shot.action, "強化通常攻撃");
  assert.ok(shot.damage > 0);
  while (combat.time < first.at + 10_000) combat.wait(first.at + 10_000);
  assert.equal(performNext().marks.fire, 1);
});
