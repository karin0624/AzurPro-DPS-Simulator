import assert from "node:assert/strict";
import test from "node:test";
import { actorKey } from "../src/simulation/characters/identity.ts";
import { Combat } from "../src/simulation/combat.ts";
import { preset, scenarioWithParty } from "../src/simulation/preset.ts";
import {
  createFastCombat,
  queuedDamage,
} from "../src/simulation/search/fast-combat.mjs";
import {
  type DamageEvent,
  elements,
  type Member,
  type Scenario,
} from "../src/simulation/types.ts";
import type { SimulationOptions } from "../src/simulation/validation.ts";
import { actionFor, soloBattle } from "./characters/actions.ts";
import {
  hanYouyouId,
  hanYouyouName,
  mittyId,
  rubinaId,
  symphoriaId,
} from "./characters/identities.ts";

function fastCombat(scenario: Scenario, options?: SimulationOptions): Combat {
  const combat: unknown = createFastCombat(scenario, options);
  assert.ok(combat instanceof Combat);
  return combat;
}

function cast(combat: Combat, member: Member, id: string) {
  combat.advanceUntil(combat.inputReadyAt());
  combat.switchTo(member, { waitForEffects: false });
  combat.startKiboSpecial(member);
  const action = actionFor(combat, member, id);
  combat.advanceUntil(combat.inputReadyAt(action));
  assert.equal(
    combat.inputRejection(member.character.actor, action),
    undefined,
  );
  combat.startAction(member, action);
}

function state(combat: Combat) {
  return {
    time: combat.time,
    elapsed: combat.battleTime,
    deadline: combat.actionDeadline,
    switchAt: combat.inputReadyAt(),
    attackAt: combat.inputReadyAt({ category: "通常攻撃" }),
    broken: combat.isEnemyBroken,
    joint: combat.availableJointAttack(),
    marks: elements.map((element) => combat.countMarks(element)),
    lastMark: combat.lastObtainedMark,
    buffs: Array.from(
      combat.activeBuffExpiries(),
      ({ id, target, expiresAt }) => [
        id,
        target,
        expiresAt,
        combat.buffStacks(id, target),
      ],
    ),
    members: combat.members.map((member) => {
      const { actor } = member.character;
      return {
        power: combat.attackPower(actor),
        special: combat.canStartKiboSpecial(member),
        resonance: combat.actionRejection(
          actor,
          actionFor(combat, member, "resonance"),
        ),
        ultimate: combat.actionRejection(
          actor,
          actionFor(combat, member, "ultimate"),
        ),
      };
    }),
    actions: combat.timeline.map(({ at, memberId, action }) => [
      at,
      memberId,
      action,
    ]),
  };
}

// FastCombat accumulates hits in event order, not grouped by cast.
function damageInHitOrder(hits: readonly DamageEvent[], prior = 0) {
  return hits.reduce((sum, event) => sum + event.damage, prior);
}

function compare(reference: Combat, branch: Combat, fast: Combat) {
  const expected = state(reference);
  assert.deepEqual(state(branch), expected);
  assert.deepEqual(state(fast), expected);
  const result = reference.result();
  assert.deepEqual(branch.result(), result);
  assert.equal(fast.totalDamage, damageInHitOrder(result.damageEvents));
}

test("3人の交代候補を試す順序を入れ替えても、親と各分岐の結果は個別の戦闘と一致する", () => {
  const options = { initialState: { stance: 500, marks: { fire: 5 } } };
  const { members } = preset;
  for (const first of members) {
    function open(combat: Combat) {
      for (const member of members)
        if (member !== first)
          combat.gainFixedCharge(member.character.actor, 100);
      cast(combat, first, "resonance");
      combat.schedule(1, (current) =>
        current.schedule(0, (next) => {
          assert.ok(next.active);
          next.buff({
            id: "scheduled",
            target: actorKey(next.active.character.actor),
            duration: 5,
            bonuses: { attackRate: 0.2 },
            maxStacks: 2,
          });
        }),
      );
      return combat;
    }
    for (const order of [members, members.toReversed()]) {
      const parent = open(new Combat(preset, options));
      const fastParent = open(fastCombat(preset, options));
      const original = open(new Combat(preset, options));
      compare(original, parent, fastParent);
      for (const second of order) {
        if (second === first) continue;
        const branch = parent.fork();
        const fast = fastParent.fork();
        cast(branch, second, "ultimate");
        cast(fast, second, "ultimate");
        for (const third of order) {
          if (third === second) continue;
          const reference = open(new Combat(preset, options));
          cast(reference, second, "ultimate");
          compare(reference, branch, fast);
          const child = branch.fork();
          const fastChild = fast.fork();
          for (const combat of [reference, child, fastChild])
            cast(combat, third, "charged");
          assert.equal(
            reference.buffStacks("scheduled", actorKey(second.character.actor)),
            1,
          );
          compare(reference, child, fastChild);
          for (const combat of [reference, child, fastChild])
            combat.advanceUntil(combat.actionDeadline);
          compare(reference, child, fastChild);
        }
        compare(original, parent, fastParent);
      }
      for (const combat of [original, parent, fastParent])
        combat.advanceUntil(combat.actionDeadline);
      compare(original, parent, fastParent);
    }
  }
});

