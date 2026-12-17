import assert from "node:assert/strict";
import test from "node:test";
import { Combat, second } from "../src/simulation/combat.ts";
import { scenarioWithParty } from "../src/simulation/preset.ts";
import { actionFor, performActions } from "./characters/actions.ts";
import {
  mapleId,
  mittyId,
  teraraId,
  teraraName,
} from "./characters/identities.ts";

function battle(characterStage: number) {
  const scenario = scenarioWithParty(
    [teraraId, mapleId, mittyId],
    [{ characterStage }],
  );
  const member = { ...scenario.members[0], disabledKibo: true } as const;
  const combat = new Combat({ ...scenario, members: [member] });
  return { combat, member };
}

test(`${teraraName}は通常攻撃5段目とそこから派生するチャージ攻撃で火の刻印を1つずつ消費する`, () => {
  const { combat, member } = battle(0);
  combat.gainMarks("fire", 2);
  performActions(
    combat,
    member,
    "normal-1",
    "normal-2",
    "normal-3",
    "normal-4",
  );
  assert.equal(combat.countMarks("fire"), 2);
  assert.ok(!combat.hasBuff("燃焼", teraraId));
  combat.perform(
    member,
    member.character.actor,
    actionFor(combat, member, "normal-5", "normal-4"),
  );
  assert.equal(combat.countMarks("fire"), 1);
  assert.ok(combat.hasBuff("燃焼", teraraId));
  performActions(combat, member, "derived-charged");
  assert.equal(combat.countMarks("fire"), 0);
  assert.ok(!combat.hasBuff("燃焼", teraraId));
  assert.equal(actionFor(combat, member, "charged").name, "チャージ攻撃");
});

test(`${teraraName}の星極スキルは火と風の刻印を最大2つずつ消費し、燃焼とEX強度上昇を15秒間付与する`, () => {
  const { combat, member } = battle(0);
  combat.gainMarks("fire", 3);
  combat.gainMarks("wind", 1);
  combat.gainFixedCharge(member.character.actor, 100);
  performActions(combat, member, "ultimate");
  assert.equal(combat.countMarks("fire"), 1);
  assert.equal(combat.countMarks("wind"), 0);
  combat.advanceUntil(combat.time + 15 * second - 1);
  assert.ok(combat.hasBuff("灼熱の炎舞", teraraId));
  assert.ok(combat.hasBuff("燃焼", teraraId));
  combat.advanceUntil(combat.time + 1);
  assert.ok(!combat.hasBuff("灼熱の炎舞", teraraId));
  assert.ok(!combat.hasBuff("燃焼", teraraId));
});

for (const stage of [0, 1, 2, 4, 6]) {
  test(`${teraraName}の調律${stage}で星響スキルから派生チャージ攻撃につないだときの刻印と強化効果`, () => {
    const { combat, member } = battle(stage);
    const { actor } = member.character;
    assert.equal(combat.hasBuff("平原の風", teraraId), stage >= 1);
    combat.gainFixedCharge(actor, 80);
    performActions(combat, member, "resonance");
    assert.equal(combat.countMarks("fire"), 1);
    assert.equal(combat.countMarks("wind"), stage >= 2 ? 1 : 0);
    performActions(combat, member, "derived-charged");
    assert.equal(combat.countMarks("fire"), 0);
    assert.ok(combat.hasBuff("最強のハンター", teraraId));
    assert.equal(combat.hasBuff("森の息吹", teraraId), stage >= 2);
    assert.equal(combat.hasBuff("山地の地勢", teraraId), stage >= 4);
    assert.equal(
      combat.ready(actor, actionFor(combat, member, "ultimate")),
      stage >= 4,
    );
    assert.equal(combat.hasBuff("シャルルの牙", teraraId), stage >= 6);
  });
}

test(`${teraraName}の調律6では燃焼を更新するたびにシャルルの牙が最大3スタックまで重なる`, () => {
  const { combat, member } = battle(6);
  combat.switchTo(member);
  assert.equal(combat.countMarks("fire"), 1);
  assert.equal(combat.buffStacks("シャルルの牙", teraraId), 1);
  performActions(combat, member, "resonance");
  assert.equal(combat.buffStacks("シャルルの牙", teraraId), 2);
  combat.gainFixedCharge(member.character.actor, 100);
  performActions(combat, member, "ultimate");
  assert.equal(combat.buffStacks("シャルルの牙", teraraId), 3);
  performActions(
    combat,
    member,
    "normal-1",
    "normal-2",
    "normal-3",
    "normal-4",
    "normal-5",
  );
  assert.equal(combat.buffStacks("シャルルの牙", teraraId), 3);
  combat.advanceUntil(combat.time + 24 * second);
  assert.equal(combat.buffStacks("シャルルの牙", teraraId), 0);
});

test("派生チャージ攻撃で自己回復したとき、慈悲の光は本人だけを強化する", () => {
  const equipment = "jihi-no-hikari";
  const combat = new Combat(
    scenarioWithParty([teraraId, mapleId, mittyId], [{ equipment }]),
  );
  performActions(combat, combat.main, "resonance");
  assert.ok(!combat.hasBuff(equipment, teraraId));
  performActions(combat, combat.main, "derived-charged");
  assert.ok(combat.hasBuff(equipment, teraraId));
  assert.ok(!combat.hasBuff(equipment, mapleId));
  assert.ok(!combat.hasBuff(equipment, mittyId));
  combat.advanceUntil(combat.time + 30 * second);
  assert.ok(!combat.hasBuff(equipment, teraraId));
});
