import assert from "node:assert/strict";
import test from "node:test";
import { actorKey } from "../src/simulation/characters/identity.ts";
import { Combat, second } from "../src/simulation/combat.ts";
import { preset } from "../src/simulation/preset.ts";
import { simulate } from "../src/simulation/simulate.ts";
import { partyTarget } from "../src/simulation/types.ts";

test("戦闘の記録を有効にしても行動、ダメージ、集計結果が一致する", () => {
  const scenario = { ...preset, duration: 60 * second };
  const { trace, ...recorded } = simulate(scenario, { trace: true });
  assert.deepEqual(recorded, simulate(scenario));
  assert.ok(trace);
  assert.deepEqual(structuredClone(trace), trace);
  assert.equal(trace.actions.length, recorded.timeline.length);
  const trigger = (category: string) =>
    trace.actions[
      recorded.timeline.findIndex((entry) => entry.category === category)
    ]?.trigger ?? "";
  assert.match(trigger("特殊スキル"), /出場中/);
  assert.match(trigger("スキル"), /命中/);
  assert.match(trigger("星閃スキル"), /登場|退場/);
  assert.match(trigger("スターリンク攻撃"), /体勢ゲージ/);
  const broken = recorded.timeline.findIndex(
    (entry) => entry.action === "ブレイク",
  );
  assert.match(trace.actions[broken].trigger ?? "", /体勢ゲージが0/);
  for (const [index, action] of trace.actions.entries()) {
    assert.equal(
      action.damageEffectIds.length,
      recorded.timeline[index].damageEvents.length,
    );
    for (const id of [
      ...action.effectIds,
      ...action.grantedEffectIds,
      ...action.damageEffectIds.flat(),
    ])
      assert.equal(trace.effects[id].id, id);
  }
});

test("戦闘開始時、発動時、命中時の効果と状態を区別し、更新・解除した時刻を記録する", () => {
  const member = {
    ...preset.members[0],
    disabledKibo: true as const,
    disabledEquipment: true as const,
    disabledAnima: true as const,
  };
  const actor = member.character.actor;
  const id = actorKey(actor);
  const combat = new Combat(
    { ...preset, members: [member] },
    {
      trace: true,
      initialState: {
        opening: "already-active",
        charges: { [id]: 40 },
        marks: { wood: 1 },
      },
    },
  );
  const buff = {
    id: "攻撃力増加",
    target: partyTarget,
    duration: 10,
    bonuses: { attackRate: 0.1 },
  };
  combat.buff(buff);
  combat.buff({
    id: "属性ダメージ増加",
    target: partyTarget,
    duration: 10,
    bonuses: { elementDamageBonus: 0.2 },
    elements: ["fire"],
  });
  combat.startAction(member, {
    id: "test",
    name: "通常攻撃",
    category: "通常攻撃",
    chargeCost: 15,
    hits: [
      {
        at: 1,
        element: "water",
        multiplier: 1,
        grantsMarks: { wood: 1 },
        partyBuff: buff,
      },
      { at: 2, element: "fire", multiplier: 1 },
    ],
  });
  combat.advanceUntil(3 * second);
  combat.removeBuff(buff.id, partyTarget);
  const { trace } = combat.result();
  assert.ok(trace);
  assert.equal(trace.initialState.charges[id], 40);
  assert.equal(trace.initialState.marks.wood, 1);
  const [first, element, renewed] = trace.effects;
  assert.equal(first.scheduledEndSeconds, 10);
  assert.equal(first.endSeconds, 1);
  assert.equal(renewed.startSeconds, 1);
  assert.equal(renewed.scheduledEndSeconds, 11);
  assert.equal(renewed.endSeconds, 3);
  const [action] = trace.actions;
  assert.deepEqual(action.effectIds, [first.id, element.id]);
  assert.ok(action.grantedEffectIds.includes(renewed.id));
  assert.deepEqual(action.damageEffectIds[0], [first.id]);
  assert.deepEqual(
    new Set(action.damageEffectIds[1]),
    new Set([element.id, renewed.id]),
  );
  assert.ok(
    action.stateChanges.some(
      (change) =>
        change.before === 40 && change.after === 25 && change.timeSeconds === 0,
    ),
  );
  assert.ok(
    action.stateChanges.some(
      (change) =>
        change.name === "刻印 木" &&
        change.before === 1 &&
        change.after === 2 &&
        change.timeSeconds === 1,
    ),
  );
});

test("クールタイムを短縮した行動と即時再使用できるようにした行動を区別する", () => {
  const member = preset.members[0];
  const combat = new Combat(preset, { trace: true });
  const skill = { id: "test", name: "テスト", cooldown: 10 };
  combat.startAction(member, skill);
  for (const duration of [2, Infinity]) {
    combat.startAction(member, {
      id: "test2",
      name: "短縮",
      onStart(c, actor) {
        c.reduceActionCooldown(actor, skill, duration);
      },
    });
  }
  const trace = combat.result().trace;
  assert.ok(trace);
  const [cast, reduced, reset] = trace.actions.map((action) =>
    action.stateChanges.find((change) => change.name.includes("テスト")),
  );
  assert.ok(cast && reduced && reset);
  assert.equal(cast.after, reduced.before);
  assert.equal(reduced.after, Number(reduced.before) - 2);
  assert.equal(reset.before, reduced.after);
  assert.equal(reset.after, 0);
});
