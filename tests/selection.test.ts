import assert from "node:assert/strict";
import test from "node:test";
import { preset, scenarioWithParty } from "../src/simulation/preset.ts";
import { improvesDamage } from "../src/simulation/search/mark-order.mjs";
import { simulate } from "../src/simulation/simulate.ts";
import type { Member } from "../src/simulation/types.ts";
import {
  mapleId,
  metsaId,
  tushanXiaoyuId,
  tushanXiaoyuShortName,
} from "./characters/identities.ts";

function chosen(
  duration: number,
  multipliers: number[],
  times = [1, 1, 1],
  cooldown?: number,
) {
  const members = preset.members.map(
    (member, i): Member => ({
      ...member,
      disabledKibo: true,
      disabledAnima: true,
      disabledEquipment: true,
      equipmentAffixes: undefined,
      character: {
        actor: { id: String(i), name: String(i), level: 100, baseAttack: 100 },
        elements: ["water"],
        normalAttack: {
          id: "normal",
          name: "通常攻撃",
          category: "通常攻撃",
          cooldown,
          hits: [
            { at: times[i], element: "water", multiplier: multipliers[i] },
          ],
        },
        combos: { optimalCombos: [["normal"]] },
      },
    }),
  );
  return simulate({ ...preset, members, duration })
    .timeline.filter((entry) => entry.category === "通常攻撃")
    .map((entry) => Number(entry.memberId));
}

test("3人から隣り合う担当が異なる全候補を比較し、同点なら先に試した連携を選ぶ", () => {
  const candidates = [
    [0, 1, 0],
    [0, 1, 2],
    [0, 2, 0],
    [0, 2, 1],
    [1, 0, 1],
    [1, 0, 2],
    [1, 2, 0],
    [1, 2, 1],
    [2, 0, 1],
    [2, 0, 2],
    [2, 1, 0],
    [2, 1, 2],
  ];
  for (const damage of [
    [1, 1, 1],
    [1, 1, 4],
    [1, 4, 2],
    [4, 1, 2],
  ]) {
    for (const depth of [1, 2, 3]) {
      const score = (row: number[]) =>
        row.slice(0, depth).reduce((sum, i) => sum + damage[i], 0);
      const best = candidates.toSorted((a, b) => score(b) - score(a))[0];
      assert.deepEqual(chosen(depth * 1000, damage), best.slice(0, depth));
    }
  }
});

test("短い連携のDPSが高くても、成立する連携数を優先する", () => {
  assert.deepEqual(chosen(3000, [100, 1, 1], [3, 1, 1]), [1, 2, 1]);
});

test("連携数が等しければ合計ダメージが低くてもDPSの高い候補を選ぶ", () => {
  assert.deepEqual(chosen(9000, [2, 1, 1], [3, 1, 1]).slice(0, 3), [1, 2, 1]);
});

test("同じ人が再使用できなければ3人全員が参加する連携を選ぶ", () => {
  assert.deepEqual(chosen(2000, [1, 2, 2], [1, 1, 1], 4), [1, 2]);
  assert.deepEqual(chosen(3000, [1, 2, 2], [1, 1, 1], 4), [0, 1, 2]);
});

test(`完凸の${tushanXiaoyuShortName}が風を2つ消費できる強化特殊チャージを星極の前後で使う`, () => {
  const scenario = scenarioWithParty(
    [tushanXiaoyuId, metsaId, mapleId],
    [{ characterStage: 6 }],
  );
  const { actor } = scenario.members[0].character;
  const attacks = simulate(scenario).timeline.filter(
    (entry) => entry.actor === actor && entry.category,
  );
  const stars = attacks.flatMap((entry, index) =>
    entry.category === "星極スキル" ? [index] : [],
  );
  assert.equal(stars.length, 2);
  assert.notEqual(attacks[stars[0] - 1]?.action, "強化特殊チャージ攻撃");
  for (const i of [stars[0] + 1, stars[1] - 1, stars[1] + 1]) {
    const charge = attacks[i];
    assert.equal(charge.action, "強化特殊チャージ攻撃");
    assert.ok(
      charge.damageEvents.some(
        ({ calculation: hit }) =>
          hit.kind === "ex" && hit.element === "wind" && hit.multiplier === 0.8,
      ),
    );
    assert.equal(charge.marks.wind, -1);
  }
});

test("消費順を変えて主力本人と編成がともに伸び、主力とキボの合計も下がらない場合だけ採用する", () => {
  const [main] = preset.members;
  const { actor } = main.character;
  function result(personal: number, kibo: number, support: number) {
    return {
      totalDamage: personal + kibo + support,
      damageEvents: [
        { actor, damage: personal },
        { actor: main.kibo.actor, damage: kibo },
        { actor: preset.members[1].character.actor, damage: support },
      ],
    };
  }
  const original = result(10, 5, 10);
  const accepts = (revised: ReturnType<typeof result>) =>
    improvesDamage(main, original, revised);
  assert.ok(accepts(result(11, 4, 11)));
  assert.ok(!accepts(result(10, 6, 11)));
  assert.ok(!accepts(result(11, 5, 9)));
  assert.ok(!accepts(result(11, 3, 12)));
});
