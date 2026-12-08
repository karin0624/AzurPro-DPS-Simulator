import assert from "node:assert/strict";
import test from "node:test";
import { second } from "../src/simulation/combat.ts";
import { preset } from "../src/simulation/preset.ts";
import { simulate } from "../src/simulation/simulate.ts";
import {
  type Action,
  type Character,
  type Member,
  partyTarget,
} from "../src/simulation/types.ts";

function member(id: string, character: Partial<Character>): Member {
  const actor = { id, name: id, level: 100, baseAttack: 100 };
  return {
    ...preset.members[0],
    isMain: id === "main",
    character: {
      actor,
      elements: ["wind"],
      normalAttack: { id: "normal", name: "通常攻撃" },
      rotation: () => [],
      ...character,
    },
    kibo: {
      actor: { ...actor, id: `${id}-kibo` },
      special: { id: "special", name: "特殊スキル", chargeCost: 100 },
      skills: [],
    },
  };
}

for (const element of ["wind", "water"] as const) {
  test(`発動済みの支援技には先に予約された刻印供給を反映する（${element}）`, () => {
    const buff = {
      id: "防御力低下",
      duration: 3,
      bonuses: { defenseReduction: 0.2 },
    };
    const deferred: Action = {
      id: "deferred",
      name: "刻印を使う設置攻撃",
      cooldown: 10,
      hits: [
        {
          at: 0.25,
          element: "wind",
          multiplier: 1,
          consumes: { [element]: 2 },
          minimumMarks: 2,
          ...(element === "wind"
            ? {
                supportEffects: [{ buff, consumes: true }],
                onConsumeMarks: (combat) =>
                  combat.buff({ ...buff, target: partyTarget }),
              }
            : {}),
        },
      ],
    };
    const attack: Action = {
      id: "attack",
      name: "主力の攻撃",
      cooldown: 10,
      hits: [{ at: 0.6, element: "wind", multiplier: 1 }],
    };
    const main = member("main", { rotation: () => [attack] });
    const caster = member("caster", {
      onBattleStart: (combat) => combat.startAction(caster, deferred),
    });

    const run = (at: number, amount: number, scheduled = false) => {
      const grant: Action = {
        id: "grant",
        name: "刻印供給",
        cooldown: 10,
        hits: [
          {
            at,
            element: "wind",
            multiplier: 1,
            grantsMarks: { [element]: amount },
          },
        ],
      };
      const supplier = member("supplier", {
        rotation: () => [grant],
        onBattleStart: scheduled
          ? (combat) => combat.startAction(supplier, grant)
          : undefined,
      });
      const { damageEvents, timeline } = simulate({
        ...preset,
        members: [main, caster, supplier],
        duration: second,
        enemy: { level: 100, defense: 100 },
      });
      const hit = damageEvents.find(
        ({ actor }) => actor === main.character.actor,
      );
      return {
        cast: timeline.some(({ action }) => action === grant.name),
        defenseReduction: hit?.calculation.bonuses.defenseReduction ?? 0,
      };
    };
    assert.deepEqual(run(0.1, 2), { cast: false, defenseReduction: 0 });
    assert.deepEqual(run(0.1, 2, true), {
      cast: true,
      defenseReduction: element === "wind" ? 0.2 : 0.01,
    });
    assert.deepEqual(run(0.25, 2, true), { cast: true, defenseReduction: 0 });
    assert.deepEqual(run(0.1, 1, true), { cast: true, defenseReduction: 0 });
  });
}
