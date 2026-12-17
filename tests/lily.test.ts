import assert from "node:assert/strict";
import test from "node:test";
import { Combat, second } from "../src/simulation/combat.ts";
import { scenarioWithParty } from "../src/simulation/preset.ts";
import { actionFor } from "./characters/actions.ts";
import {
  lilyId,
  lilyName,
  lurukaId,
  rubinaId,
} from "./characters/identities.ts";

for (const stage of [0, 1, 2]) {
  test(`${lilyName}の調律${stage}で星響の命中後と交代後に続く効果`, () => {
    const scenario = scenarioWithParty(
      [rubinaId, lilyId, lurukaId],
      [{}, { characterStage: stage }],
    );
    const [main, member] = scenario.members;
    const combat = new Combat(scenario);
    combat.switchTo(member);
    combat.startAction(member, actionFor(combat, member, "resonance"));
    assert.ok(combat.hasBuff("意志"));
    assert.equal(combat.hasBuff("不屈の心"), false);
    combat.switchTo(main, { waitForEffects: false });
    assert.equal(combat.hasBuff("風に舞う綿羽"), stage >= 2);
    assert.ok(combat.hasBuff("守護"));
    combat.advanceUntil(combat.time + second);
    assert.equal(combat.countMarks("wind"), 1);
    assert.ok(combat.hasBuff("不屈の心"));
    combat.advanceUntil(combat.time + 15 * second);
    assert.equal(combat.hasBuff("風に舞う綿羽"), false);
    assert.ok(combat.hasBuff("不屈の心"));
    combat.advanceUntil(combat.time + 10 * second);
    assert.equal(combat.hasBuff("不屈の心"), false);
    assert.equal(combat.hasBuff("意志"), stage >= 1);
  });
}

test(`${lilyName}の星極はエネミーに命中すると風の刻印を3つ獲得する`, () => {
  const scenario = scenarioWithParty([rubinaId, lilyId, lurukaId]);
  const [, member] = scenario.members;
  const combat = new Combat(scenario);
  combat.switchTo(member);
  combat.gainFixedCharge(member.character.actor, 100);
  combat.startAction(member, actionFor(combat, member, "ultimate"));
  assert.equal(combat.countMarks("wind"), 0);
  combat.advanceUntil(combat.time + 5 * second);
  assert.equal(combat.countMarks("wind"), 3);
});

test(`${lilyName}の星響スキルは調律4と6でダメージ倍率がそれぞれ20%上がる`, () => {
  for (const [stage, expected] of [
    [0, 4.2],
    [4, 5.04],
    [6, 5.88],
  ]) {
    const scenario = scenarioWithParty(
      [rubinaId, lilyId, lurukaId],
      [{}, { characterStage: stage }],
    );
    const [, member] = scenario.members;
    const combat = new Combat(scenario);
    combat.switchTo(member);
    combat.startAction(member, actionFor(combat, member, "resonance"));
    combat.advanceUntil(combat.time + second);
    const total = combat
      .result()
      .damageEvents.filter(
        (hit) =>
          hit.actor === member.character.actor &&
          hit.actionCategory === "星響スキル" &&
          hit.calculation.kind === "normal",
      )
      .reduce((sum, hit) => sum + hit.calculation.multiplier, 0);
    assert.ok(Math.abs(total - expected) < 1e-9);
  }
});
