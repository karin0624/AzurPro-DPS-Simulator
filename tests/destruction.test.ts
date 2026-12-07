import assert from "node:assert/strict";
import test from "node:test";
import { Combat, second } from "../src/simulation/combat.ts";
import { scenarioWithParty } from "../src/simulation/preset.ts";
import { simulate } from "../src/simulation/simulate.ts";
import type { Action, Actor, Member } from "../src/simulation/types.ts";

test("追い打ちは6スタックまで通常ダメージを増やし、体勢の回復で消える", () => {
  const actor: Actor = {
    id: "test",
    name: "テスト",
    level: 100,
    baseAttack: 100,
    breakValue: 100,
  };
  const normalAttack: Action = {
    id: "normal",
    name: "通常攻撃",
    category: "通常攻撃",
    hits: [{ at: 0, element: "ice", multiplier: 1, breakMultiplier: 1 }],
  };
  const consumesMarks: Action = {
    id: "consume",
    name: "チャージ攻撃",
    category: "チャージ攻撃",
    hits: [
      {
        at: 0,
        element: "ice",
        multiplier: 0,
        consumes: { ice: 5 },
        breakMultiplierPerMark: 0.2,
      },
    ],
  };
  const member: Member = {
    character: {
      actor,
      elements: ["ice"],
      normalAttack,
      rotation: () => [normalAttack],
    },
    isMain: true,
    kibo: {
      actor: { ...actor, id: "kibo" },
      special: { id: "special", name: "スキル" },
      skills: [],
    },
    anima: "花ノ舞",
    animaStage: 0,
    equipment: "慈悲の光",
  };
  const combat = new Combat({
    members: [member],
    duration: 4 * second,
    windCharge: { held: 0, consumed: 0 },
    enemy: {
      level: 100,
      defense: 0,
      stance: { max: 100, breakDuration: second, damageMultiplier: 1.5 },
    },
  });
  combat.switchTo(member);
  combat.gainMarks("ice", 5);
  combat.perform(member, actor, consumesMarks);
  combat.schedule(1, () => combat.gainMarks("ice", 1));
  combat.startAction(member, {
    ...consumesMarks,
    hits: [
      {
        at: 1,
        element: "ice",
        multiplier: 0,
        consumes: { ice: 1 },
        breakMultiplier: 1,
        breakMultiplierPerMark: 0.2,
      },
    ],
  });
  combat.gainMarks("ice", 5);
  combat.perform(member, actor, consumesMarks);
  combat.perform(member, actor, normalAttack);
  combat.wait(second);
  combat.perform(member, actor, normalAttack);
  assert.deepEqual(
    combat.result().damageEvents.map(({ damage }) => Math.round(damage)),
    [200, 300, 240, 40, 165],
  );
});

test("ノノは既定の6凸で登場時に地の刻印を補い、3凸でブレイク値が増える", () => {
  const ids = ["rubina", "nono", "mitty"] as const;
  const scenario = scenarioWithParty(ids);
  const [, nono] = scenario.members;
  const [, unmodified] = scenarioWithParty(ids, [
    {},
    { characterStage: 0 },
  ]).members;
  assert.equal(nono.characterStage, 6);
  assert.equal(
    (nono.character.actor.breakValue ?? 0) -
      (unmodified.character.actor.breakValue ?? 0),
    40,
  );
  const combat = new Combat(scenario);
  combat.switchTo(nono);
  assert.equal(
    combat.timeline.find(({ action }) => action === "ドッカンハンマー")?.marks
      .earth,
    2,
  );
});

test("破壊キャラは通常の編成から体勢を削る", () => {
  for (const [id, move] of [
    ["cathbelle", "メイドの挨拶"],
    ["faridah", "裂空の刃"],
    ["abby", "アビィダッシュ"],
    ["nono", "ヘビースマッシュ"],
  ] as const) {
    const scenario = scenarioWithParty(["rubina", id, "mitty"]);
    const [, support] = scenario.members;
    const result = simulate(scenario);
    assert.ok(
      result.timeline.some(
        ({ memberId, action }) => memberId === id && action === move,
      ),
    );
    assert.ok(
      (result.stanceDamageByActor.get(support.character.actor) ?? 0) > 0,
    );
  }
});
