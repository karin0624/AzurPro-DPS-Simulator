import assert from "node:assert/strict";
import test from "node:test";
import { scenarioWithParty } from "../src/simulation/preset.ts";
import { simulate } from "../src/simulation/simulate.ts";
import type { Action } from "../src/simulation/types.ts";

test("星極演出中にもクールダウンが進み、着弾とDPSは戦闘時計で集計する", () => {
  const party = scenarioWithParty(["rubina", "luruka", "lan-xiangzi"]);
  const [main] = party.members;
  const { actor, ultimate } = main.character;
  assert.ok(ultimate);
  const resonance: Action = {
    id: "resonance",
    name: "星響スキル",
    category: "星響スキル",
    cooldown: 5,
    hits: [{ at: 0, element: "fire", multiplier: 1 }],
    hitsAfterEnd: [{ at: 5, element: "fire", multiplier: 1 }],
  };
  const duration = 4_300;
  const result = simulate({
    ...party,
    duration,
    enemy: { ...party.enemy, stance: undefined },
    members: [
      {
        ...main,
        kibo: {
          ...main.kibo,
          special: { ...main.kibo.special, chargeCost: 101 },
        },
        character: {
          ...main.character,
          onEntry: undefined,
          onBattleStart: (combat) => combat.gainFixedCharge(actor, 100),
          rotation: (combat) =>
            combat.ready(actor, resonance)
              ? [resonance]
              : combat.ready(actor, ultimate)
                ? [ultimate]
                : [],
        },
      },
    ],
  });

  const sinceStart = (category: Action["category"]) =>
    result.damageEvents
      .filter((event) => event.actor === actor && event.category === category)
      .map((event) => event.at);
  const ultimateHits = sinceStart("星極スキル");
  assert.equal(ultimateHits.length, 25);
  assert.equal(ultimateHits.at(-1), 3_917);
  assert.deepEqual(sinceStart("星響スキル"), [0, 3_500, 3_917]);
  assert.equal(result.damagePerSecond, result.totalDamage / 4.3);
  assert.ok(result.timeline.every((entry) => entry.at <= duration));
  assert.ok(result.damageEvents.every((event) => event.at <= duration));
});
