import assert from "node:assert/strict";
import test from "node:test";
import { averagePartyDps, partyCandidates } from "../scripts/optimize-party.ts";
import { animaMatchesRole } from "../src/simulation/anima.ts";
import { actorKey } from "../src/simulation/characters/identity.ts";
import {
  availableMembers,
  battleDurations,
  partyPresets,
  preset,
  scenarioWithParty,
} from "../src/simulation/preset.ts";
import { characterRoles } from "../src/simulation/roles.ts";
import { simulate } from "../src/simulation/simulate.ts";
import {
  cathbelleId,
  lurukaId,
  minamotoChiyoId,
} from "./characters/identities.ts";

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
      const options = [...partyCandidates(id, duration)];
      assert.deepEqual(options[0], party);
      for (const candidate of options) {
        const [first, second] = candidate.supports;
        assert.notEqual(first.id, second.id);
        const kibos = [candidate.mainKibo, first.kibo, second.kibo];
        assert.equal(new Set(kibos).size, 3);
        scenarioWithParty(
          [id, first.id, second.id],
          kibos.map((kibo) => ({ kibo })),
        );
      }
    }
  }
});

test("推奨編成の比較には体勢を5通りに変えたときの編成全体の平均DPSを使う", () => {
  const party = {
    mainKibo: "kibo-500056",
    supports: [
      { id: cathbelleId, kibo: "black-white-wuan" },
      { id: lurukaId, kibo: "cloneck" },
    ],
  } as const;
  const scenario = scenarioWithParty(
    [minamotoChiyoId, cathbelleId, lurukaId],
    [party.mainKibo, ...party.supports.map((s) => s.kibo)].map((kibo) => ({
      kibo,
    })),
  );
  const scores = [19_000, 19_500, 20_000, 20_500, 21_000].map(
    (max) =>
      simulate({
        ...scenario,
        enemy: { ...preset.enemy, stance: { ...preset.enemy.stance, max } },
      }).damagePerSecond,
  );
  assert.equal(
    averagePartyDps(minamotoChiyoId, scenario.duration, party),
    scores.reduce((a, b) => a + b) / scores.length,
  );
  assert.equal(preset.enemy.stance.max, 20_000);
});
