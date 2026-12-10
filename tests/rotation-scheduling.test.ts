import assert from "node:assert/strict";
import test from "node:test";
import type { Combat } from "../src/simulation/combat.ts";
import { second } from "../src/simulation/combat.ts";
import { preset, scenarioWithParty } from "../src/simulation/preset.ts";
import { simulate } from "../src/simulation/simulate.ts";
import {
  type Action,
  type Character,
  type Enemy,
  type Kibo,
  type Member,
  partyTarget,
  type TimelineEntry,
} from "../src/simulation/types.ts";

function action(
  name: string,
  overrides: Partial<Exclude<Action, { category: "星極スキル" }>> = {},
): Action {
  return {
    id: name,
    name,
    cooldown: 10,
    hits: [{ at: 0.05, element: "wind", multiplier: 1 }],
    ...overrides,
  };
}

function member(
  id: string,
  rotation: Character["rotation"],
  character: Partial<Character> = {},
  kibo: Partial<Kibo> = {},
): Member {
  const isMain = id === "main";
  const actor = { id, name: id, level: 100, baseAttack: 100, breakValue: 100 };
  return {
    ...preset.members[isMain ? 0 : 1],
    isMain,
    character: {
      actor,
      elements: ["wind"],
      normalAttack: action("通常攻撃"),
      rotation,
      ...character,
    },
    kibo: {
      actor: { ...actor, id: `${id}-kibo` },
      special: { id: "special", name: "特殊スキル", chargeCost: 100 },
      skills: [],
      ...kibo,
    },
  };
}

function simulateRotation(members: Member[], stance?: Enemy["stance"]) {
  return simulate({
    ...preset,
    members,
    duration: second,
    enemy: { level: 100, defense: 100, stance },
  });
}

const defenseReduction = {
  id: "防御力低下",
  duration: 2,
  bonuses: { defenseReduction: 0.2 },
};
const applyDebuff = action("防御力低下", {
  hits: [],
  partyBuffsOnStart: () => [defenseReduction],
});

test("命中前に切れる防御力低下を出場要求のない支援が更新する", () => {
  const attack = action("主力の攻撃", {
    hits: [{ at: 0.25, element: "wind", multiplier: 1 }],
  });
  const main = member("main", () => [attack], {
    onBattleStart: (combat) =>
      combat.buff({ ...defenseReduction, duration: 0.1, target: partyTarget }),
  });
  const support = member("support", () => [applyDebuff]);
  const { timeline } = simulateRotation([main, support]);
  const debuffIndex = timeline.findIndex(
    ({ action }) => action === applyDebuff.name,
  );
  const attackIndex = timeline.findIndex(
    ({ action }) => action === attack.name,
  );
  assert.ok(debuffIndex >= 0 && debuffIndex < attackIndex);
  assert.equal(
    timeline[attackIndex].damageEvents[0]?.calculation.bonuses.defenseReduction,
    0.2,
  );
});

test("支援の再出場で期限内に更新できる場合だけ防御力低下の更新を見送る", () => {
  const attack = action("主力の攻撃", { cooldown: 0.35 });
  const supportAction = action("支援の別の技", {
    cooldown: 0.65,
    onStart: (combat) => combat.setResource("支援出場済み", 1),
  });
  for (const { duration, delay, defer, renewOnEntry } of [
    { duration: 0.9, delay: 0, defer: true },
    { duration: 0.5, delay: 0, defer: false },
    { duration: 0.9, delay: 0.35, defer: false },
    { duration: 0.9, delay: 0.35, defer: true, renewOnEntry: true },
  ]) {
    const main = member("main", () => [attack], {
      onBattleStart: (combat) =>
        combat.buff({ ...defenseReduction, duration, target: partyTarget }),
    });
    const refresh = {
      ...applyDebuff,
      partyBuffsOnStart: undefined,
      hits: [
        {
          at: delay,
          element: "wind",
          multiplier: 0,
          partyBuff: defenseReduction,
        },
      ],
    } satisfies Action;
    const support = member("support", () => [supportAction], {
      onEntry: renewOnEntry
        ? action("再登場で防御力低下", {
            cooldown: 0,
            hits: [],
            partyBuffsOnStart: (combat) =>
              combat.resource("支援出場済み") ? [defenseReduction] : [],
          })
        : undefined,
      wantsFieldTime: (combat, { character }) =>
        combat.ready(character.actor, supportAction),
      supportRotations: () => [{ rotation: [refresh] }],
    });
    const { timeline } = simulateRotation([main, support]);
    const firstAttack = timeline.findIndex(
      (entry) => entry.action === attack.name,
    );
    const refreshIndex = timeline.findIndex(
      (entry) => entry.action === refresh.name,
    );
    assert.ok(firstAttack >= 0);
    assert.equal(
      refreshIndex >= 0 && refreshIndex < firstAttack,
      !defer,
      JSON.stringify({ duration, delay, renewOnEntry }),
    );
    if (renewOnEntry)
      assert.ok(
        timeline.some(
          ({ action, at }) =>
            action === "再登場で防御力低下" && at > 0 && at < 900,
        ),
      );
    else assert.ok(refreshIndex >= 0);
  }
});

