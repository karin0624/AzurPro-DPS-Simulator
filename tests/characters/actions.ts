import assert from "node:assert/strict";
import { primitiveChoices } from "../../src/simulation/characters/combos.mjs";
import { Combat } from "../../src/simulation/combat.ts";
import { scenarioWithParty } from "../../src/simulation/preset.ts";
import type { Action, Member } from "../../src/simulation/types.ts";
import { mapleId, mittyId } from "./identities.ts";

export function soloBattle(
  id: string,
  characterStage = 0,
  resources?: Record<string, number>,
) {
  const scenario = scenarioWithParty(
    [id, mapleId, mittyId],
    [{ characterStage }],
  );
  const main = {
    ...scenario.members[0],
    disabledKibo: true,
    disabledAnima: true,
    disabledEquipment: true,
    equipmentAffixes: undefined,
  } as const;
  return new Combat(
    { ...scenario, members: [main] },
    { initialState: { resources } },
  );
}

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
