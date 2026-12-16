import assert from "node:assert/strict";
import test from "node:test";
import { second } from "../src/simulation/combat.ts";
import { preset, scenarioWithParty } from "../src/simulation/preset.ts";
import { simulate } from "../src/simulation/simulate.ts";
import type { Member } from "../src/simulation/types.ts";
import type { InitialState } from "../src/simulation/validation.ts";
import {
  abbyId,
  abbyName,
  cathbelleId,
  cathbelleName,
  shalleId,
} from "./characters/identities.ts";

test("星閃が発動したときだけ専用の連携を比較し、通常の連携も選べる", () => {
  const fight = (multiplier: number, initialState?: InitialState) => {
    const member: Member = {
      ...preset.members[0],
      disabledKibo: true,
      character: {
        actor: { id: "test", name: "テスト", level: 100, baseAttack: 100 },
        elements: ["water"],
        onEntry: {
          id: "entry",
          name: "星閃",
          category: "星閃スキル",
          cooldown: 24,
        },
        normalAttack: { id: "normal", name: "通常攻撃", category: "通常攻撃" },
        resonance: {
          id: "resonance",
          name: "星響",
          category: "星響スキル",
          hits: [{ at: 1, element: "water", multiplier }],
        },
        chargedAttack: {
          id: "charged",
          name: "派生",
          category: "チャージ攻撃",
          hits: [{ at: 1, element: "water", multiplier: 2 }],
        },
        combos: {
          optimalCombos: [
            { after: ["entry"], ids: ["charged"] },
            ["resonance"],
          ],
        },
      },
    };
    return simulate(
      { ...preset, members: [member], duration: 2 * second },
      { initialState },
    )
      .timeline.filter((event) => event.category)
      .map((event) => event.action);
  };
  assert.deepEqual(fight(1), ["星閃", "派生", "星響"]);
  assert.deepEqual(fight(3), ["星閃", "星響", "星響"]);
  assert.deepEqual(fight(1, { opening: "already-active" }), ["星響", "星響"]);
  assert.deepEqual(
    fight(1, {
      cooldowns: [{ actorId: "test", actionId: "entry", remaining: 1 }],
    }),
    ["星響", "星響"],
  );
});

test(`${abbyName}は星閃の再使用待ちでも通常攻撃から第三形態に派生できる`, () => {
  const scenario = scenarioWithParty([shalleId, abbyId, cathbelleId]);
  const member = scenario.members[1];
  const result = simulate(
    {
      ...scenario,
      members: [{ ...member, isMain: true, disabledKibo: true }],
      duration: 4 * second,
    },
    {
      initialState: {
        cooldowns: ["entry", "resonance"].map((actionId) => ({
          actorId: abbyId,
          actionId,
          remaining: 24 * second,
        })),
      },
    },
  );
  const actions = result.timeline.filter((e) => e.category);
  assert.deepEqual(
    actions.slice(0, 3).map((e) => e.category),
    Array(3).fill("通常攻撃"),
  );
  assert.ok(actions.some((e) => e.action === "特殊チャージ攻撃 第三形態"));
});

test(`${cathbelleName}は星閃の後と星響の後で、調律に応じた形態に派生する`, () => {
  for (const characterStage of [0, 1]) {
    const scenario = scenarioWithParty(
      [shalleId, abbyId, cathbelleId],
      [{}, {}, { characterStage }],
    );
    const member = scenario.members[2];
    const opening = (initialState: InitialState) =>
      simulate(
        {
          ...scenario,
          members: [{ ...member, isMain: true, disabledKibo: true }],
          duration: 4 * second,
        },
        { initialState },
      )
        .timeline.filter((e) => e.category)
        .slice(0, 2)
        .map((e) => e.action);
    assert.deepEqual(
      opening({
        cooldowns: [
          {
            actorId: cathbelleId,
            actionId: "resonance",
            remaining: 24 * second,
          },
        ],
      }),
      ["メイドの心得", "特殊チャージ攻撃 第二形態"],
    );
    assert.deepEqual(opening({ opening: "already-active" }), [
      "メイドの挨拶",
      characterStage
        ? "特殊チャージ攻撃 第三形態"
        : "特殊チャージ攻撃 第二形態",
    ]);
  }
});
