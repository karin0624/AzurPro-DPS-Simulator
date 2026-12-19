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
import { Combat } from "../src/simulation/combat.ts";
import { type KiboId, kiboOptions } from "../src/simulation/kibo.ts";
import {
  availableMembers,
  battleDurations,
  partyPresets,
  preset,
  scenarioWithParty,
} from "../src/simulation/preset.ts";
import { characterRoles } from "../src/simulation/roles.ts";
import { simulate } from "../src/simulation/simulate.ts";
import { elements, partyTarget } from "../src/simulation/types.ts";
import {
  abbyId,
  cathbelleId,
  lurukaId,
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

test("両サポートとキボ3体を同時に替えた編成を選ぶ", () => {
  const task = { main: rubinaId, duration: preset.duration };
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
  const result = bestParty(task, evaluate);
  assert.equal(result.dps, 100);
  assert.equal(
    supportsSeen.size,
    availableMembers.filter((m) => !m.isMain).length,
  );
  assert.ok(result.simulations < result.candidates * 5);
});

test("DPSの中央値が同点なら最初に比較した編成を選ぶ", () => {
  let first: PartyPreset | undefined;
  const result = bestParty(
    { main: rubinaId, duration: preset.duration },
    (_, __, party) => {
      first ??= party;
      return () => 1;
    },
  );
  assert.deepEqual(result.party, first);
});

test("全主力の1分・4分を早期終了なしで探索しても従来の計算回数を超えない", () => {
  let calls = 0;
  for (const duration of battleDurations) {
    for (const { character, isMain } of availableMembers) {
      if (!isMain) continue;
      const main = actorKey(character.actor);
      const result = bestParty({ main, duration }, () => () => ++calls);
      assert.equal(result.simulations, result.candidates * 5);
    }
  }
  // ec92f8f evaluated 840 parties under five stance values each with this scorer.
  assert.ok(calls <= 4200, String(calls));
});

test("推奨候補のキボは因子なしでも体勢削り以外で味方を強化するか刻印を付与する", () => {
  const candidates = new Set<KiboId>();
  for (const { character, isMain } of availableMembers) {
    if (!isMain) continue;
    bestParty(
      { main: actorKey(character.actor), duration: preset.duration },
      (_, __, party) => {
        candidates.add(party.mainKibo);
        for (const support of party.supports) candidates.add(support.kibo);
        return () => 1;
      },
    );
  }

  const [base] = preset.members;
  for (const id of candidates) {
    const member = {
      ...base,
      character: { ...base.character, elements },
      kibo: kiboOptions[id].kibo,
      disabledAnima: true,
      disabledEquipment: true,
    } as const;
    const combat = new Combat(
      { ...preset, members: [member] },
      { trace: true },
    );
    combat.switchTo(member, { waitForEffects: false });
    const before = combat.result().trace?.effects.length;
    combat.startKiboSpecial(member);
    combat.advanceUntil(5000);
    const effects = combat.result().trace?.effects;
    assert.ok(effects);
    const helpsParty = effects
      .slice(before)
      .some(
        ({ targetId, bonuses }) =>
          (targetId === partyTarget ||
            targetId === actorKey(member.character.actor)) &&
          Object.keys(bonuses ?? {}).some(
            (key) => key !== "breakTaken" && key !== "breakEfficiency",
          ),
      );
    assert.ok(
      helpsParty || elements.some((element) => combat.countMarks(element)),
      id,
    );
  }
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
