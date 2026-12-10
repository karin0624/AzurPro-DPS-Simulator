import assert from "node:assert/strict";
import test from "node:test";
import {
  nextJointAttack,
  startJointInput,
} from "../src/simulation/break-decisions.ts";
import { Combat } from "../src/simulation/combat.ts";
import { preset } from "../src/simulation/preset.ts";
import { runDecision } from "../src/simulation/search.ts";
import { simulate } from "../src/simulation/simulate.ts";
import type {
  Action,
  Actor,
  Character,
  Hit,
  Kibo,
  Member,
  Scenario,
} from "../src/simulation/types.ts";

const hit = (at: number, effects: Partial<Hit> = {}): Hit => ({
  at,
  element: "wind",
  multiplier: 1,
  ...effects,
});
const jointAttack = {
  name: "スターリンク攻撃",
  hit: { element: "wind", multiplier: 1 },
} as const;

function member(
  id: string,
  rotation: Character["rotation"],
  character: Partial<Omit<Character, "actor">> = {},
  actor: Partial<Actor> = {},
  special: Kibo["special"] = {
    id: "special",
    name: "特殊スキル",
    chargeCost: 100,
  },
): Member {
  const isMain = id === "main";
  const stats = {
    id,
    name: id,
    level: 100,
    baseAttack: 100,
    breakValue: 100,
  };
  return {
    ...preset.members[isMain ? 0 : 1],
    isMain,
    character: {
      actor: { ...stats, ...actor },
      elements: ["wind"],
      normalAttack: { id: "normal", name: "通常攻撃", hits: [hit(0.05)] },
      rotation,
      ...character,
    },
    kibo: {
      actor: { ...stats, id: `${id}-kibo` },
      special,
      jointAttack,
      skills: [],
    },
  };
}

function battle(
  members: readonly Member[],
  stance: Partial<NonNullable<Scenario["enemy"]["stance"]>> = {},
): Scenario {
  return {
    ...preset,
    members,
    duration: 3_000,
    enemy: {
      level: 100,
      defense: 100,
      stance: {
        max: 100,
        jointAttackPoints: [0.5],
        breakDuration: 1_000,
        damageMultiplier: 1.5,
        ...stance,
      },
    },
  };
}

const supportAttack: Action = {
  id: "support-attack",
  name: "体勢を削る攻撃",
  cooldown: 10,
  transitionReference: 0.5,
  hits: [hit(0.1, { breakMultiplier: 0.6 }), hit(0.5)],
};

test("主力に渡したスターリンク攻撃の後はブレイクで変わった技を使う", () => {
  const before = { id: "before", name: "ブレイク前の攻撃", hits: [hit(0.8)] };
  const after = { id: "after", name: "ブレイク中の攻撃", hits: [hit(0.8)] };
  const main = member(
    "main",
    (combat) => (combat.resource("ブレイク発生") ? [after] : [before]),
    {},
    {
      onBreak: (combat) =>
        combat.schedule(0, () => combat.setResource("ブレイク発生", 1)),
    },
  );
  const support = member("support", () => [supportAttack], {
    wantsFieldTime: (combat, { character: { actor } }) =>
      combat.ready(actor, supportAttack),
  });
  const { timeline } = simulate(battle([main, support]));
  const starLink = timeline.find(({ action }) => action === jointAttack.name);
  assert.ok(starLink);
  assert.equal(starLink.memberId, "main");
  assert.equal(starLink.at, 500);
  assert.equal(timeline.find(({ action }) => action === after.name)?.at, 500);
  assert.ok(!timeline.some(({ action }) => action === before.name));
});

test("最後のスターリンク攻撃の後も未入力の攻撃より支援を優先できる", () => {
  const attack: Action = {
    id: "attack",
    name: "主力の攻撃",
    cooldown: 10,
    hits: [hit(0.8)],
  };
  const buff: Action = {
    id: "buff",
    name: "攻撃力上昇",
    cooldown: 10,
    partyBuffsOnStart: () => [
      { id: "攻撃力上昇", duration: 3, bonuses: { attackRate: 0.2 } },
    ],
  };
  const main = member(
    "main",
    () => [attack],
    {},
    { onBreak: (combat) => combat.setResource("ブレイク発生", 1) },
  );
  const support = member("support", () => [supportAttack], {
    wantsFieldTime: (combat, { character: { actor } }) =>
      combat.ready(actor, supportAttack),
  });
  const buffer = member("buffer", (combat) =>
    combat.resource("ブレイク発生") ? [buff] : [],
  );
  const { timeline } = simulate(battle([main, support, buffer]));
  const inputs = timeline.filter(({ action }) =>
    [jointAttack.name, buff.name, attack.name].includes(action),
  );
  assert.deepEqual(
    inputs.map(({ action }) => action),
    [jointAttack.name, buff.name, attack.name],
  );
  assert.equal(inputs[0]?.memberId, "main");
  assert.equal(
    inputs[2]?.damageEvents[0]?.calculation.bonuses.temporaryAttackRate,
    0.2,
  );
});

