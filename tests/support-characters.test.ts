import assert from "node:assert/strict";
import test from "node:test";
import { Combat } from "../src/simulation/combat.ts";
import { projectMarks } from "../src/simulation/marks.ts";
import { scenarioWithParty } from "../src/simulation/preset.ts";

test("星臨者は上限まで直近の属性の刻印を補い、上限に達したら別の属性を得る", () => {
  const scenario = scenarioWithParty(["shalle", "starborn", "luruka"]);
  const [, member] = scenario.members;
  const { actor, onExit } = member.character;
  assert.ok(onExit);
  const combat = new Combat(scenario);
  combat.gainMarks("water", 4);
  const grants = [[actor, onExit]] as const;
  const { stock } = projectMarks(combat, grants);
  assert.equal(stock.water, 5);
  combat.perform(member, actor, onExit);
  assert.equal(combat.countMarks("water"), 5);
  const [resonance] = member.character.rotation(combat, member);
  assert.equal(typeof resonance, "object");
  if (typeof resonance === "function") throw new Error();
  const overflow = projectMarks(combat, [[actor, resonance]]);
  combat.perform(member, actor, resonance);
  assert.equal(combat.countMarks("water"), 5);
  assert.notEqual(combat.lastObtainedMark, "water");
  assert.equal(overflow.lastMark, combat.lastObtainedMark);
  assert.ok(combat.lastObtainedMark);
  assert.equal(combat.countMarks(combat.lastObtainedMark), 1);
});

test("秘流の源は2回分を順次回復し、派生チャージ攻撃は水の刻印と防御低下を与える", () => {
  const scenario = scenarioWithParty(["shalle", "luruka", "anais"]);
  const [, member] = scenario.members;
  const { actor } = member.character;
  const combat = new Combat(scenario);
  const [resonance, charge] = member.character.rotation(combat, member);
  assert.ok(typeof resonance === "object");
  combat.perform(member, actor, resonance);
  combat.perform(member, actor, charge);
  assert.equal(combat.countMarks("water"), 1);
  assert.ok(combat.hasBuff("流水のアウラ"));
  combat.perform(member, actor, resonance);
  assert.equal(combat.ready(actor, resonance), false);
  combat.reduceResonanceCooldowns(24);
  assert.ok(combat.ready(actor, resonance));
  combat.perform(member, actor, resonance);
  assert.equal(combat.ready(actor, resonance), false);
});

test("アニスの6凸は星極で光の刻印を消費して、味方全員に星極チャージを配る", () => {
  const scenario = scenarioWithParty(["peipei", "anais", "luruka"]);
  const [, member] = scenario.members;
  const { actor } = member.character;
  const combat = new Combat(scenario);
  combat.gainFixedCharge(actor, 100);
  const rotation = member.character.rotation(combat, member);
  for (const action of rotation) combat.perform(member, actor, action);
  assert.equal(combat.countMarks("light"), 0);
  assert.deepEqual(
    combat.timeline.find(({ action }) => action === "治療の時間")?.marks,
    { light: -1 },
  );
  for (const { character } of combat.members)
    assert.ok(
      combat.ready(character.actor, {
        id: "ultimate",
        name: "星極スキル",
        chargeCost: 8,
      }),
    );
});
