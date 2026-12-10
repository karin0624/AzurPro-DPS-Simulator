import assert from "node:assert/strict";
import test from "node:test";
import { Combat } from "../src/simulation/combat.ts";
import {
  resolveActions,
  rotationFor,
  supportRotationsFor,
} from "../src/simulation/execution.ts";
import { scenarioWithParty } from "../src/simulation/preset.ts";
import {
  advanceTo,
  project,
  projectedState,
  runDecision,
} from "../src/simulation/search.ts";
import type { Action } from "../src/simulation/types.ts";

test("出場中の命中チャージは出場者の回復効率を反映して控え2人に半分ずつ入る", () => {
  const scenario = scenarioWithParty(["shalle", "starborn", "luruka"]);
  const members = scenario.members.map((member, index) => ({
    ...member,
    kibo: { ...member.kibo, skills: [] },
    character: {
      ...member.character,
      onEntry: undefined,
      onExit: undefined,
      actor: {
        ...member.character.actor,
        chargePerSecond: undefined,
        bonuses: { chargeRecovery: index === 0 ? 0.5 : 1 },
      },
    },
  }));
  const [main, next] = members;
  const combat = new Combat({ ...scenario, members });
  const attack: Action = {
    id: "attack",
    name: "攻撃",
    hits: [{ at: 0.1, element: "water", multiplier: 1, charge: 10 }],
  };
  const canSpend = (index: number, chargeCost: number) =>
    combat.ready(members[index].character.actor, {
      id: "ultimate",
      name: "星極スキル",
      chargeCost,
    });

  combat.switchTo(main);
  combat.perform(main, main.character.actor, attack);
  for (const [index, charge] of [15, 7.5, 7.5].entries()) {
    assert.equal(canSpend(index, charge), true);
    assert.equal(canSpend(index, charge + 0.01), false);
  }

  combat.switchTo(next);
  combat.gainFixedCharge(next.character.actor, 87.5);
  combat.perform(next, next.character.actor, attack);
  for (const [index, charge] of [25, 100, 17.5].entries()) {
    assert.equal(canSpend(index, charge), true);
    assert.equal(canSpend(index, charge + 0.01), false);
  }
});

test("控えに回った攻撃者の遅れて当たる判定と、効果によるチャージは共有しない", () => {
  const scenario = scenarioWithParty(["shalle", "starborn", "luruka"]);
  const [main, next, reserve] = scenario.members;
  const combat = new Combat(scenario);
  const attack: Action = {
    id: "delayed",
    name: "遅れて当たる攻撃",
    hits: [{ at: 0.5, element: "water", multiplier: 1, charge: 20 }],
    onStart: (battle, actor) => battle.gainCharge(actor, 10),
  };
  const ultimate: Action = { id: "ult", name: "星極スキル", chargeCost: 5 };

  combat.switchTo(main);
  const impactAt = combat.time + 500;
  combat.startAction(main, attack);
  combat.switchTo(next, { waitForEffects: false });
  while (combat.time < impactAt) combat.wait(impactAt);
  assert.ok(
    combat.ready(main.character.actor, { ...ultimate, chargeCost: 20 }),
  );
  assert.equal(combat.ready(next.character.actor, ultimate), false);
  assert.equal(combat.ready(reserve.character.actor, ultimate), false);
});

test("星臨者は上限まで直近の属性の刻印を補い、上限に達したら別の属性を得る", () => {
  const scenario = scenarioWithParty(["shalle", "starborn", "luruka"]);
  const [, member] = scenario.members;
  const { actor, onExit } = member.character;
  assert.ok(onExit);
  const combat = new Combat(scenario);
  combat.gainMarks("water", 4);
  combat.perform(member, actor, onExit);
  assert.equal(combat.countMarks("water"), 5);
  const [resonance] = runDecision(rotationFor(combat, member));
  assert.equal(typeof resonance, "object");
  if (typeof resonance === "function") throw new Error();
  combat.perform(member, actor, resonance);
  assert.equal(combat.countMarks("water"), 5);
  assert.notEqual(combat.lastObtainedMark, "water");
  assert.ok(combat.lastObtainedMark);
  assert.equal(combat.countMarks(combat.lastObtainedMark), 1);
});

test("秘流の源は2回分を順次回復し、派生チャージ攻撃は水の刻印と防御低下を与える", () => {
  const scenario = scenarioWithParty(["shalle", "luruka", "anais"]);
  const [, member] = scenario.members;
  const { actor } = member.character;
  const combat = new Combat(scenario);
  const [resonance, charge] = runDecision(rotationFor(combat, member));
  assert.ok(typeof resonance === "object");
  combat.perform(member, actor, resonance);
  combat.perform(member, actor, runDecision(resolveActions(combat, charge)));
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
  const rotation = runDecision(rotationFor(combat, member));
  for (const action of rotation)
    combat.perform(member, actor, runDecision(resolveActions(combat, action)));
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

test("分岐前に入力した寒悠悠の星極は各分岐と元の戦闘で宝物発見！を発動する", () => {
  const scenario = scenarioWithParty(["rubina", "han-youyou", "mitty"]);
  const [, member] = scenario.members;
  const { actor } = member.character;
  const combat = new Combat(scenario);
  combat.switchTo(member);
  combat.gainFixedCharge(actor, 100);
  const ultimate = runDecision(supportRotationsFor(combat, member)).find(
    ({ effect }) => !effect,
  )?.rotation[0];
  assert.ok(ultimate && typeof ultimate !== "function");
  combat.buff({ id: "焔火", target: actor.id, duration: 10 });
  combat.startAction(member, ultimate);
  function* observeTreasure() {
    yield* advanceTo(combat.actionDeadline, (state) =>
      state.hasBuff("宝物発見！"),
    );
    return (yield* projectedState()).hasBuff("宝物発見！");
  }
  for (let i = 0; i < 2; i++) {
    const activated = runDecision(project(combat, observeTreasure()));
    assert.ok(activated);
    assert.equal(combat.hasBuff("宝物発見！"), false);
  }
  combat.advanceUntil(combat.actionDeadline, (state) =>
    state.hasBuff("宝物発見！"),
  );
  assert.ok(combat.hasBuff("宝物発見！"));
});
