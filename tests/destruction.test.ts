import assert from "node:assert/strict";
import test from "node:test";
import { Combat, second } from "../src/simulation/combat.ts";
import { scenarioWithParty } from "../src/simulation/preset.ts";
import type { Action, Actor, Member } from "../src/simulation/types.ts";
import { actionFor } from "./characters/actions.ts";
import {
  abbyId,
  cathbelleId,
  faridahId,
  mittyId,
  nonoId,
  nonoName,
  rubinaId,
} from "./characters/identities.ts";

test("追い打ちは起き上がりまで6スタック分の通常ダメージを増やし、体勢の回復で消える", () => {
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
    },
    isMain: true,
    kibo: {
      actor: { ...actor, id: "kibo" },
      special: { id: "special", name: "スキル" },
      skills: [],
    },
    anima: "hana-no-mai",
    animaStage: 0,
    equipment: "jihi-no-hikari",
  };
  const combat = new Combat({
    members: [member],
    duration: 4 * second,
    windCharge: { held: 0, consumed: 0 },
    enemy: {
      level: 100,
      defense: 0,
      stance: {
        max: 100,
        breakDuration: second,
        breakEndDuration: second / 2,
        damageMultiplier: 1.5,
      },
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
  combat.gainMarks("ice", 5);
  combat.perform(member, actor, consumesMarks);
  combat.wait(1.5 * second);
  combat.perform(member, actor, normalAttack);
  const { breakWindows, damageEvents } = combat.result();
  assert.deepEqual(
    damageEvents.map(({ at, category, damage }) => [
      at,
      category,
      Math.round(damage),
    ]),
    [
      [0, "氷属性EXダメージ", 200],
      [0, "氷属性EXダメージ", 300],
      [0, "通常攻撃", 240],
      [second, "氷属性EXダメージ", 60],
      [second, "通常攻撃", 240],
      [second, "氷属性EXダメージ", 300],
      [1.5 * second, "通常攻撃", 100],
    ],
  );
  assert.deepEqual(breakWindows, [
    { start: 0, end: second },
    { start: 1.5 * second, end: 2.5 * second },
  ]);
});

test(`${nonoName}は既定の6凸で登場時に地の刻印を補い、3凸でブレイク値が増える`, () => {
  const ids = [rubinaId, nonoId, mittyId] as const;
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
    [cathbelleId, "メイドの挨拶"],
    [faridahId, "裂空の刃"],
    [abbyId, "アビィダッシュ"],
    [nonoId, "ヘビースマッシュ"],
  ] as const) {
    const scenario = scenarioWithParty([rubinaId, id, mittyId]);
    const [, support] = scenario.members;
    const combat = new Combat(scenario);
    combat.switchTo(support);
    combat.perform(
      support,
      support.character.actor,
      actionFor(combat, support, "resonance"),
    );
    const result = combat.result();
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