test("同じ効果の更新だけを理由にした再出場では更新を見送らない", () => {
  const attack = action("主力の攻撃", {
    cooldown: 0.48,
    onStart: (combat) => combat.setResource("主力の初撃を入力済み", 1),
  });
  const lateAttack = {
    ...attack,
    name: "主力の次の攻撃",
    hits: [{ at: 0.28, element: "wind", multiplier: 1 }],
  } satisfies Action;
  for (const independentVisit of [false, true]) {
    const main = member(
      "main",
      (combat) => [
        combat.resource("主力の初撃を入力済み") ? lateAttack : attack,
      ],
      {
        onBattleStart: (combat) =>
          combat.buff({
            ...defenseReduction,
            duration: 0.78,
            target: partyTarget,
          }),
      },
    );
    const supportAction = action("支援の別の技", {
      cooldown: independentVisit ? 0.48 : 10,
    });
    const support = member("support", () => [supportAction], {
      wantsFieldTime: (combat, { character }) =>
        combat.ready(character.actor, supportAction),
      supportRotations: () => [{ rotation: [applyDebuff] }],
    });
    const { timeline } = simulateRotation([main, support]);
    const firstAttack = timeline.findIndex(
      ({ action }) => action === attack.name,
    );
    const renewal = timeline.findIndex(
      ({ action }) => action === applyDebuff.name,
    );
    assert.ok(firstAttack >= 0 && renewal >= 0);
    assert.equal(renewal > firstAttack, independentVisit);
  }
});

const resonanceOnCooldown = action("星響の再使用待ち", {
  id: "resonance",
  category: "星響スキル",
  hits: [],
});

for (const [id, ultimate, bonus] of [
  ["maple", "肉球インパクト", "temporaryFlatAttack"],
  ["metsa", "翠緑の祈り", "elementDamageBonus"],
  ["lan-xiangzi", "深窟の幽蘭", "damageBonus"],
  ["katalua", "角曲がりの意志", "damageBonus"],
] as const) {
  test(`星響が再使用待ちでも${ultimate}で主力の攻撃を支援する`, () => {
    const attack = action("主力の攻撃", {
      hits: [{ at: 0.9, element: "wind", multiplier: 1 }],
    });
    const main = member("main", () => [attack]);
    const scenario = scenarioWithParty(
      ["tushan-xiaoyu", id, "mitty"],
      [{}, { characterStage: 6 }],
    );
    const support = scenario.members[1];
    const { kibo } = member(
      "support",
      () => [],
      {},
      id === "maple"
        ? {
            special: action("キボの特殊スキル", { hits: [] }),
            planSupport: () => ({ special: "requestFieldTime" }),
          }
        : {},
    );
    const run = (charge: number) => {
      const waiting: Member = {
        ...support,
        character: {
          ...support.character,
          onBattleStart(combat, actor) {
            combat.gainFixedCharge(actor, charge);
            combat.startAction(waiting, resonanceOnCooldown);
          },
        },
        kibo,
      };
      return simulate({
        ...scenario,
        members: [main, waiting],
        duration: 8 * second,
        enemy: { level: 100, defense: 100 },
      });
    };
    const charged = run(100);
    const uncharged = run(0);
    const cast = charged.timeline.find(({ action }) => action === ultimate);
    const firstHit = (result: typeof charged) =>
      result.damageEvents.find(({ actor }) => actor === main.character.actor);
    const supported = firstHit(charged);
    const unsupported = firstHit(uncharged);
    assert.ok(cast && supported && unsupported && cast.at < supported.at);
    assert.ok(
      (supported.calculation.bonuses[bonus] ?? 0) >
        (unsupported.calculation.bonuses[bonus] ?? 0),
    );
    assert.ok(!uncharged.timeline.some(({ action }) => action === ultimate));
  });
}

