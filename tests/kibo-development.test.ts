import assert from "node:assert/strict";
import test from "node:test";
import {
  readSimulationQuery,
  scenarioFromSelection,
} from "../src/components/simulation-query.ts";
import { Combat, second } from "../src/simulation/combat.ts";
import { scenarioWithParty } from "../src/simulation/preset.ts";
import { mapleId, metsaId, tushanXiaoyuId } from "./characters/identities.ts";

test("選択したキボに最大の育成と編成キャラクターからの絆継承を適用する", () => {
  const { members } = scenarioWithParty(
    [tushanXiaoyuId, metsaId, mapleId],
    [{}, { kibo: "amaltheia" }, { kibo: "black-white-wuan" }],
  );
  const [morphore, amaltheia, blackWhiteWuan] = members.map(
    ({ kibo }) => kibo.actor,
  );

  assert.deepEqual(
    [morphore, amaltheia, blackWhiteWuan].map(({ level }) => level),
    [100, 100, 100],
  );
  assert.equal(Math.round(morphore.baseAttack * 100), 86_185);
  assert.equal(morphore.flatAttack, 1_017);
  assert.equal(morphore.breakValue, 437.25);

  assert.equal(Math.round(amaltheia.baseAttack * 100), 57_118);
  assert.equal(amaltheia.flatAttack, 924);
  assert.equal(Math.round(amaltheia.defense ?? 0), 1_296);
  assert.equal(Math.round(amaltheia.maxHp ?? 0), 39_724);
  assert.equal(amaltheia.breakValue, 305.25);
  assert.equal(amaltheia.bonuses?.exStrength, 554.4);
  assert.equal(amaltheia.bonuses?.exCriticalRate, 0.36);

  assert.equal(members[2].character.actor.defense, 439 * 1.68 + 318);
  assert.equal(Math.round(blackWhiteWuan.defense ?? 0), 1_120);
  assert.equal(blackWhiteWuan.bonuses?.criticalRate, 0.6863);
  assert.equal(blackWhiteWuan.bonuses?.exCriticalRate, undefined);
});

test("共有URLの輝く因子を計算に反映し、先天因子の効果を保つ", () => {
  const query = new URLSearchParams({ "main.kibo": "morphore" });
  const equippedActor = () => {
    const { selection } = readSimulationQuery(query);
    return scenarioFromSelection(selection).members[0].kibo.actor;
  };

  const original = equippedActor();
  assert.equal(original.bonuses?.defensePenetration, 0.38);

  query.set("main.kiboShiny", "533818");
  const changed = equippedActor();
  assert.equal(changed.bonuses?.defensePenetration, 0.17);
  assert.equal(changed.bonuses?.attackRate, 0.1);
  assert.equal(
    changed.bonuses?.exStrength,
    (original.bonuses?.exStrength ?? 0) + 170,
  );

  query.set("main.kiboShiny", "533817");
  const fallback = equippedActor();
  assert.deepEqual(fallback.bonuses, original.bonuses);
});

test("頭脳明晰を別の因子に変更すると、キボが命中しても被ダメージ上昇が付かない", () => {
  for (const [shiny, expected] of [
    ["533817", true],
    ["533823", false],
  ] as const) {
    const scenario = scenarioWithParty(
      [tushanXiaoyuId, metsaId, mapleId],
      [{ kibo: "radiva", kiboShiny: shiny }],
    );
    const main = scenario.members[0];
    const combat = new Combat(scenario);
    combat.switchTo(main);
    combat.startKiboSpecial(main);
    combat.advanceUntil(second);

    assert.ok(combat.result().damageEvents.some(({ damage }) => damage > 0));
    assert.equal(combat.hasBuff("頭脳明晰"), expected);
  }
});

test("水と氷の代表キボが特殊スキルで刻印を付与し、ダメージを与える", () => {
  for (const [kibo, element] of [
    ["kibo-500295", "water"],
    ["kibo-500116", "ice"],
  ] as const) {
    const scenario = scenarioWithParty(
      [tushanXiaoyuId, metsaId, mapleId],
      [{ kibo }],
    );
    const main = scenario.members[0];
    const combat = new Combat(scenario);
    combat.switchTo(main);
    combat.startKiboSpecial(main);
    combat.advanceUntil(4 * second);

    assert.equal(combat.countMarks(element), 1);
    assert.ok(
      combat
        .result()
        .damageEvents.some(
          ({ actor, damage }) => actor === main.kibo.actor && damage > 0,
        ),
    );
  }
});
