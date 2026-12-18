import assert from "node:assert/strict";
import test from "node:test";
import { preset } from "../src/simulation/preset.ts";
import type { Decision } from "../src/simulation/search/decisions.ts";
import { simulate } from "../src/simulation/simulate.ts";
import { second } from "../src/simulation/timing.ts";
import type { Member } from "../src/simulation/types.ts";

test("連携の選択を記録し、比較用DPSと発動条件を判定した行動に対応付ける", () => {
  const scenario = { ...preset, duration: 60 * second };
  const decisions: Decision[] = [];
  const result = simulate(scenario, { decisions });
  assert.deepEqual(result, simulate(scenario));
  assert.ok(decisions.length);
  assert.ok(
    decisions.some((d) =>
      d.candidates.some(
        (c) => c.dps === undefined && c.reason.includes("チャージ"),
      ),
    ),
  );
  for (const decision of decisions) {
    const { selected, candidates, timelineIndices } = decision;
    assert.ok(timelineIndices.length);
    for (const index of timelineIndices) {
      const entry = result.timeline[index];
      assert.ok(
        ["交代", "出場"].includes(entry.action) ||
          selected.includes(entry.action),
      );
    }
    const best = candidates.find(
      (c) => c.combo === selected && c.dps !== undefined,
    );
    assert.ok(best?.dps !== undefined);
    for (const c of candidates) {
      assert.ok(c.reason);
      if (c.dps === undefined) continue;
      assert.ok(c.damage !== undefined && c.durationSeconds);
      assert.ok(Math.abs(c.dps - c.damage / c.durationSeconds) < 1e-6);
      assert.ok(c.dps <= best.dps);
    }
  }
});

test("比較用DPSが同じ場合は、先に試した候補が選ばれたことを確認できる", () => {
  const members = preset.members.map(
    (m, i): Member => ({
      ...m,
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
          hits: [{ at: 1, element: "water", multiplier: 1 }],
        },
        combos: { optimalCombos: [["normal"]] },
      },
    }),
  );
  const decisions: Decision[] = [];
  simulate({ ...preset, members, duration: second }, { decisions });
  const [first] = decisions;
  assert.equal(
    first.selected,
    first.candidates.find((c) => c.dps !== undefined)?.combo,
  );
  assert.match(first.reason, /先に試した/);
});

test("刻印の消費順を変更したときは、最終的に使った連携と変更前後の記録が残る", () => {
  const decisions: Decision[] = [];
  const result = simulate(
    {
      ...preset,
      duration: 60 * second,
      members: preset.members.map((member) =>
        member.isMain ? { ...member, characterStage: 6 } : member,
      ),
    },
    { decisions },
  );
  const changed = decisions.find((d) => d.reason.includes("差し替え"));
  assert.ok(changed?.markReview);
  assert.match(changed.markReview, /当初の選択/);
  assert.match(changed.markReview, /総ダメージ/);
  for (const index of changed.timelineIndices) {
    const entry = result.timeline[index];
    if (entry.category) assert.ok(changed.selected.includes(entry.action));
  }
});
