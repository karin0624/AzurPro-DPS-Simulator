import assert from "node:assert/strict";
import test from "node:test";
import { Combat, second } from "../src/simulation/combat.ts";
import { preset } from "../src/simulation/preset.ts";
import {
  type Action,
  type Character,
  type Member,
  partyTarget,
} from "../src/simulation/types.ts";

function member(id: string, character: Partial<Character> = {}): Member {
  const actor = { id, name: id, level: 100, baseAttack: 100 };
  return {
    ...preset.members[0],
    isMain: id === "main",
    character: {
      actor,
      elements: ["wind"],
      normalAttack: { id: "normal", name: "通常攻撃" },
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
    const main = member("main");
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
        onBattleStart: scheduled
          ? (combat) => combat.startAction(supplier, grant)
          : undefined,
      });
      const combat = new Combat({
        ...preset,
        members: [main, caster, supplier],
        duration: second,
        enemy: { level: 100, defense: 100 },
      });
      combat.switchTo(main);
      combat.startAction(main, attack);
      combat.advanceUntil(combat.actionDeadline);
      const { damageEvents, timeline } = combat.result();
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

test("予約済みの防御力低下は後続の同時刻の命中から有効になる", () => {
  const attack: Action = {
    id: "attack",
    name: "複数回命中する攻撃",
    hits: [0.1, 0.3, 0.5].map((at) => ({ at, element: "wind", multiplier: 1 })),
  };
  const delayedDebuff: Action = {
    id: "delayed-debuff",
    name: "時間差の防御力低下",
    hits: [],
    hitsAfterEnd: [
      {
        at: 0.3,
        element: "wind",
        multiplier: 0,
        partyBuff: {
          id: "防御力低下",
          duration: 1,
          bonuses: { defenseReduction: 0.2 },
        },
      },
    ],
  };
  const main = member("main");
  const support = member("support");
  const combat = new Combat({ ...preset, members: [main, support] });
  combat.startAction(support, delayedDebuff);
  combat.startAction(main, attack);
  combat.advanceUntil(500);
  const { damageEvents } = combat.result();
  assert.deepEqual(
    damageEvents
      .filter(({ actor }) => actor === main.character.actor)
      .map(({ at, calculation }) => [
        at,
        calculation.bonuses.defenseReduction ?? 0,
      ]),
    [
      [100, 0],
      [300, 0.2],
      [500, 0.2],
    ],
  );
});
