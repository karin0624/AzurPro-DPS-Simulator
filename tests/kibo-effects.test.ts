import assert from "node:assert/strict";
import test from "node:test";
import { Combat } from "../src/simulation/combat.ts";
import type { KiboId } from "../src/simulation/kibo.ts";
import { scenarioWithParty } from "../src/simulation/preset.ts";
import {
  type Action,
  type Buff,
  type Member,
  partyTarget,
  type Scenario,
} from "../src/simulation/types.ts";
import { hanYouyouId, mittyId, rubinaId } from "./characters/identities.ts";

const attack: Action = {
  id: "attack",
  name: "主力の攻撃",
  category: "通常攻撃",
  cooldown: 10,
  hits: [{ at: 1.4, element: "fire", multiplier: 1 }],
};

function setup(kibo: KiboId) {
  const { members, ...base } = scenarioWithParty(
    [rubinaId, mittyId, hanYouyouId],
    [{}, { kibo }],
  );
  const [main, support] = members.map((member) => ({
    ...member,
    character: { ...member.character, onEntry: undefined, onExit: undefined },
  }));
  const scenario: Scenario = {
    ...base,
    members: [main, support],
    duration: 4000,
    enemy: { level: 100, defense: 100 },
  };
  return { main, support, scenario };
}

test("予約済みの初撃が命中したときに出場中なら通常キボスキルを発動する", () => {
  const { main, support, scenario } = setup("gayaku");
  const trigger: Action = {
    id: "trigger",
    name: "通常キボスキルを起動する攻撃",
    category: "通常攻撃",
    hits: [{ at: 0.1, element: "wind", multiplier: 1 }],
  };
  for (const { switchAt, blockSharedCooldown } of [
    { switchAt: 50, blockSharedCooldown: false },
    { switchAt: 300, blockSharedCooldown: false },
    { switchAt: 300, blockSharedCooldown: true },
  ]) {
    const member: Member = blockSharedCooldown
      ? {
          ...support,
          kibo: {
            ...support.kibo,
            skills: [
              {
                ...support.kibo.skills[0],
                id: "shared-cooldown",
                name: "共通の再使用待ちを使う通常キボスキル",
                hits: [],
              },
              ...support.kibo.skills,
            ],
          },
        }
      : support;
    const combat = new Combat({ ...scenario, members: [main, member] });
    const { actor } = main.character;
    combat.switchTo(member, { waitForEffects: false });
    combat.startAction(member, trigger);
    combat.advanceUntil(switchAt);
    combat.switchTo(main, { waitForEffects: false });
    combat.startAction(main, attack);
    combat.advanceUntil(2500);
    const applied = combat
      .result()
      .damageEvents.find((hit) => hit.actor === actor);
    const applies = switchAt > 100 && !blockSharedCooldown;

    assert.equal(
      applied?.calculation.bonuses.elementDamageTaken ?? 0,
      applies ? 0.15 : 0,
    );
  }
});

test("通常キボスキルの命中と同時刻でも先に予約された攻撃には効果が乗らない", () => {
  const { main, support, scenario } = setup("gayaku");
  const combat = new Combat(scenario);
  for (const [member, at] of [
    [main, 0.7],
    [support, 0.1],
  ] as const) {
    combat.switchTo(member, { waitForEffects: false });
    combat.startAction(member, {
      ...attack,
      transitionReference: 0,
      hits: [{ at, element: "fire", multiplier: 1 }],
    });
  }
  const { actor } = main.character;
  while (combat.time < 1000) combat.wait(1000);
  const hit = combat
    .result()
    .damageEvents.find((event) => event.actor === actor);
  assert.equal(hit?.at, 700);
  assert.equal(hit?.calculation.bonuses.elementDamageTaken ?? 0, 0);
  assert.ok(combat.hasBuff("頭脳明晰"));
});

test("夢華の九尾は同じ特殊スキルで縁が9段階に達すると繋がる縁を付ける", () => {
  const { support, scenario } = setup("dream-nine-tail");
  const fate: Buff = {
    id: "縁",
    target: partyTarget,
    duration: 16,
    maxStacks: 9,
    elements: ["fire"],
    bonuses: { elementDamageBonus: 0.01 },
  };
  for (const stacks of [3, 6]) {
    const combat = new Combat(scenario);
    combat.buff(fate, stacks);
    combat.switchTo(support, { waitForEffects: false });
    combat.startKiboSpecial(support);
    assert.equal(
      combat.buffStacks(fate.id, partyTarget),
      Math.min(9, stacks + 3),
    );
    assert.equal(combat.hasBuff("繋がる縁"), stacks === 6);
  }
});