test("最後のスターリンク攻撃の後は成立済みの派生を終えて次の技を選び直す", () => {
  const opener: Action = {
    id: "opener",
    name: "派生の始動",
    cooldown: 10,
    hits: [hit(0.15, { breakMultiplier: 0.6 })],
  };
  const followUp: Action = {
    id: "follow-up",
    name: "派生攻撃",
    hits: [hit(0.05)],
    onStart: (combat) => combat.setResource("追加の派生", 1),
  };
  const continuation = {
    id: "continuation",
    name: "追加の派生攻撃",
    hits: [hit(0.05)],
  };
  const obsolete = {
    id: "obsolete",
    name: "ブレイク前だけの追加入力",
    hits: [hit(0.05)],
  };
  const after = { id: "after", name: "ブレイク中の攻撃", hits: [hit(0.05)] };
  const main = member(
    "main",
    (combat) =>
      combat.resource("ブレイク発生")
        ? [after]
        : [
            opener,
            followUp,
            (current) => (current.resource("追加の派生") ? continuation : []),
            obsolete,
          ],
    {
      protectsFollowUp: (previous, next) =>
        (previous === opener && next === followUp) ||
        (previous === followUp && next === continuation),
    },
    { onBreak: (combat) => combat.setResource("ブレイク発生", 1) },
  );
  const { timeline } = simulate(battle([main]));
  const starLink = timeline.findIndex(
    ({ action }) => action === jointAttack.name,
  );
  assert.ok(starLink >= 0);
  const casts = timeline.slice(starLink + 1).filter(({ damage }) => damage > 0);
  assert.deepEqual(
    casts.slice(0, 3).map(({ action }) => action),
    [followUp.name, continuation.name, after.name],
  );
  assert.ok(!casts.some(({ action }) => action === obsolete.name));
});

test("未保留のスターリンク攻撃は現在の入力候補と比べる", () => {
  const attack = {
    id: "attack",
    name: "主力の攻撃",
    category: "通常攻撃",
    hits: [hit(0.5)],
  } as const;
  const main = member("main", () => [attack], {
    onEntry: {
      id: "entry",
      name: "登場時の攻撃",
      category: "星閃スキル",
      hits: [hit(0.2)],
    },
  });
  const support = member("support", () => [supportAttack]);
  const combat = new Combat(battle([main, support], { breakDuration: 950 }));
  combat.switchTo(support, { waitForEffects: false });
  combat.startAction(support, supportAttack);
  while (combat.time < 500) combat.wait(500);
  const joint = runDecision(nextJointAttack(combat));
  assert.ok(joint);
  assert.equal(joint.member, support);
  runDecision(startJointInput(combat, joint));
  combat.switchTo(main, { waitForEffects: false });
  while (!combat.inputReady(attack)) combat.wait();
  combat.startAction(main, attack);
  while (combat.time < 1_400) combat.wait(1_400);
  const damage = combat
    .result()
    .timeline.find(({ action }) => action === attack.name);
  assert.equal(damage?.damageEvents[0]?.duringBreak, true);
});

test("キボ特殊の先行可否を判定するときは起き上がり終了までを見る", () => {
  const opener: Action = {
    id: "opener",
    name: "ブレイクさせる攻撃",
    cooldown: 10,
    hits: [hit(0.05, { breakMultiplier: 1.5 })],
  };
  const ultimate = {
    id: "ultimate",
    name: "星極スキル",
    category: "星極スキル",
    chargeCost: 100,
    battleClockPause: 0.001,
    hits: [hit(0.1), hit(1.2)],
  } as const;
  const special = {
    id: "special",
    name: "キボ特殊スキル",
    chargeCost: 100,
    hits: [hit(0.05)],
  };
  const main = member(
    "main",
    (combat) => (combat.resource("ブレイク発生") ? [ultimate] : [opener]),
    { ultimate },
    {
      onBreak(combat, actor) {
        combat.setResource("ブレイク発生", 1);
        combat.gainFixedCharge(actor, 100);
        combat.gainFixedCharge(combat.main.kibo.actor, 100);
      },
    },
    special,
  );
  for (const [breakEndDuration, expected] of [
    [1_000, ultimate.name],
    [1_500, special.name],
  ] as const) {
    const { timeline } = simulate(
      battle([main], {
        breakEndDuration,
        jointAttackPoints: [],
      }),
    );
    const casts = timeline.filter(({ action }) =>
      [special.name, ultimate.name].includes(action),
    );
    assert.equal(casts[0]?.action, expected);
    assert.ok(
      casts
        .find(({ action }) => action === ultimate.name)
        ?.damageEvents.every(({ duringBreak }) => duringBreak),
    );
  }
});
