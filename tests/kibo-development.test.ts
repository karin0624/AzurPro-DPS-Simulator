import assert from "node:assert/strict";
import test from "node:test";
import { scenarioWithParty } from "../src/simulation/preset.ts";

test("選択したキボに最大の育成と編成キャラクターからの絆継承を適用する", () => {
  const { members } = scenarioWithParty(
    ["tushan-xiaoyu", "metsa", "maple"],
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
  assert.equal(Math.round(amaltheia.defense ?? 0), 1_221);
  assert.equal(Math.round(amaltheia.maxHp ?? 0), 39_724);
  assert.equal(amaltheia.breakValue, 305.25);
  assert.equal(amaltheia.bonuses?.exStrength, 554.4);
  assert.equal(amaltheia.bonuses?.exCriticalRate, 0.36);

  assert.equal(blackWhiteWuan.bonuses?.criticalRate, 0.6863);
  assert.equal(blackWhiteWuan.bonuses?.exCriticalRate, undefined);
});
