import assert from "node:assert/strict";
import test from "node:test";
import { preset } from "../src/simulation/preset.ts";
import { simulate } from "../src/simulation/simulate.ts";
import {
  type Action,
  type Character,
  type Member,
  partyTarget,
} from "../src/simulation/types.ts";

function member(id: string, character: Partial<Character>): Member {
  const actor = { id, name: id, level: 100, baseAttack: 100, breakValue: 100 };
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

const supply: Action = {
  id: "supply",
  name: "風の刻印を供給する攻撃",
  cooldown: 10,
  grantsMarks: { wind: 1 },
};
const defenseReduction = {
  id: "防御力低下",
  duration: 3,
  bonuses: { defenseReduction: 0.2 },
};
const debuff: Action = {
  id: "debuff",
  name: "刻印を使う防御力低下",
  cooldown: 10,
  hits: [
    {
      at: 0.03,
      element: "wind",
      multiplier: 1,
      consumes: { wind: 1 },
      onConsumeMarks: (combat) =>
        combat.buff({ ...defenseReduction, target: partyTarget }),
    },
  ],
};
const ultimate = {
  id: "ultimate",
  name: "主力の星極スキル",
  category: "星極スキル",
  battleClockPause: 0.001,
  chargeCost: 100,
  hits: [
    { at: 0.1, element: "wind", multiplier: 1 },
    { at: 1.2, element: "wind", multiplier: 1 },
  ],
} satisfies Action;

function simulateBreak(
  breakDuration: number,
  hasWindMark = false,
  bufferActions = [debuff],
  duration = 3500,
) {
  const breakStarted = "ブレイク済み";
  const main = member("main", {
    ultimate,
    rotation: (combat) => (combat.resource(breakStarted) ? [ultimate] : []),
    onBattleStart: (combat) => {
      if (hasWindMark) combat.gainMarks("wind", 1);
    },
  });
  main.character.actor.onBreak = (combat, actor) => {
    combat.setResource(breakStarted, 1);
    combat.gainFixedCharge(actor, 100);
  };
  const opener: Action = {
    id: "opener",
    name: "体勢を削る攻撃",
    cooldown: 10,
    hits: [{ at: 0.05, element: "wind", multiplier: 1, breakMultiplier: 2 }],
  };
  const supplier = member("supplier", {
    rotation: (combat) => (combat.resource(breakStarted) ? [supply] : []),
  });
  const buffer = member("buffer", {
    rotation: (combat) =>
      combat.resource(breakStarted) ? bufferActions : [opener],
    wantsFieldTime: (combat) => !combat.resource(breakStarted),
  });
  const { timeline } = simulate({
    ...preset,
    members: [main, supplier, buffer],
    duration,
    enemy: {
      level: 100,
      defense: 100,
      stance: { max: 100, breakDuration, damageMultiplier: 1.5 },
    },
  });
  const breakIndex = timeline.findIndex(({ action }) => action === "ブレイク");
  assert.equal(timeline[breakIndex]?.memberId, "buffer");
  const actions = timeline.slice(breakIndex + 1);
  const cast = actions.find(({ action }) => action === ultimate.name);
  assert.ok(cast);
  assert.deepEqual(
    cast.damageEvents.map(({ duringBreak }) => duringBreak),
    [true, true],
  );
  return { cast, actions };
}

test("支援がブレイクさせた後に刻印供給だけの交代を追加しない", () => {
  const { cast, actions } = simulateBreak(2500);
  assert.equal(actions[0]?.action, "交代");
  assert.equal(actions[0]?.memberId, "main");
  assert.ok(
    !actions
      .slice(0, actions.indexOf(cast))
      .some(({ action }) => action === supply.name || action === debuff.name),
  );
});

test("支援がブレイクさせた後も手持ちの刻印で間に合う防御力低下を入れる", () => {
  const { cast, actions } = simulateBreak(2500, true);
  const preparation = actions.filter(({ action }) =>
    [supply.name, debuff.name, ultimate.name].includes(action),
  );
  assert.deepEqual(
    preparation.map(({ action }) => action),
    [debuff.name, ultimate.name],
  );
  assert.equal(preparation[0]?.marks.wind, -1);
  assert.deepEqual(
    cast.damageEvents.map(
      ({ calculation }) => calculation.bonuses.defenseReduction,
    ),
    [0.2, 0.2],
  );
});

test("ブレイク中の支援は自分で刻印を付与して防御力低下を入れられる", () => {
  const { cast, actions } = simulateBreak(2500, false, [supply, debuff]);
  const preparation = actions.filter(({ action }) =>
    [supply.name, debuff.name, ultimate.name].includes(action),
  );
  assert.deepEqual(
    preparation.map(({ action, memberId }) => [action, memberId]),
    [
      [supply.name, "buffer"],
      [debuff.name, "buffer"],
      [ultimate.name, "main"],
    ],
  );
  assert.deepEqual(
    cast.damageEvents.map(
      ({ calculation }) => calculation.bonuses.defenseReduction,
    ),
    [0.2, 0.2],
  );
});

test("ブレイク中の支援を待つと星極の最終撃が間に合わない場合は主力へ戻す", () => {
  for (const { cast, actions } of [
    simulateBreak(1210, true),
    simulateBreak(2500, true, [debuff], 1250),
  ]) {
    assert.equal(actions[0]?.action, "交代");
    assert.equal(actions[0]?.memberId, "main");
    assert.ok(
      !actions.some(
        ({ action }) => action === supply.name || action === debuff.name,
      ),
    );
    assert.deepEqual(
      cast.damageEvents.map(
        ({ calculation }) => calculation.bonuses.defenseReduction ?? 0,
      ),
      [0, 0],
    );
  }
});