test("退場星閃だけでは足りない刻印をメイプルの星極で命中前に補う", () => {
  const scenario = scenarioWithParty(
    ["tushan-xiaoyu", "maple", "mitty"],
    [{}, { characterStage: 0, equipment: "hijin-no-hasei" }],
  );
  const maple = scenario.members[1];
  const support: Member = {
    ...maple,
    character: {
      ...maple.character,
      onBattleStart(combat, actor) {
        combat.gainFixedCharge(actor, 100);
        combat.buffOnField({
          id: "肉球インパクト",
          duration: 10,
          bonuses: { exStrengthRate: 0.06 },
        });
        combat.startAction(support, resonanceOnCooldown);
      },
    },
    kibo: member("maple", () => []).kibo,
  };
  const usesUltimate = (at: number) => {
    const pendingHit = action("予約済みの主力攻撃", {
      category: "星響スキル",
      transitionReference: 0,
      hits: [
        {
          at,
          element: "wind",
          multiplier: 1,
          consumes: { light: 2 },
          minimumMarks: 2,
        },
      ],
    });
    const main = member("main", () => [action("次の主力攻撃")], {
      onBattleStart(combat) {
        combat.gainMarks("light", 1);
        combat.startAction(main, pendingHit);
      },
    });
    const { timeline } = simulateRotation([main, support]);
    const hit = timeline.find(({ action }) => action === pendingHit.name);
    assert.equal(hit?.marks.light, -2);
    return timeline.some(({ action }) => action === "肉球インパクト");
  };
  assert.equal(usesUltimate(0.25), true);
  assert.equal(usesUltimate(0.4), false);
});

test("交代できるときはスターリンク攻撃より刻印供給とバフ更新を優先する", () => {
  const preparation = "支援可能";
  const followUp = action("主力の次の攻撃");
  const supply = action("供給", { hits: [], grantsMarks: { wind: 1 } });
  const debuff = action("刻印を消費して防御力低下", {
    hits: [
      {
        at: 0.05,
        element: "wind",
        multiplier: 1,
        consumes: { wind: 1 },
        onConsumeMarks: (combat) =>
          combat.buff({ ...defenseReduction, target: partyTarget }),
      },
    ],
  });
  const jointAttack = {
    name: "キボのスターリンク攻撃",
    hit: { element: "wind", multiplier: 1 },
  } as const;

  const run = (transitionReference: number) => {
    const opener = action("体勢を削る攻撃", {
      transitionReference,
      hits: [
        {
          at: 0.15,
          element: "wind",
          multiplier: 1,
          breakMultiplier: 0.6,
          onHit: (combat) => combat.setResource(preparation, 1),
        },
        { at: 0.3, element: "wind", multiplier: 1 },
      ],
    });
    const main = member(
      "main",
      (combat) => (combat.resource(preparation) ? [followUp] : [opener]),
      {},
      { jointAttack },
    );
    const supplier = member(
      "supplier",
      (combat) => (combat.resource(preparation) ? [supply] : []),
      {},
      { jointAttack },
    );
    const supporter = member(
      "support",
      (combat) => (combat.resource(preparation) ? [debuff] : []),
      {},
      { jointAttack },
    );
    return simulateRotation([main, supplier, supporter], {
      max: 100,
      jointAttackPoints: [0.5],
      breakDuration: 600,
      damageMultiplier: 1.5,
    });
  };

  const allowed = run(0);
  assert.deepEqual(
    allowed.timeline
      .filter(({ action }) =>
        [supply.name, debuff.name, jointAttack.name].includes(action),
      )
      .map(({ action }) => action),
    [supply.name, debuff.name, jointAttack.name],
  );
  const jointHit = allowed.damageEvents.find(
    ({ category }) => category === "スターリンク攻撃",
  );
  assert.equal(jointHit?.calculation.bonuses.defenseReduction, 0.2);
  assert.equal(allowed.breakWindows[0]?.start, jointHit?.at);

  const locked = run(0.15);
  assert.equal(
    locked.timeline.find(({ action }) => action === jointAttack.name)?.at,
    150,
  );
  assert.equal(
    locked.timeline.find(({ action }) => action === jointAttack.name)?.memberId,
    "main",
  );
});