test("採点開始前の攻撃の効果を反映し、予約済みの星極スキルの直接ダメージとEXダメージを数える", () => {
  const reference = new Combat(preset);
  const fast = fastCombat(preset);
  const member = preset.members[0];
  const { actor } = member.character;
  for (const combat of [reference, fast]) {
    combat.switchTo(member, { waitForEffects: false });
    combat.startKiboSpecial(member);
    combat.gainFixedCharge(actor, 100);
    combat.gainMarks("wind", 5);
    combat.advanceUntil(
      combat.inputReadyAt(actionFor(combat, member, "ultimate")),
    );
  }
  const firstCast = reference.timeline.length;
  Object.assign(fast, { firstCast });
  for (const combat of [reference, fast])
    combat.startAction(member, actionFor(combat, member, "ultimate"));
  const prior = damageInHitOrder(reference.result().damageEvents);
  reference.wait();
  fast.advanceUntil(reference.time);
  assert.ok(reference.totalDamage > prior);
  assert.equal(fast.totalDamage, prior);
  const before = state(reference);
  assert.deepEqual(state(fast), before);
  reference.advanceUntil(reference.actionDeadline);
  const hits = reference.timeline[firstCast].damageEvents;
  assert.ok(hits.some((event) => event.calculation.kind === "ex"));
  const expected = damageInHitOrder(hits, prior) - prior;
  assert.equal(queuedDamage(fast, false), expected);
  assert.deepEqual(state(fast), before);
  assert.equal(fast.totalDamage, prior);
  assert.equal(queuedDamage(fast, true), expected);
});

test(`${hanYouyouName}の星極の初撃前後で分岐しても宝物発見！は初撃で一度だけ発動する`, () => {
  const combat = fastCombat(
    scenarioWithParty([rubinaId, hanYouyouId, mittyId]),
  );
  const member = combat.members[1];
  const { actor } = member.character;
  combat.gainFixedCharge(actor, 100);
  combat.buff({ id: "焔火", target: actorKey(actor), duration: 10 });
  cast(combat, member, "ultimate");
  const end = combat.inputReadyAt();
  const before = combat.fork();
  before.advanceUntil(end);
  const expiry = (battle: Combat) =>
    [...battle.activeBuffExpiries()].find(({ id }) => id === "宝物発見！")
      ?.expiresAt;

  while (combat.time < end && !combat.hasBuff("宝物発見！")) combat.wait(end);
  const initial = expiry(combat);
  assert.ok(initial && combat.time < end);
  const after = combat.fork();
  after.advanceUntil(end);
  assert.equal(expiry(before), initial);
  assert.equal(expiry(after), initial);
});

test("未着弾のチャージ攻撃は開花の追加攻撃と刻印消費によるEXダメージまで含めて比較する", () => {
  const resources = { 開花: 4 };
  const reference = soloBattle(symphoriaId, 0, resources);
  const fast = fastCombat(
    { ...preset, members: reference.members },
    { initialState: { resources } },
  );
  for (const combat of [reference, fast]) {
    combat.gainMarks("wind", 1);
    combat.startAction(combat.main, actionFor(combat, combat.main, "charged"));
  }
  reference.advanceUntil(3000);
  assert.equal(reference.countMarks("wind"), 0);
  assert.equal(queuedDamage(fast, false), reference.totalDamage);
});
