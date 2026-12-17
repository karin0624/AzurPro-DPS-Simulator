import assert from "node:assert/strict";
import test from "node:test";
import { preset } from "../src/simulation/preset.ts";
import { simulate } from "../src/simulation/simulate.ts";

test("各行動の命中をまとめて発動順に加算し、指定した秒数でDPSを求める", () => {
  const result = simulate({ ...preset, duration: 4_250 });
  let total = 0;
  let hits = 0;
  for (const entry of result.timeline) {
    const damage = entry.damageEvents.reduce((sum, hit) => sum + hit.damage, 0);
    assert.equal(entry.damage, damage);
    total += damage;
    hits += entry.damageEvents.length;
  }
  assert.ok(total > 0);
  assert.equal(hits, result.damageEvents.length);
  assert.equal(result.totalDamage, total);
  assert.equal(result.damagePerSecond, total / 4.25);
});