test("スターリンクでブレイクした時刻の効果を次の入力前に反映する", () => {
  const pointReached = "協力攻撃ポイントに到達";
  const afterBreak = "ブレイクの効果";
  const before = action("効果前の攻撃");
  const after = action("効果後の攻撃");
  const opener = action("体勢を削る攻撃", {
    transitionReference: 0,
    hits: [
      {
        at: 0.15,
        element: "wind",
        multiplier: 1,
        breakMultiplier: 0.6,
        onHit: (combat) => combat.setResource(pointReached, 1),
      },
    ],
  });
  const memberWithJoint = member(
    "main",
    (combat) =>
      combat.resource(pointReached)
        ? [combat.resource(afterBreak) ? after : before]
        : [opener],
    {},
    {
      jointAttack: {
        name: "キボのスターリンク攻撃",
        hit: { element: "wind", multiplier: 1 },
      },
    },
  );
  const main = {
    ...memberWithJoint,
    character: {
      ...memberWithJoint.character,
      actor: {
        ...memberWithJoint.character.actor,
        onBreak: (combat: Combat) =>
          combat.schedule(0, () => combat.setResource(afterBreak, 1)),
      },
    },
  };
  const { timeline, breakWindows } = simulateRotation([main], {
    max: 100,
    jointAttackPoints: [0.5],
    breakDuration: 600,
    damageMultiplier: 1.5,
  });
  assert.equal(breakWindows[0]?.start, 150);
  assert.equal(timeline.find(({ action }) => action === after.name)?.at, 150);
  assert.ok(!timeline.some(({ action }) => action === before.name));
});

test("別々の支援が付与した刻印を合わせて最低消費枚数を満たす", () => {
  const attack = action("刻印を2つ消費する攻撃", {
    hits: [
      {
        at: 0.05,
        element: "wind",
        multiplier: 1,
        minimumMarks: 2,
        consumes: (marks) => ((marks.wind ?? 0) >= 2 ? { wind: 2 } : {}),
      },
    ],
  });
  const grant = action("風の刻印を付与", {
    hits: undefined,
    grantsMarks: { wind: 1 },
  });
  const main = member("main", () => [attack]);
  const one = member("first", () => [grant]);
  const two = member("second", () => [grant]);
  const { timeline } = simulateRotation([main, one, two]);
  const attackIndex = timeline.findIndex(
    ({ action }) => action === attack.name,
  );
  assert.ok(attackIndex >= 0);
  assert.deepEqual(
    timeline
      .slice(0, attackIndex)
      .filter(({ marks }) => marks.wind === 1)
      .map(({ memberId }) => memberId)
      .sort(),
    ["first", "second"],
  );
  assert.equal(timeline[attackIndex].marks.wind, -2);
});

test("主力を補給する技に必要な刻印も別の支援が補う", () => {
  const attack = action("火の刻印を消費する攻撃", {
    hits: [{ at: 0.05, element: "wind", multiplier: 1, consumes: { fire: 1 } }],
  });
  const convert = action("木の刻印を火に変える攻撃", {
    hits: [
      {
        at: 0.05,
        element: "wind",
        multiplier: 1,
        consumes: { wood: 1 },
        grantsMarksOnConsume: { fire: 1 },
      },
    ],
  });
  const grant = action("木の刻印を付与", {
    hits: undefined,
    grantsMarks: { wood: 1 },
  });
  const { timeline } = simulateRotation([
    member("main", () => [attack]),
    member("converter", () => [convert]),
    member("supplier", () => [grant]),
  ]);
  const attackIndex = timeline.findIndex(
    ({ action }) => action === attack.name,
  );
  assert.ok(attackIndex >= 0);
  assert.deepEqual(
    timeline
      .filter(({ action }) =>
        [grant.name, convert.name, attack.name].includes(action),
      )
      .map(({ marks }) => marks),
    [{ wood: 1 }, { wood: -1, fire: 1 }, { fire: -1 }],
  );
});

test("刻印は消費しなくても保有で強くなる技の入力前に補う", () => {
  const attack = action("刻印の保有で強化する攻撃", {
    heldMarkAlternatives: { wind: 2 },
    hits: (combat) => [
      {
        at: 0.05,
        element: "wind",
        multiplier: combat.countMarks("wind") >= 2 ? 2 : 1,
      },
    ],
  });
  const grant = action("風の刻印を2つ付与", {
    hits: undefined,
    grantsMarks: { wind: 2 },
  });
  const main = member("main", () => [attack]);
  const baseline = simulateRotation([main]);
  const { damageEvents, timeline } = simulateRotation([
    main,
    member("support", () => [grant]),
  ]);
  const attackIndex = timeline.findIndex(
    ({ action }) => action === attack.name,
  );
  assert.ok(attackIndex >= 0);
  assert.ok(
    timeline.slice(0, attackIndex).some(({ marks }) => marks.wind === 2),
  );
  assert.equal(damageEvents[0]?.damage, baseline.damageEvents[0].damage * 2);
});

