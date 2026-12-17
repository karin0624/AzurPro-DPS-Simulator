import assert from "node:assert/strict";
import test from "node:test";
import { preset } from "../src/simulation/preset.ts";
import { simulate } from "../src/simulation/simulate.ts";
import type { Member } from "../src/simulation/types.ts";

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
