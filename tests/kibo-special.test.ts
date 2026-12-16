import assert from "node:assert/strict";
import test from "node:test";
import { Combat } from "../src/simulation/combat.ts";
import { scenarioWithParty } from "../src/simulation/preset.ts";
import { advance } from "../src/simulation/search/inputs.mjs";
import type { TimelineEntry } from "../src/simulation/types.ts";
import { faridahId, rubinaId, starbornId } from "./characters/identities.ts";

test("キボの特殊スキルが刻印の複製先を変えるときは、星極に必要な枚数がそろうまで待つ", () => {
  const party = scenarioWithParty(
    [rubinaId, faridahId, starbornId],
    [{ kibo: "dragblaze" }, { kibo: "dream-nine-tail" }, { kibo: "radiva" }],
  );
  const [, member, supplier] = party.members;
  const ultimate = member.character.ultimate;
  assert.ok(ultimate);
  for (const [lightning, fire, repeats, remaining, started, expected] of [
    [1, 0, [], ["ultimate"], false, undefined],
    [1, 0, [267], [], false, undefined],
    [1, 0, [267, 2333], ["ultimate"], false, 267],
    [0, 0, [267, 2333], ["ultimate"], false, 2333],
    [2, 0, [267], ["ultimate"], false, undefined],
    [1, 5, [267], ["ultimate"], false, undefined],
    [1, 0, [267], ["resonance", "ultimate"], false, undefined],
    [1, 0, [267], [], true, 267],
  ] as const) {
    const combat = new Combat(party);
    combat.switchTo(member, { waitForEffects: false });
    combat.gainMarks("fire", fire);
    combat.gainMarks("lightning", Math.max(1, lightning));
    if (!lightning)
      combat.startAction(supplier, {
        id: "consume",
        name: "刻印消費",
        hits: [
          { at: 0, element: "wind", multiplier: 0, consumes: { lightning: 1 } },
        ],
      });
    combat.startAction(supplier, {
      id: "repeats",
      name: "刻印の複製",
      hits: repeats.map((at) => ({
        at: at / 1000,
        element: "wind",
        multiplier: 0,
        grantsMarks: "repeatLast",
      })),
    });
    combat.gainFixedCharge(member.character.actor, 100);
    if (started) combat.startAction(member, ultimate);
    let node = advance({ c: combat }, combat.time, [...remaining]);
    if (expected !== undefined) {
      assert.equal(
        node.c.timeline.some(
          (entry: TimelineEntry) =>
            entry.actor === member.kibo.actor &&
            entry.action === member.kibo.special.name,
        ),
        false,
      );
      if (!started) node.c.startAction(member, ultimate);
      node = advance(node, expected);
    }
    const state: Combat = node.c;
    const cast = state.timeline.find(
      (entry) =>
        entry.actor === member.kibo.actor &&
        entry.action === member.kibo.special.name,
    );
    assert.equal(cast?.at, expected ?? 0);
    if (expected !== undefined) {
      state.advanceUntil(4800);
      assert.equal(
        state.result().timeline.find((entry) => entry.action === ultimate.name)
          ?.marks.lightning,
        -2,
      );
    }
  }
});