test("予約済みの防御力低下は後続の同時刻の命中から有効になる", () => {
  const attack = action("複数回命中する攻撃", {
    hits: [0.1, 0.3, 0.5].map((at) => ({ at, element: "wind", multiplier: 1 })),
  });
  const delayedDebuff = action("時間差の防御力低下", {
    hits: [],
    hitsAfterEnd: [
      { at: 0.3, element: "wind", multiplier: 0, partyBuff: defenseReduction },
    ],
  });
  const main = member("main", () => [attack]);
  const support = member("support", () => [delayedDebuff]);
  const { damageEvents } = simulateRotation([main, support]);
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

test("派生攻撃をつなげる間は支援が発動可能になっても交代しない", () => {
  const opener = action("始動技");
  const followUp = action("派生攻撃");
  const main = member("main", () => [opener, followUp], {
    protectsFollowUp: (previous, next) =>
      previous === opener && next === followUp,
  });
  const ready: NonNullable<Character["wantsFieldTime"]> = (combat) =>
    combat.timeline.some(({ action }) => action === opener.name);
  const support = member(
    "support",
    (combat, member) => (ready(combat, member) ? [applyDebuff] : []),
    { wantsFieldTime: ready },
  );
  const { timeline } = simulateRotation([main, support]);
  const openingIndex = timeline.findIndex(
    ({ action }) => action === opener.name,
  );
  const followUpIndex = timeline.findIndex(
    ({ action }) => action === followUp.name,
  );
  assert.ok(openingIndex >= 0 && followUpIndex > openingIndex);
  assert.ok(
    !timeline
      .slice(openingIndex + 1, followUpIndex)
      .some(({ action }) => action === "交代"),
  );
});

test("予定した連係の途中にバフ切れだけを理由に交代しない", () => {
  const opener = action("始動技");
  const followUp = action("次の攻撃");
  const main = member("main", () => [opener, followUp]);
  const support = member("support", (combat) =>
    combat.timeline.some(({ action }) => action === opener.name)
      ? [applyDebuff]
      : [],
  );
  const { timeline } = simulateRotation([main, support]);
  const first = timeline.findIndex(({ action }) => action === opener.name);
  const second = timeline.findIndex(({ action }) => action === followUp.name);
  assert.ok(first >= 0 && second > first);
  assert.ok(
    !timeline.slice(first + 1, second).some(({ action }) => action === "交代"),
  );
});

test("主力も使える刻印で先に追い打ちを準備し、ブレイク中の攻撃に重ねる", () => {
  const opener = action("ブレイクを取る攻撃", {
    hits: [
      {
        at: 0.05,
        element: "wind",
        multiplier: 1,
        consumes: { wind: 1 },
        breakMultiplier: 1,
      },
    ],
  });
  const followUp = action("ブレイク中の攻撃");
  const pursuit = action("追い打ちを準備する攻撃", {
    hits: [
      {
        at: 0.1,
        element: "wind",
        multiplier: 1,
        consumes: { wind: 1 },
        breakMultiplierPerMark: 0.25,
      },
    ],
  });
  const main = member("main", () => [opener, followUp], {
    onBattleStart: (combat) => combat.gainMarks("wind", 1),
  });
  const { timeline } = simulateRotation(
    [main, member("support", () => [pursuit])],
    {
      max: 100,
      breakDuration: 600,
      damageMultiplier: 1.5,
    },
  );
  const pursuitIndex = timeline.findIndex(
    ({ action }) => action === pursuit.name,
  );
  const breakIndex = timeline.findIndex(({ action }) => action === "ブレイク");
  const hit = timeline.find(({ action }) => action === followUp.name)
    ?.damageEvents[0];
  assert.ok(pursuitIndex >= 0 && pursuitIndex < breakIndex);
  assert.ok(hit?.duringBreak);
  assert.equal(hit.calculation.pursuitStacks, 1);
});

test("ブレイクで中断する支援の追い打ちを交代の判定に含めない", () => {
  const ultimate: Action = {
    ...action("主力の星極スキル"),
    category: "星極スキル",
    chargeCost: 100,
    battleClockPause: 0.3,
  };
  const breaksStance = action("支援のブレイク攻撃", {
    hits: [
      {
        at: 0,
        element: "wind",
        multiplier: 1,
        breakMultiplier: 1,
        partyBuff: defenseReduction,
      },
    ],
  });
  const pursuit = action("支援の追い打ち", {
    hits: [
      {
        at: 0.7,
        element: "wind",
        multiplier: 1,
        consumes: { wind: 1 },
        breakMultiplierPerMark: 0.25,
      },
    ],
  });
  const support = member("support", () => [breaksStance, pursuit]);

  for (const startsWithDebuff of [false, true]) {
    const main = member("main", () => [ultimate], {
      ultimate,
      onBattleStart: (combat, actor) => {
        combat.gainFixedCharge(actor, 100);
        combat.gainMarks("wind", 1);
        if (startsWithDebuff)
          combat.buff({ ...defenseReduction, target: partyTarget });
      },
    });
    const { timeline, breakWindows } = simulateRotation([main, support], {
      max: 100,
      breakDuration: 600,
      damageMultiplier: 1.5,
    });
    const attacks: readonly TimelineEntry[] = timeline.filter(
      (entry) =>
        entry.action === breaksStance.name ||
        entry.action === pursuit.name ||
        entry.action === ultimate.name,
    );
    assert.deepEqual(
      attacks.map(({ action }) => action),
      startsWithDebuff ? [ultimate.name] : [breaksStance.name, ultimate.name],
    );
    assert.deepEqual(
      breakWindows,
      startsWithDebuff ? [] : [{ start: 0, end: 600 }],
    );
    const hit = attacks.at(-1)?.damageEvents[0];
    assert.ok(hit);
    assert.equal(hit.calculation.bonuses.defenseReduction, 0.2);
    assert.equal(hit.calculation.pursuitStacks, 0);
    assert.equal(hit.duringBreak, !startsWithDebuff);
  }
});

test("バフの刻印を補う技に必要な刻印も先に用意する", () => {
  const seed = action("水の刻印を付与", {
    hits: [],
    grantsMarks: { water: 1 },
  });
  const convert = action("水の刻印を木に変える", {
    hits: [
      {
        at: 0.05,
        element: "water",
        multiplier: 1,
        consumes: { water: 1 },
        grantsMarksOnConsume: { wood: 1 },
      },
    ],
  });
  const debuff = action("木の刻印で防御力低下", {
    hits: [
      {
        at: 0.05,
        element: "wood",
        multiplier: 1,
        consumes: { wood: 1 },
        onConsumeMarks: (combat) =>
          combat.buff({ ...defenseReduction, target: partyTarget }),
      },
    ],
  });
  const attack = action("主力の攻撃", {
    hits: [{ at: 0.05, element: "wind", multiplier: 1, consumes: { wood: 1 } }],
  });
  const { timeline } = simulateRotation([
    member("main", () => [seed, attack]),
    member("converter", () => [convert]),
    member("support", () => [debuff]),
  ]);
  assert.deepEqual(
    timeline
      .filter(({ action }) =>
        [seed.name, convert.name, debuff.name, attack.name].includes(action),
      )
      .map(({ action, marks }) => [action, marks]),
    [
      [seed.name, { water: 1 }],
      [convert.name, { water: -1, wood: 1 }],
      [debuff.name, { wood: -1 }],
      [attack.name, {}],
    ],
  );
  const hit = timeline.find(({ action }) => action === attack.name)
    ?.damageEvents[0];
  assert.equal(
    hit?.calculation.bonuses.defenseReduction,
    defenseReduction.bonuses.defenseReduction + 0.005,
  );
});

test("主力がバフ用の刻印を供給するときも直後の派生を中断しない", () => {
  const opener = action("刻印を付与する始動技", {
    hits: [
      { at: 0.05, element: "wind", multiplier: 1, grantsMarks: { wood: 1 } },
    ],
  });
  const followUp = action("派生攻撃");
  const debuff = action("刻印を消費して防御力低下", {
    hits: [
      {
        at: 0.05,
        element: "wood",
        multiplier: 1,
        consumes: { wood: 1 },
        onConsumeMarks: (combat) =>
          combat.buff({ ...defenseReduction, target: partyTarget }),
      },
    ],
  });
  const main = member(
    "main",
    (combat, { character: { actor } }) =>
      combat.ready(actor, opener) ? [opener, followUp] : [followUp],
    {
      protectsFollowUp: (previous, next) =>
        previous === opener && next === followUp,
    },
  );
  const { timeline } = simulateRotation([
    main,
    member("support", () => [debuff]),
  ]);
  const first = timeline.findIndex(({ action }) => action === opener.name);
  const next = timeline.findIndex(({ action }) => action === followUp.name);
  assert.ok(first >= 0 && next > first);
  assert.ok(
    !timeline.slice(first + 1, next).some(({ action }) => action === "交代"),
  );
});

test("先の刻印消費が成立していても後続のバフ用に不足する属性を供給する", () => {
  const supply = action("木の刻印を付与", {
    hits: [],
    grantsMarks: { wood: 1 },
  });
  const debuff = action("連続する刻印消費", {
    hits: [
      { at: 0.05, element: "fire", multiplier: 1, consumes: { fire: 1 } },
      {
        at: 0.1,
        element: "wood",
        multiplier: 1,
        consumes: { wood: 1 },
        onConsumeMarks: (combat) =>
          combat.buff({ ...defenseReduction, target: partyTarget }),
      },
    ],
  });
  const attack = action("主力の攻撃");
  const { timeline } = simulateRotation([
    member("main", () => [attack], {
      onBattleStart: (combat) => combat.gainMarks("fire", 1),
    }),
    member("support", () => [debuff]),
    member("supplier", () => [supply]),
  ]);
  const relevant = timeline.filter(({ action }) =>
    [supply.name, debuff.name, attack.name].includes(action),
  );
  assert.deepEqual(
    relevant.map(({ action, marks }) => [action, marks]),
    [
      [supply.name, { wood: 1 }],
      [debuff.name, { fire: -1, wood: -1 }],
      [attack.name, {}],
    ],
  );
  assert.equal(
    relevant[2].damageEvents[0]?.calculation.bonuses.defenseReduction,
    0.2,
  );
});

test("別々の付与を合わせてバフ発動に必要な刻印を揃える", () => {
  const grant = action("木の刻印を付与", {
    hits: [],
    grantsMarks: { wood: 1 },
  });
  const debuff = action("木の刻印2枚で防御力低下", {
    hits: [
      {
        at: 0.05,
        element: "wood",
        multiplier: 1,
        consumes: { wood: 2 },
        minimumMarks: 2,
        onConsumeMarks: (combat) =>
          combat.buff({ ...defenseReduction, target: partyTarget }),
      },
    ],
  });
  const attack = action("主力の攻撃");
  const { timeline } = simulateRotation([
    member("main", () => [grant, attack]),
    member("support", () => [debuff]),
    member("supplier", () => [grant]),
  ]);
  const effect = timeline.find(({ action }) => action === debuff.name);
  const hit = timeline.find(({ action }) => action === attack.name);
  assert.deepEqual(effect?.marks, { wood: -2 });
  assert.equal(hit?.damageEvents[0]?.calculation.bonuses.defenseReduction, 0.2);
});

test("主力の連撃前に、他の消費に必要な刻印を残して後段の不足を補う", () => {
  const attack = action("連撃", {
    hits: [
      { at: 0.05, element: "fire", multiplier: 1, consumes: { fire: 1 } },
      { at: 0.1, element: "water", multiplier: 1, consumes: { water: 1 } },
      { at: 0.15, element: "wood", multiplier: 1, consumes: { wood: 1 } },
    ],
  });
  const convert = action("火の刻印を木に変える", {
    hits: [
      {
        at: 0.05,
        element: "fire",
        multiplier: 1,
        consumes: { fire: 1 },
        grantsMarksOnConsume: { wood: 1 },
      },
    ],
  });
  const supply = action("木の刻印を付与", {
    hits: [],
    grantsMarks: { wood: 1 },
  });
  const { timeline } = simulateRotation([
    member("main", () => [attack], {
      onBattleStart: (combat) => combat.gainMarks("fire", 1),
    }),
    member("converter", () => [convert]),
    member("supplier", () => [supply]),
  ]);
  const relevant = timeline.filter(({ action }) =>
    [attack.name, convert.name, supply.name].includes(action),
  );
  assert.deepEqual(
    relevant.map(({ action, marks }) => [action, marks]),
    [
      [supply.name, { wood: 1 }],
      [attack.name, { fire: -1, wood: -1 }],
    ],
  );
});

for (const [cause, supplyDuration, suppliedHitAt, preparationDuration] of [
  ["供給役の出場時間", 0.4, 0.05, 0],
  ["供給後の着弾時刻の変化", 0.05, 0.33, 0],
  ["供給後に追加した技の所要時間", 0.05, 0.05, 0.6],
] as const) {
  test(`${cause}で火の刻印消費が戦闘終了に間に合わなくても木を供給する`, () => {
    const attack = action("木を使う攻撃", {
      category: "星響スキル",
      hits: (combat) => [
        {
          at: combat.countMarks("wood") ? suppliedHitAt : 0.05,
          element: "wood",
          multiplier: 1,
          consumes: { wood: 1 },
        },
      ],
    });
    const followUp = action("火を使う攻撃", {
      category: "星響スキル",
      hits: [
        { at: 0.4, element: "fire", multiplier: 1, consumes: { fire: 1 } },
      ],
    });
    const preparation = action("供給後に追加する技", {
      category: "星響スキル",
      effectDuration: preparationDuration,
      hits: [],
    });
    const supply = action("木の刻印を付与", {
      category: "星響スキル",
      effectDuration: supplyDuration,
      hits: [],
      grantsMarks: { wood: 1 },
    });
    const { timeline } = simulate({
      ...preset,
      duration: 600,
      enemy: { level: 100, defense: 100 },
      members: [
        member(
          "main",
          (combat) =>
            preparationDuration && combat.countMarks("wood")
              ? [attack, preparation, followUp]
              : [attack, followUp],
          { onBattleStart: (combat) => combat.gainMarks("fire", 1) },
        ),
        member("supplier", (_combat, _member, missing) =>
          missing?.wood ? [supply] : [],
        ),
      ],
    });
    assert.deepEqual(
      timeline
        .filter(({ action }) => [attack.name, supply.name].includes(action))
        .map(({ action, marks }) => [action, marks]),
      [
        [supply.name, { wood: 1 }],
        [attack.name, { wood: -1 }],
      ],
    );
    const later = timeline.filter(({ action }) => action === followUp.name);
    assert.ok(later.every(({ marks }) => marks.fire === undefined));
  });
}

test("前段の不足を補えなくても、後段の供給役が必要とする刻印を補う", () => {
  const attack = action("連撃", {
    hits: [
      { at: 0.05, element: "water", multiplier: 1, consumes: { water: 1 } },
      { at: 0.1, element: "wood", multiplier: 1, consumes: { wood: 1 } },
    ],
  });
  const convert = action("火の刻印を木に変える", {
    hits: [
      {
        at: 0.05,
        element: "fire",
        multiplier: 1,
        consumes: { fire: 1 },
        grantsMarksOnConsume: { wood: 1 },
      },
    ],
  });
  const supply = action("火の刻印を付与", {
    hits: [],
    grantsMarks: { fire: 1 },
  });
  const { timeline } = simulateRotation([
    member("main", () => [attack]),
    member("converter", () => [convert]),
    member("supplier", () => [supply]),
  ]);
  assert.deepEqual(
    timeline
      .filter(({ action }) =>
        [attack.name, convert.name, supply.name].includes(action),
      )
      .map(({ action, marks }) => [action, marks]),
    [
      [supply.name, { fire: 1 }],
      [convert.name, { fire: -1, wood: 1 }],
      [attack.name, { wood: -1 }],
    ],
  );
});

function actionsAfterSwitch(timeline: readonly TimelineEntry[], at: number) {
  const index = timeline.findIndex(
    (entry) => entry.at === at && entry.action === "交代",
  );
  assert.ok(index >= 0);
  const turn = timeline.slice(index);
  const nextSwitch = turn.findIndex(
    (entry, i) => i > 0 && entry.action === "交代",
  );
  return nextSwitch < 0 ? turn : turn.slice(0, nextSwitch);
}

test("メイプルの刻印供給後はファランタが星響スキルで風の刻印を補って追撃する", () => {
  const scenario = scenarioWithParty(
    ["tushan-xiaoyu", "faridah", "maple"],
    [{ kibo: "morphore" }, { kibo: "cloneck" }, { kibo: "mofline" }],
  );
  const { timeline } = simulate({ ...scenario, duration: 60 * second });
  const turn = actionsAfterSwitch(timeline, 50_844);
  assert.equal(turn[0].memberId, "faridah");
  assert.deepEqual(
    turn.flatMap(({ memberId, marks }) =>
      memberId === "faridah" && marks.wind ? [marks.wind] : [],
    ),
    [2, -1, -1],
  );
});

test("ファランタの追撃に手持ちの風の刻印とキボが付ける雷の刻印で足りるときはシャルから直接交代する", () => {
  const scenario = scenarioWithParty(
    ["shalle", "faridah", "cathbelle"],
    [{ kibo: "morphore" }, { kibo: "radiva" }, { kibo: "lulunefi" }],
  );
  const { timeline } = simulate({ ...scenario, duration: 60 * second });
  const turn = actionsAfterSwitch(timeline, 29_184);
  assert.equal(turn[0].memberId, "faridah");
  assert.deepEqual(
    turn
      .filter(({ action }) => action.startsWith("追撃"))
      .map(({ marks }) => marks),
    [{}, { wind: -1 }, { lightning: -1 }],
  );
});
