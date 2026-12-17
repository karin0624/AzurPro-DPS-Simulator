import assert from "node:assert/strict";
import test from "node:test";
import { actorKey } from "../src/simulation/characters/identity.ts";
import { Combat } from "../src/simulation/combat.ts";
import { preset } from "../src/simulation/preset.ts";

test("小数のチャージは上限で止まり、必要量に届くまでは消費されない", () => {
  const member = preset.members[0];
  const { actor } = member.character;
  const combat = new Combat(preset, {
    initialState: { charges: { [actorKey(actor)]: 99.75 } },
  });
  const action = { id: "spend", name: "消費", chargeCost: 100 };
  combat.perform(member, actor, action);
  assert.equal(combat.timeline.length, 0);
  combat.gainFixedCharge(actor, 0.125);
  assert.equal(combat.ready(actor, action), false);
  combat.gainFixedCharge(actor, 0.25);
  assert.equal(combat.ready(actor, { ...action, chargeCost: 100.125 }), false);
  assert.equal(combat.ready(actor, action), true);
  combat.perform(member, actor, action);
  assert.equal(combat.timeline.length, 1);
  assert.equal(combat.ready(actor, { ...action, chargeCost: 0.125 }), false);
});
