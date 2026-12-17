import assert from "node:assert/strict";
import test from "node:test";
import { animaMatchesRole } from "../src/simulation/anima.ts";
import { actorKey } from "../src/simulation/characters/identity.ts";
import {
  availableMembers,
  battleDurations,
  partyPresets,
  scenarioWithParty,
} from "../src/simulation/preset.ts";
import { characterRoles } from "../src/simulation/roles.ts";

test("爆発と猛攻を主力とし、戦闘時間ごとにサポート2人と異なるキボ3体を編成できる", () => {
  for (const { character, isMain, anima } of availableMembers) {
    const id = actorKey(character.actor);
    const role = characterRoles[id];
    assert.ok(role);
    assert.equal(isMain, role === "burst" || role === "onslaught");
    assert.ok(animaMatchesRole(anima, character.actor));
    if (!isMain) continue;
    for (const duration of battleDurations) {
      const party = partyPresets[duration]?.[id];
      assert.ok(party);
      const [first, second] = party.supports;
      assert.notEqual(first.id, second.id);
      const kibos = [party.mainKibo, first.kibo, second.kibo];
      assert.equal(new Set(kibos).size, 3);
      scenarioWithParty(
        [id, first.id, second.id],
        kibos.map((kibo) => ({ kibo })),
      );
    }
  }
});