function useSpecial(kibo: KiboId, until: number) {
  const { support, scenario } = setup(kibo);
  const combat = new Combat(scenario);
  combat.switchTo(support, { waitForEffects: false });
  combat.startKiboSpecial(support);
  combat.advanceUntil(until);
  const hits = combat
    .result()
    .damageEvents.filter(
      (hit) =>
        hit.actor === support.kibo.actor && hit.category === "特殊スキル",
    );
  return { combat, hits };
}

test("疾風の聖羽は羽3枚が当たり、会心率が上がってから各3回の爆発ダメージを与える", () => {
  const { hits } = useSpecial("kibo-500056", 500);
  const base = hits[0].calculation.bonuses.criticalRate ?? 0;
  assert.deepEqual(
    hits.map(({ calculation }) => [
      calculation.multiplier,
      calculation.bonuses.criticalRate ?? 0,
    ]),
    [...Array(3).fill([7.556, base]), ...Array(9).fill([1.679, base + 0.05])],
  );
});

test("バーストフローは扇状の水柱だけが一部命中し、正面への追撃は全段当たる", () => {
  const { hits } = useSpecial("kibo-500068", 2500);
  assert.deepEqual(
    hits.filter((hit) => hit.at < 1000).map((hit) => hit.at),
    [333, 600, 733],
  );
  assert.deepEqual(
    hits
      .filter((hit) => hit.at >= 1000)
      .map((hit) => hit.calculation.multiplier),
    [...Array(4).fill(2.715), 6.515, ...Array(3).fill(3.258)],
  );
});

test("烈焔滾々は往復で各2回命中し、叩きつけは4段とも当たる", () => {
  const { hits } = useSpecial("kibo-500814", 4000);
  assert.deepEqual(
    hits.map(({ at, calculation }) => [at, calculation.multiplier]),
    [
      [517, 5.491],
      [717, 5.491],
      [2117, 5.491],
      [2317, 5.491],
      ...Array(4).fill([3983, 4.118]),
    ],
  );
});

test("ネビュラバーストはミサイル10発の後に渦で暗黒星雲を1回付与し、爆発にも適用する", () => {
  const { combat, hits } = useSpecial("kibo-500220", 500);
  assert.equal(combat.buffStacks("暗黒星雲", partyTarget), 1);
  assert.deepEqual(
    hits.map(({ calculation }) => calculation.multiplier),
    [...Array(10).fill(1.546), 1.717, 7.729],
  );
  const bonuses = hits.map(
    (hit) => hit.calculation.bonuses.elementDamageTaken ?? 0,
  );
  const baseline = bonuses[1];
  assert.deepEqual(bonuses.slice(1), [
    ...Array(10).fill(baseline),
    baseline + 0.016,
  ]);
});

test("仄暗い霧は追撃の前後で継続攻撃の命中数に応じて毒を重ねる", () => {
  const { support, scenario } = setup("kibo-500602");
  const combat = new Combat(scenario);
  combat.switchTo(support, { waitForEffects: false });
  combat.startKiboSpecial(support);
  combat.advanceUntil(3500);
  const poison = combat
    .result()
    .damageEvents.filter((hit) => hit.category === "毒");
  assert.deepEqual(
    poison.map((hit) => hit.calculation.multiplier),
    [3, 5, 7].map((stacks) => 0.004 * stacks),
  );
});

test("メイルジャークの潜行は発動が40秒以降なら後半の体当たりだけ火属性になる", () => {
  const { support, scenario } = setup("kibo-500295");
  for (const at of [39_999, 40_000]) {
    const combat = new Combat({ ...scenario, duration: 60_000 });
    combat.switchTo(support, { waitForEffects: false });
    combat.advanceUntil(at);
    combat.startKiboSpecial(support);
    combat.advanceUntil(at + 3200);
    const elements = combat
      .result()
      .damageEvents.filter(
        (hit) =>
          hit.actor === support.kibo.actor && hit.category === "特殊スキル",
      )
      .map(
        ({ calculation }) =>
          calculation.kind === "normal" && calculation.element,
      );
    assert.deepEqual(elements, [
      "water",
      "water",
      ...Array(2).fill(at === 40_000 ? "fire" : "water"),
    ]);
  }
});
