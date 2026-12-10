import assert from "node:assert/strict";
import test from "node:test";
import { evaluateActionHits } from "../src/simulation/action-evaluation.ts";
import { Combat } from "../src/simulation/combat.ts";
import {
  markRequestFromHit,
  pendingMarkConflict,
} from "../src/simulation/marks.ts";
import { scenarioWithParty } from "../src/simulation/preset.ts";
import { runDecision } from "../src/simulation/search.ts";
import { simulate } from "../src/simulation/simulate.ts";
import type { Action, Hit, Member } from "../src/simulation/types.ts";

function prepareReservation(
  marks: number,
  hits: readonly Hit[],
  special?: Pick<Action, "grantsMarks" | "hits">,
) {
  const scenario = scenarioWithParty(
    ["rubina", "faridah", "starborn"],
    [{ kibo: "dragblaze" }, { kibo: "dream-nine-tail" }, { kibo: "radiva" }],
  );
  const [, faridah, starborn] = scenario.members;
  if (special)
    faridah.kibo = {
      ...faridah.kibo,
      special: { ...faridah.kibo.special, ...special },
    };
  const combat = new Combat(scenario);
  combat.switchTo(starborn, { waitForEffects: false });
  combat.gainMarks("lightning", marks);
  combat.startAction(starborn, {
    id: "scheduled-marks",
    name: "予約済みの刻印効果",
    hits,
  });
  return { combat, kibo: faridah.kibo };
}

test("予約済みの消費で刻印の枠が空く場合は、後続の複製を守る", () => {
  const { combat, kibo } = prepareReservation(5, [
    { at: 0.05, element: "wind", multiplier: 0, consumes: { lightning: 4 } },
    { at: 0.25, element: "wind", multiplier: 0, grantsMarks: "repeatLast" },
  ]);
  const request = {
    at: 500,
    missing: { lightning: 1 },
    consumed: 0,
    occurrence: 0,
  };

  const waitUntil = runDecision(
    pendingMarkConflict(combat, kibo.actor, kibo.special, [request]),
  );
  assert.equal(waitUntil, 250);
  while (combat.time < waitUntil) combat.wait(waitUntil);
  assert.equal(combat.countMarks("lightning"), 2);
});

test("期限内の複数の複製で刻印が揃うときに、必要な複製まで待つ", () => {
  const { combat, kibo } = prepareReservation(1, [
    { at: 0.25, element: "wind", multiplier: 0, grantsMarks: "repeatLast" },
    { at: 0.4, element: "wind", multiplier: 0, grantsMarks: "repeatLast" },
  ]);
  const request = {
    at: 500,
    missing: { lightning: 2 },
    consumed: 0,
    occurrence: 0,
  };

  assert.equal(
    runDecision(
      pendingMarkConflict(combat, kibo.actor, kibo.special, [request]),
    ),
    400,
  );
  assert.equal(
    runDecision(
      pendingMarkConflict(combat, kibo.actor, kibo.special, [
        { ...request, missing: { lightning: 1 } },
      ]),
    ),
    250,
  );
  assert.equal(
    runDecision(
      pendingMarkConflict(combat, kibo.actor, kibo.special, [
        { ...request, at: 350 },
      ]),
    ),
    undefined,
  );
});

test("特殊スキルが必要時刻までに付与できる刻印だけを数える", () => {
  for (const [at, waitUntil] of [
    [0.45, undefined],
    [0.8, 250],
  ] as const) {
    const { combat, kibo } = prepareReservation(
      1,
      [{ at: 0.25, element: "wind", multiplier: 0, grantsMarks: "repeatLast" }],
      {
        hits: [
          { at, element: "wind", multiplier: 0, grantsMarks: { lightning: 1 } },
        ],
      },
    );
    const request = {
      at: 500,
      missing: { lightning: 1 },
      consumed: 0,
      occurrence: 0,
    };
    assert.equal(
      runDecision(
        pendingMarkConflict(combat, kibo.actor, kibo.special, [request]),
      ),
      waitUntil,
    );
  }
});

test("予約済みの属性指定の付与と複製を合わせて刻印の不足を補う", () => {
  const { combat, kibo } = prepareReservation(
    1,
    [
      {
        at: 0.2,
        element: "wind",
        multiplier: 0,
        grantsMarks: { lightning: 1 },
      },
      { at: 0.4, element: "wind", multiplier: 0, grantsMarks: "repeatLast" },
    ],
    {
      grantsMarks: undefined,
      hits: [
        { at: 0.3, element: "fire", multiplier: 0, grantsMarks: { fire: 1 } },
      ],
    },
  );
  const request = {
    at: 500,
    missing: { lightning: 2 },
    consumed: 0,
    occurrence: 0,
  };

  assert.equal(
    runDecision(
      pendingMarkConflict(combat, kibo.actor, kibo.special, [request]),
    ),
    400,
  );
});

