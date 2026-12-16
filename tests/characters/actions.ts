import assert from "node:assert/strict";
import { primitiveChoices } from "../../src/simulation/characters/combos.mjs";
import type { Combat } from "../../src/simulation/combat.ts";
import type { Action, Member } from "../../src/simulation/types.ts";

export function actionFor(
  combat: Combat,
  member: Member,
  id: string,
  previous = "",
): Action {
  const choices = primitiveChoices(combat, member, previous);
  const input = choices.find((input) => input.id === id);
  assert.ok(input, `${member.character.actor.id}: ${id} after ${previous}`);
  return input.action;
}

export function performActions(
  combat: Combat,
  member: Member,
  ...ids: string[]
) {
  for (const [index, id] of ids.entries())
    combat.perform(
      member,
      member.character.actor,
      actionFor(combat, member, id, ids[index - 1]),
    );
}
