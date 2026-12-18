import assert from "node:assert/strict";
import test from "node:test";
import {
  bestParty,
  medianPartyDps,
  partyDps,
} from "../scripts/optimize-party.ts";
import { animaMatchesRole } from "../src/simulation/anima.ts";
import { actorKey } from "../src/simulation/characters/identity.ts";
import type { PartyPreset } from "../src/simulation/characters/presets.ts";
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
  abbyId,
  cathbelleId,
  lurukaId,
  mapleId,
  metsaId,
  minamotoChiyoId,
  rubinaId,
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
      const [first, last] = party.supports;
      assert.notEqual(first.id, last.id);
      const kibos = [party.mainKibo, first.kibo, last.kibo];
      assert.equal(new Set(kibos).size, 3);
      scenarioWithParty(
        [id, first.id, last.id],
        kibos.map((kibo) => ({ kibo })),
      );
    }
  }
});

test("推奨編成の比較には体勢を5通りに変えたときの編成全体のDPSの中央値を使う", () => {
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
    medianPartyDps(partyDps(minamotoChiyoId, scenario.duration, party)),
    scores.toSorted((a, b) => a - b)[2],
  );
  assert.equal(preset.enemy.stance.max, 20_000);
});

test("両サポートとキボ3体を同時に替えた編成を選び、再探索でも維持する", () => {
  const current: PartyPreset = {
    mainKibo: "dragblaze",
    supports: [
      { id: mapleId, kibo: "mofline" },
      { id: lurukaId, kibo: "froglemi" },
    ],
  };
  const task = { main: rubinaId, duration: preset.duration, current };
  const seen = new Set<string>();
  const supportsSeen = new Set<string>();
  const evaluate =
    (_main: string, _duration: number, party: PartyPreset) => (max: number) => {
      const { mainKibo, supports } = party;
      const equipped = new Map(supports.map((s) => [s.id, s.kibo]));
      assert.equal(equipped.size, 2);
      assert.equal(new Set([mainKibo, ...equipped.values()]).size, 3);
      for (const id of equipped.keys()) supportsSeen.add(id);
      const key = JSON.stringify([max, mainKibo, [...equipped].sort()]);
      assert.ok(!seen.has(key));
      seen.add(key);
      if (
        mainKibo === "radiva" &&
        equipped.get(abbyId) === "lulunefi" &&
        equipped.get(metsaId) === "dying-light-starmie"
      )
        return 100;
      return Number(equipped.has(abbyId)) + Number(equipped.has(metsaId));
    };
  assert.deepEqual(bestParty(task, () => () => 1).party, current);
  const result = bestParty(task, evaluate);
  assert.equal(result.dps, 100);
  assert.equal(
    supportsSeen.size,
    availableMembers.filter((m) => !m.isMain).length,
  );
  assert.ok(result.simulations < result.candidates * 5);
  seen.clear();
  assert.deepEqual(
    bestParty({ ...task, current: result.party }, evaluate).party,
    result.party,
  );
});

test("全主力の1分・4分を早期終了なしで探索しても従来の計算回数を超えない", () => {
  let calls = 0;
  for (const duration of battleDurations) {
    for (const [main, current] of Object.entries(
      partyPresets[duration] ?? {},
    )) {
      assert.ok(current);
      const result = bestParty(
        { main, duration, current },
        () => () => ++calls,
      );
      assert.equal(result.simulations, result.candidates * 5);
    }
  }
  // fc04ea9 evaluated 1,055 parties under five stance values each.
  assert.ok(calls <= 5275, String(calls));
});

test("中央値が通過ラインを超え得る候補は最後まで計算する", () => {
  const scores = [1, 2, 8, 9, 10];
  let index = 0;
  assert.equal(
    medianPartyDps(() => scores[index++], 7),
    8,
  );
  let calls = 0;
  medianPartyDps(() => {
    calls++;
    return 7;
  }, 7);
  assert.equal(calls, 3);
});
