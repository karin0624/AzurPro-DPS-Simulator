import assert from "node:assert/strict";
import test from "node:test";
import { Combat } from "../src/simulation/combat.ts";
import { preset } from "../src/simulation/preset.ts";

test("同時刻の効果は定期効果も含めて登録順に発動する", () => {
  const combat = new Combat(preset);
  const effects: [number, string][] = [];
  const record = (name: string) => (state: Combat) => {
    effects.push([state.time, name]);
  };

  combat.scheduleEvery(0.25, record("定期効果"));
  combat.schedule([0.5, 0.125, 0.5], record("複数時刻の効果"));
  combat.schedule(0.5, (state) => {
    effects.push([state.time, "追加する効果"]);
    state.schedule(0, record("実行中に追加した効果"));
  });
  combat.schedule(0.5, record("先に登録済みの効果"));

  combat.advanceUntil(500);

  assert.deepEqual(effects, [
    [125, "複数時刻の効果"],
    [250, "定期効果"],
    [500, "定期効果"],
    [500, "複数時刻の効果"],
    [500, "複数時刻の効果"],
    [500, "追加する効果"],
    [500, "先に登録済みの効果"],
    [500, "実行中に追加した効果"],
  ]);
});

test("分岐ごとに戦闘終了時刻までの効果を発動する", () => {
  const combat = new Combat({ ...preset, duration: 1_000 });
  const resource = "scheduled-effect";
  const gain = (amount: number) => (state: Combat) => {
    state.setResource(resource, state.resource(resource) + amount);
  };

  combat.schedule(1, gain(1));
  combat.schedule(1.001, gain(100));
  const branch = combat.fork();
  combat.schedule(0.999, gain(2));
  branch.schedule(0.999, gain(3));

  branch.advanceUntil(999);
  assert.equal(branch.resource(resource), 3);
  assert.equal(combat.resource(resource), 0);

  combat.advanceUntil(2_000);
  branch.advanceUntil(2_000);
  assert.equal(combat.time, 1_000);
  assert.equal(branch.time, 1_000);
  assert.equal(combat.resource(resource), 3);
  assert.equal(branch.resource(resource), 4);
});

test("不正な時刻を拒否した後も予約済みの効果は発動する", () => {
  const combat = new Combat(preset);
  const times: number[] = [];
  const record = (state: Combat) => times.push(state.time);
  combat.schedule(0.5, record);
  for (const offset of [Number.NaN, Infinity, Number.MAX_SAFE_INTEGER]) {
    assert.throws(() => combat.schedule(offset, record), RangeError);
  }
  assert.throws(() => combat.advanceUntil(Number.NaN), RangeError);
  assert.equal(combat.time, 0);
  combat.advanceUntil(500);
  assert.deepEqual(times, [500]);
});