test("複製後に刻印を消費するだけの技は複製を待たない", () => {
  const { combat, kibo } = prepareReservation(
    1,
    [{ at: 0.5, element: "wind", multiplier: 0, grantsMarks: "repeatLast" }],
    {
      grantsMarks: undefined,
      hits: [
        { at: 0.6, element: "wind", multiplier: 0, consumes: { lightning: 1 } },
      ],
    },
  );
  const request = {
    at: 700,
    missing: { lightning: 1 },
    consumed: 0,
    occurrence: 0,
  };
  assert.equal(
    runDecision(
      pendingMarkConflict(combat, kibo.actor, kibo.special, [request]),
    ),
    undefined,
  );
});

test("必要な複製が二つなら両方を待ち、待つ技のバフが切れる場合は先に入力する", () => {
  const scenario = scenarioWithParty(
    ["rubina", "faridah", "starborn"],
    [{ kibo: "dragblaze" }, { kibo: "dream-nine-tail" }, { kibo: "radiva" }],
  );
  const [main, support] = scenario.members;
  const reservedAttack: Action = {
    id: "reservations",
    name: "予約済みの攻撃",
    hits: [0.25, 0.4].map((at) => ({
      at,
      element: "wind",
      multiplier: 0,
      grantsMarks: "repeatLast",
    })),
  };
  const markConsumer: Action = {
    id: "consuming-attack",
    name: "雷の刻印を使う攻撃",
    category: "通常攻撃",
    cooldown: 30,
    hits: [
      {
        at: 0.025,
        element: "wind",
        multiplier: 1,
        consumes: { lightning: 3 },
        minimumMarks: 3,
      },
    ],
  };
  const special: Action = {
    id: "special",
    name: "火の刻印を付ける特殊スキル",
    category: "特殊スキル",
    cooldown: 20,
    grantsMarks: { fire: 1 },
    hits: [{ at: 0.9, element: "fire", multiplier: 1 }],
  };
  const mainAttack: Action = {
    id: "main-attack",
    name: "主力の攻撃",
    cooldown: 50,
    hits: [{ at: 0.9, element: "wind", multiplier: 1 }],
  };
  const mainSlot: Member = {
    ...main,
    kibo: {
      actor: main.kibo.actor,
      special: { id: "special", name: "特殊スキル", chargeCost: 100 },
      skills: [],
    },
    character: {
      ...main.character,
      onEntry: undefined,
      onExit: undefined,
      ultimate: undefined,
      wantsReentry: undefined,
      rotation: () => [mainAttack],
      onBattleStart(combat) {
        combat.gainMarks("lightning", 1);
        combat.startAction(mainSlot, reservedAttack);
      },
    },
  };
  const supportSlot: Member = {
    ...support,
    kibo: {
      actor: support.kibo.actor,
      special,
      skills: [],
      planSupport: () => ({ special: "whenActive" }),
    },
    character: {
      ...support.character,
      onEntry: undefined,
      onExit: undefined,
      ultimate: undefined,
      wantsFieldTime: (combat) => combat.ready(support.kibo.actor, special),
      rotation: () => [
        function* (combat) {
          const request = yield* evaluateActionHits(
            combat,
            supportSlot,
            [markConsumer],
            (_, hit) => markRequestFromHit(hit),
          );
          if (!request) return [];
          if (request.consumed === 3) return markConsumer;
          combat.requestMarks([request]);
          return [];
        },
      ],
    },
  };
  const fixture = {
    ...scenario,
    members: [mainSlot, supportSlot],
    duration: 3000,
    enemy: { level: 100, defense: 100 },
  };
  const { timeline } = simulate(fixture);
  assert.equal(timeline.find(({ action }) => action === special.name)?.at, 400);
  assert.equal(
    timeline.find(({ action }) => action === reservedAttack.name)?.marks
      .lightning,
    2,
  );
  assert.equal(
    timeline.find(({ action }) => action === markConsumer.name)?.marks
      .lightning,
    -3,
  );

  const mainWithBuff: Member = {
    ...mainSlot,
    character: {
      ...mainSlot.character,
      onBattleStart(combat, actor) {
        mainSlot.character.onBattleStart?.(combat, actor);
        combat.buff({
          id: "attack-buff",
          target: supportSlot.kibo.actor.id,
          duration: 1.1,
          bonuses: { attackRate: 0.2 },
        });
      },
    },
  };
  const protectedTiming = simulate({
    ...fixture,
    members: [mainWithBuff, supportSlot],
  });
  assert.equal(
    protectedTiming.timeline.find(({ action }) => action === special.name)?.at,
    0,
  );
  const baseHit = timeline.find(({ action }) => action === special.name);
  const protectedHit = protectedTiming.timeline.find(
    ({ action }) => action === special.name,
  );
  assert.ok(baseHit && protectedHit && protectedHit.damage > baseHit.damage);
});
