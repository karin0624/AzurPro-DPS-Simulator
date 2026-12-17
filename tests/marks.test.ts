import assert from "node:assert/strict";
import test from "node:test";
import { actorKey } from "../src/simulation/characters/identity.ts";
import { Combat } from "../src/simulation/combat.ts";
import { scenarioWithParty } from "../src/simulation/preset.ts";
import {
  type Action,
  type Element,
  elements,
  type Marks,
  type Member,
} from "../src/simulation/types.ts";
import { actionFor } from "./characters/actions.ts";
import { abbyId, starbornId, tushanXiaoyuId } from "./characters/identities.ts";

const scenario = scenarioWithParty(
  [tushanXiaoyuId, abbyId, starbornId],
  [{ characterStage: 6 }],
);
const [main, abby, starborn] = scenario.members;

function battle(member: Member, marks: Marks, lastObtainedMark?: Element) {
  return new Combat(scenario, {
    initialState: {
      opening: "already-active",
      activeMemberId: actorKey(member.character.actor),
      marks,
      lastObtainedMark,
    },
  });
}

function checkPrediction(combat: Combat, member: Member, action: Action) {
  const events = combat.actionMarkEvents(
    member.character.actor,
    action,
    combat.time,
  );
  const at = Math.max(...events.map((event) => event.at));
  const [before] = combat.markStocksAt([{ at }], events);
  combat.startAction(member, action);
  const [pending] = combat.markStocksAt([{ at }]);
  combat.advanceUntil(at);
  for (const element of elements) {
    assert.equal(before[element], combat.countMarks(element), element);
    assert.equal(pending[element], combat.countMarks(element), element);
  }
}

test("特殊チャージ攻撃で風刻印を2枚消費したときだけ1枚が返還される", () => {
  for (const wind of [0, 1, 2, 5]) {
    const combat = battle(main, { wind }, "light");
    checkPrediction(
      combat,
      main,
      actionFor(combat, main, "special-charged", "resonance"),
    );
    assert.equal(combat.countMarks("wind"), Math.max(0, wind - 1));
    assert.equal(combat.lastObtainedMark, wind >= 2 ? "wind" : "light");
  }
});

test("特殊チャージ攻撃の第三形態は水か木の刻印が2枚以上ある場合に消費する", () => {
  for (const wood of [1, 2]) {
    const combat = battle(abby, { water: 1, wood });
    checkPrediction(
      combat,
      abby,
      actionFor(combat, abby, "charged-3", "entry"),
    );
    assert.equal(combat.countMarks("water"), 1);
    assert.equal(combat.countMarks("wood"), wood === 1 ? 1 : 0);
  }
});

test("刻印の付与は5枚までで、1枚も増えなければ最後の属性は変わらない", () => {
  for (const water of [4, 5]) {
    const combat = battle(abby, { water }, "wind");
    checkPrediction(combat, abby, actionFor(combat, abby, "resonance"));
    assert.equal(combat.countMarks("water"), 5);
    assert.equal(combat.lastObtainedMark, water === 4 ? "water" : "wind");
  }
});

test("複製は最後に得た属性を優先し、上限なら空きのある属性から選ぶ", () => {
  const full = Object.fromEntries(elements.map((element) => [element, 5]));
  for (const [marks, last, expected] of [
    [{ wind: 4 }, undefined, undefined],
    [{ wind: 4 }, "wind", "wind"],
    [full, "wind", undefined],
    [{ ...full, fire: 2, water: 4, dark: 0 }, "wind", "dark"],
  ] as const) {
    const combat = battle(starborn, marks, last);
    combat.advanceUntil(3);
    checkPrediction(combat, starborn, actionFor(combat, starborn, "resonance"));
    assert.deepEqual(
      combat.timeline[0].marks,
      expected ? { [expected]: 1 } : {},
    );
  }
});
