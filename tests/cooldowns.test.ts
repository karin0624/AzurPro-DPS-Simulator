import assert from "node:assert/strict";
import test from "node:test";
import { Combat, lightOverlimitCooldown } from "../src/simulation/combat.ts";
import { scenarioWithParty } from "../src/simulation/preset.ts";
import type { Action } from "../src/simulation/types.ts";
import { actionFor } from "./characters/actions.ts";
import { anaisId, lurukaId, shalleId } from "./characters/identities.ts";

const scenario = scenarioWithParty([shalleId, lurukaId, anaisId]);
const member = scenario.members[1];
const { actor } = member.character;

test("秘流の源を残り1回で開始し、短縮後も1回ずつ回復する", () => {
  const combat = new Combat(scenario, {
    initialState: {
      cooldowns: [
        {
          actorId: lurukaId,
          actionId: "resonance",
          remaining: 5000.6,
          charges: 1,
        },
      ],
    },
  });
  const action = actionFor(combat, member, "resonance");
  assert.ok(combat.ready(actor, action));
  combat.startAction(member, action);
  combat.reduceResonanceCooldowns(1.0005);
  assert.equal(combat.ready(actor, action, 4000), false);
  assert.ok(combat.ready(actor, action, 4000.5));

  combat.advanceUntil(5000);
  combat.startAction(member, action);
  assert.equal(combat.ready(actor, action, 25000), false);
  assert.ok(combat.ready(actor, action, 25000.5));
});

test("使用回数を即時回復しても上限を超えず、次の使用から回復が始まる", () => {
  const combat = new Combat(scenario);
  const action = actionFor(combat, member, "resonance");
  combat.startAction(member, action);
  combat.advanceUntil(1000);
  combat.reduceActionCooldown(actor, action, Infinity);
  combat.startAction(member, action);
  assert.ok(combat.ready(actor, action));
  combat.advanceUntil(2000);
  combat.startAction(member, action);
  assert.equal(combat.ready(actor, action, 21999), false);
  assert.ok(combat.ready(actor, action, 22000));
});

test("共通のクールタイムを短縮しても別の効果の再発動時刻は変わらない", () => {
  const combat = new Combat(scenario);
  const sharedCooldown = { id: "group", duration: 1.0006 };
  const action: Action = { id: "first", name: "通常攻撃", sharedCooldown };
  const other = { ...action, id: "second" };
  const effect = sharedCooldown;
  combat.startAction(member, action);
  assert.ok(combat.tryEffectCooldown(effect));
  combat.reduceActionCooldown(actor, action, 0.25);
  assert.equal(combat.ready(actor, other, 750), false);
  assert.ok(combat.ready(actor, other, 751));
  assert.equal(combat.effectReady(effect, 1000), false);
  assert.ok(combat.effectReady(effect, 1001));
});

test("開始前に得た光刻印は獲得時刻から再発動までの時間を数える", () => {
  const combat = new Combat(scenario);
  combat.schedule(-0.05, (current) => current.gainMarks("light", 1));
  combat.advanceUntil(0);
  assert.equal(combat.effectReady(lightOverlimitCooldown, 4949), false);
  assert.ok(combat.effectReady(lightOverlimitCooldown, 4950));
});
