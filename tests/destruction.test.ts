import assert from "node:assert/strict";
import test from "node:test";
import { Combat, second } from "../src/simulation/combat.ts";
import { resolveActions, rotationFor } from "../src/simulation/execution.ts";
import { scenarioWithParty } from "../src/simulation/preset.ts";
import {
  advanceTo,
  type Decision,
  project,
  projectAction,
  projectedState,
  runDecision,
} from "../src/simulation/search.ts";
import { simulate } from "../src/simulation/simulate.ts";
import type {
  Action,
  Actor,
  Member,
  PlannedAction,
  Result,
  Scenario,
} from "../src/simulation/types.ts";

test("追い打ちは起き上がりまで6スタック分の通常ダメージを増やし、体勢の回復で消える", () => {
  const actor: Actor = {
    id: "test",
    name: "テスト",
    level: 100,
    baseAttack: 100,
    breakValue: 100,
  };
  const normalAttack: Action = {
    id: "normal",
    name: "通常攻撃",
    category: "通常攻撃",
    hits: [{ at: 0, element: "ice", multiplier: 1, breakMultiplier: 1 }],
  };
  const consumesMarks: Action = {
    id: "consume",
    name: "チャージ攻撃",
    category: "チャージ攻撃",
    hits: [
      {
        at: 0,
        element: "ice",
        multiplier: 0,
        consumes: { ice: 5 },
        breakMultiplierPerMark: 0.2,
      },
    ],
  };
  const member: Member = {
    character: {
      actor,
      elements: ["ice"],
      normalAttack,
      rotation: () => [normalAttack],
    },
    isMain: true,
    kibo: {
      actor: { ...actor, id: "kibo" },
      special: { id: "special", name: "スキル" },
      skills: [],
    },
    anima: "hana-no-mai",
    animaStage: 0,
    equipment: "jihi-no-hikari",
  };
  const combat = new Combat({
    members: [member],
    duration: 4 * second,
    windCharge: { held: 0, consumed: 0 },
    enemy: {
      level: 100,
      defense: 0,
      stance: {
        max: 100,
        breakDuration: second,
        breakEndDuration: second / 2,
        damageMultiplier: 1.5,
      },
    },
  });
  combat.switchTo(member);
  combat.gainMarks("ice", 5);
  combat.perform(member, actor, consumesMarks);
  combat.schedule(1, () => combat.gainMarks("ice", 1));
  combat.startAction(member, {
    ...consumesMarks,
    hits: [
      {
        at: 1,
        element: "ice",
        multiplier: 0,
        consumes: { ice: 1 },
        breakMultiplier: 1,
        breakMultiplierPerMark: 0.2,
      },
    ],
  });
  combat.gainMarks("ice", 5);
  combat.perform(member, actor, consumesMarks);
  combat.perform(member, actor, normalAttack);
  combat.wait(second);
  combat.perform(member, actor, normalAttack);
  combat.gainMarks("ice", 5);
  combat.perform(member, actor, consumesMarks);
  combat.wait(1.5 * second);
  combat.perform(member, actor, normalAttack);
  const { breakWindows, damageEvents } = combat.result();
  assert.deepEqual(
    damageEvents.map(({ at, category, damage }) => [
      at,
      category,
      Math.round(damage),
    ]),
    [
      [0, "氷属性EXダメージ", 200],
      [0, "氷属性EXダメージ", 300],
      [0, "通常攻撃", 240],
      [second, "氷属性EXダメージ", 60],
      [second, "通常攻撃", 240],
      [second, "氷属性EXダメージ", 300],
      [1.5 * second, "通常攻撃", 100],
    ],
  );
  assert.deepEqual(breakWindows, [
    { start: 0, end: second },
    { start: 1.5 * second, end: 2.5 * second },
  ]);
});

test("ノノは既定の6凸で登場時に地の刻印を補い、3凸でブレイク値が増える", () => {
  const ids = ["rubina", "nono", "mitty"] as const;
  const scenario = scenarioWithParty(ids);
  const [, nono] = scenario.members;
  const [, unmodified] = scenarioWithParty(ids, [
    {},
    { characterStage: 0 },
  ]).members;
  assert.equal(nono.characterStage, 6);
  assert.equal(
    (nono.character.actor.breakValue ?? 0) -
      (unmodified.character.actor.breakValue ?? 0),
    40,
  );
  const combat = new Combat(scenario);
  combat.switchTo(nono);
  assert.equal(
    combat.timeline.find(({ action }) => action === "ドッカンハンマー")?.marks
      .earth,
    2,
  );
});

test("破壊キャラは通常の編成から体勢を削る", () => {
  for (const [id, move] of [
    ["cathbelle", "メイドの挨拶"],
    ["faridah", "裂空の刃"],
    ["abby", "アビィダッシュ"],
    ["nono", "ヘビースマッシュ"],
  ] as const) {
    const scenario = scenarioWithParty(["rubina", id, "mitty"]);
    const [, support] = scenario.members;
    const result = simulate(scenario);
    assert.ok(
      result.timeline.some(
        ({ memberId, action }) => memberId === id && action === move,
      ),
    );
    assert.ok(
      (result.stanceDamageByActor.get(support.character.actor) ?? 0) > 0,
    );
  }
});

function withFullStartingCharge(members: readonly Member[]): Member[] {
  return members.map(
    (member): Member => ({
      ...member,
      character: {
        ...member.character,
        onBattleStart(combat, actor) {
          member.character.onBattleStart?.(combat, actor);
          combat.gainFixedCharge(actor, 100);
        },
      },
    }),
  );
}

test("蘭香子がキャスベルに先行して闇の刻印を補い、星極と特殊チャージ攻撃が2つずつ消費する", () => {
  const scenario = scenarioWithParty(
    ["peipei", "cathbelle", "lan-xiangzi"],
    [
      { kibo: "giganshaura" },
      { kibo: "cloneck" },
      { kibo: "black-white-wuan", equipment: "tabiji-no-renma" },
    ],
  );
  const members = withFullStartingCharge(scenario.members);
  const { timeline } = simulate({ ...scenario, members });
  const supply = timeline.find(
    ({ memberId, marks }) =>
      memberId === "lan-xiangzi" && (marks.dark ?? 0) > 0,
  );
  const attacks = timeline
    .filter(
      ({ memberId, action }) =>
        memberId === "cathbelle" &&
        (action === "メイドのお見送り" ||
          action === "特殊チャージ攻撃 第三形態"),
    )
    .slice(0, 2);
  assert.deepEqual(
    attacks.map(({ action, marks }) => [action, marks.dark]),
    [
      ["メイドのお見送り", -2],
      ["特殊チャージ攻撃 第三形態", -2],
    ],
  );
  assert.ok(supply && attacks.every(({ at }) => at > supply.at));
});

test("星臨者がアビィの最初の攻撃を強化し、餓竜のブレスの木の刻印を補う", () => {
  const scenario = scenarioWithParty(
    ["shalle", "abby", "starborn"],
    [{}, {}, { characterStage: 4 }],
  );
  const members = withFullStartingCharge(scenario.members);
  const { timeline } = simulate({
    ...scenario,
    members,
    duration: 26 * second,
  });
  const resonance = timeline.findIndex(
    ({ memberId, action }) =>
      memberId === "starborn" && action === "明耀たる光",
  );
  const firstAttack = timeline.findIndex(
    ({ actor, damage }) =>
      actor === scenario.members[1].character.actor && damage > 0,
  );
  assert.ok(resonance >= 0 && resonance < firstAttack);
  const [hit] = timeline[firstAttack].damageEvents;
  assert.equal(hit.calculation.bonuses.damageTaken, 0.2);
  assert.equal(hit.calculation.bonuses.defensePenetration, 0.15);
  const attacks = timeline
    .filter(
      ({ actor, category }) =>
        actor === members[1].character.actor &&
        (category === "チャージ攻撃" ||
          category === "星響スキル" ||
          category === "星極スキル"),
    )
    .slice(0, 3);
  assert.deepEqual(
    attacks.map(({ action, marks }) => [action, marks]),
    [
      ["特殊チャージ攻撃 第三形態", { water: -2 }],
      ["アビィダッシュ", { water: 2 }],
      ["餓竜のブレス", { wood: -2 }],
    ],
  );
  assert.ok(
    timeline
      .filter(
        ({ at, memberId }) => memberId === "starborn" && at < attacks[2].at,
      )
      .reduce((wood, { marks }) => wood + (marks.wood ?? 0), 0) >= 2,
  );
});

test("ルビーナの攻撃が雷の刻印を消費できる場合も、先にキャスベルの追い打ちを準備する", () => {
  const scenario = scenarioWithParty(["rubina", "cathbelle", "starborn"]);
  const members = withFullStartingCharge(scenario.members);
  const { timeline, damageEvents } = simulate({ ...scenario, members });
  assert.equal(
    timeline.find(({ action }) => action === "出場")?.memberId,
    "starborn",
  );
  const cathbelleUltimate = timeline.find(
    ({ memberId, action }) =>
      memberId === "cathbelle" && action === "メイドのお見送り",
  );
  const entry = timeline.find(
    ({ memberId, action }) => memberId === "rubina" && action === "刹那の灼熱",
  );
  assert.ok(cathbelleUltimate && entry && cathbelleUltimate.at < entry.at);
  assert.equal(cathbelleUltimate.marks.lightning, -2);
  const firstBoostedHit = damageEvents.find(
    ({ actor, duringBreak, calculation }) =>
      actor === members[0].character.actor &&
      duringBreak &&
      calculation.kind === "normal",
  );
  assert.ok((firstBoostedHit?.calculation.pursuitStacks ?? 0) >= 4);
});

function assertShalleHasTwoLightMarksForSpearAfterUltimate(
  { timeline, damageEvents }: Result,
  actor: Actor,
): void {
  const ultimate = timeline.find(
    (entry) => entry.actor === actor && entry.action === "永世の槍",
  );
  assert.equal(ultimate?.marks.light, 1);
  const firstUltimateHit = damageEvents.find(
    (event) => event.actor === actor && event.category === "星極スキル",
  );
  assert.ok(firstUltimateHit);
  const spear = timeline.find(
    (entry) =>
      entry.actor === actor &&
      entry.action === "チャージ攻撃の第二形態" &&
      entry.at > firstUltimateHit.at,
  );
  assert.ok(spear);
  const lightBeforeSpear = timeline
    .filter(({ at }) => at < spear.at)
    .reduce((count, { marks }) => count + (marks.light ?? 0), 0);
  assert.equal(lightBeforeSpear, 2);
}

test("ルビーナは支援のバフを更新できるときも強化通常攻撃の12段と補弾をつなぐ", () => {
  const scenario = scenarioWithParty(
    ["rubina", "cathbelle", "lan-xiangzi"],
    [{ kibo: "dragblaze" }, { kibo: "dream-nine-tail" }, { kibo: "cloneck" }],
  );
  const { timeline } = simulate({
    ...scenario,
    duration: 29_070,
    members: withFullStartingCharge(scenario.members),
  });
  const first = timeline.findIndex(
    ({ memberId, action }) =>
      memberId === "rubina" && action === "強化通常攻撃",
  );
  const reload = timeline.findIndex(
    ({ memberId, action, marks }, index) =>
      index > first &&
      memberId === "rubina" &&
      action === "芸術の舞曲" &&
      marks.fire === -1,
  );
  const combo = timeline.slice(first, reload < 0 ? undefined : reload);
  assert.ok(first >= 0);
  assert.equal(combo.filter(({ action }) => action === "交代").length, 0);
  assert.equal(
    combo.filter(({ action }) => action === "強化通常攻撃").length,
    12,
  );
  assert.ok(reload > first);
  const resumed = timeline.findIndex(
    ({ memberId, action }, index) =>
      index > reload && memberId === "rubina" && action === "強化通常攻撃",
  );
  assert.ok(resumed > reload);
  assert.ok(
    !timeline.slice(reload, resumed).some(({ action }) => action === "交代"),
  );
});

test("キャスベルが5段階の追い打ちを準備し、シャルは星極後に光の刻印2つで槍を投げる", () => {
  const scenario = scenarioWithParty(
    ["shalle", "cathbelle", "lan-xiangzi"],
    [{ kibo: "amaltheia" }, { kibo: "trango" }, { kibo: "black-white-wuan" }],
  );
  const members = withFullStartingCharge(scenario.members);
  const [shalle, cathbelle] = members;
  const result = simulate({ ...scenario, members });
  const { timeline } = result;
  assert.deepEqual(
    timeline
      .filter(({ action }) => action === "出場" || action === "交代")
      .slice(0, 3)
      .map(({ memberId }) => memberId),
    ["lan-xiangzi", "cathbelle", "shalle"],
  );
  assert.deepEqual(
    timeline
      .filter(
        ({ actor, category }) =>
          actor === cathbelle.character.actor &&
          (category === "星極スキル" || category === "チャージ攻撃"),
      )
      .slice(0, 3)
      .map(({ action, marks }) => [action, marks]),
    [
      ["特殊チャージ攻撃 第二形態", { lightning: -1 }],
      ["メイドのお見送り", { dark: -2 }],
      ["特殊チャージ攻撃 第三形態", { dark: -2 }],
    ],
  );
  const actor = shalle.character.actor;
  const opening = timeline
    .filter(
      (entry) =>
        entry.actor === actor &&
        (entry.category === "星極スキル" ||
          entry.category === "星響スキル" ||
          entry.category === "チャージ攻撃"),
    )
    .slice(0, 4);
  assert.deepEqual(
    opening.map(({ action }) => action),
    ["旋光", "チャージ攻撃の第二形態", "永世の槍", "チャージ攻撃の第二形態"],
  );
  assertShalleHasTwoLightMarksForSpearAfterUltimate(result, actor);
});

test("星臨者がファランタに先行して雷の刻印を補い、シャルは星極で槍の光の刻印をそろえる", () => {
  const scenario = scenarioWithParty(
    ["shalle", "faridah", "starborn"],
    [
      { kibo: "trango" },
      { kibo: "cloneck" },
      { kibo: "radiva", characterStage: 4 },
    ],
  );
  const members = withFullStartingCharge(scenario.members);
  const [shalle, faridah, starborn] = members;
  const { stance } = scenario.enemy;
  assert.ok(stance);
  const result = simulate({
    ...scenario,
    members,
    duration: 27 * second,
    enemy: {
      ...scenario.enemy,
      stance: { ...stance, max: 18_000 },
    },
  });
  const { timeline } = result;
  assert.equal(
    timeline.find(({ action }) => action === "出場")?.memberId,
    "starborn",
  );
  const supply = timeline.find(
    ({ actor, marks }) =>
      actor === starborn.kibo.actor && (marks.lightning ?? 0) > 0,
  );
  const storm = timeline.find(
    ({ actor, action }) =>
      actor === faridah.character.actor && action === "再臨する嵐",
  );
  assert.ok(supply && storm && supply.at < storm.at);
  assert.equal(storm.marks.lightning, -2);
  assertShalleHasTwoLightMarksForSpearAfterUltimate(
    result,
    shalle.character.actor,
  );
});

test("ファランタの追加の追撃は星極が使った刻印を引いた後に判定する", () => {
  const scenario = scenarioWithParty(["rubina", "faridah", "starborn"]);
  const [, member] = scenario.members;
  const { actor, ultimate } = member.character;
  assert.ok(ultimate);
  function* afterUltimate(
    action: Action,
    followUps: PlannedAction,
  ): Decision<readonly Action[]> {
    const cast = yield* projectAction(member, action);
    assert.ok(cast !== undefined);
    const state = yield* projectedState();
    const lastHit = state.lastPendingHitAt(cast);
    assert.ok(lastHit !== undefined);
    yield* advanceTo(lastHit);
    return yield* resolveActions(state, followUps);
  }
  for (const startingMarks of [3, 4]) {
    const combat = new Combat(scenario);
    combat.switchTo(member);
    combat.gainFixedCharge(actor, 100);
    combat.gainMarks("lightning", startingMarks);
    const followUps = runDecision(rotationFor(combat, member)).at(-1);
    assert.ok(followUps);
    const projected: readonly Action[] = runDecision(
      project(combat, afterUltimate(ultimate, followUps)),
    );
    assert.equal(combat.countMarks("lightning"), startingMarks);
    combat.perform(member, actor, ultimate);
    const actual = runDecision(resolveActions(combat, followUps));
    assert.deepEqual(projected, actual);
    assert.equal(actual.length, startingMarks === 3 ? 0 : 4);
  }
});

test("予約済みの雷の刻印が追い打ちに必要なときはキボの特殊スキルを着弾後に使う", () => {
  const scenario = scenarioWithParty(
    ["rubina", "faridah", "starborn"],
    [
      { kibo: "dragblaze" },
      { kibo: "dream-nine-tail" },
      { kibo: "radiva", characterStage: 4 },
    ],
  );
  const [main, faridah, starborn] = withFullStartingCharge(scenario.members);
  const members = [
    {
      ...main,
      character: {
        ...main.character,
        onBattleStart: (combat: Combat, actor: Actor) => {
          main.character.onBattleStart?.(combat, actor);
          combat.gainMarks("ice", 5);
          combat.schedule(3.5, () => combat.gainMarks("ice", 1));
        },
      },
    },
    faridah,
    starborn,
  ];
  const { timeline } = simulate({ ...scenario, members, duration: 31_030 });
  const entry = timeline.find(
    ({ action, actor }) =>
      action === "交代" && actor === faridah.character.actor,
  );
  const supply = timeline.find(
    ({ category, actor }) =>
      category === "星極スキル" && actor === starborn.character.actor,
  );
  const special = timeline.find(
    ({ action, actor }) =>
      action === faridah.kibo.special.name && actor === faridah.kibo.actor,
  );
  const lastHit = supply?.damageEvents.at(-1);
  assert.ok(entry && supply && special && lastHit);
  assert.ok(entry.at < lastHit.at);
  assert.ok(special.at >= lastHit.at);
  assert.deepEqual(supply.marks, { lightning: 1 });
  assert.deepEqual(special.marks, { fire: 1 });
  const repeat = timeline.filter(
    ({ actor, marks }) =>
      actor === faridah.character.actor && marks.lightning === -1,
  );
  assert.deepEqual(
    repeat.slice(0, 2).map(({ action }) => action),
    ["追撃 2段目", "追撃 3段目"],
  );
});

test("ポンポンが先に地の刻印を供給し、ノノがブレイク前に星極とチャージ攻撃2回で使う", () => {
  const scenario = scenarioWithParty(["peipei", "nono", "pengpeng"]);
  const members = withFullStartingCharge(scenario.members);
  const { timeline, damageEvents } = simulate({ ...scenario, members });
  const turns = timeline.filter(
    ({ action }) => action === "出場" || action === "交代",
  );
  assert.deepEqual(
    turns.slice(0, 2).map(({ memberId }) => memberId),
    ["pengpeng", "nono"],
  );
  const [, nonoEntry] = turns;
  const peipeiEntry = turns.find(({ memberId }) => memberId === "peipei");
  assert.ok(peipeiEntry);
  const earthSupplied = timeline
    .filter(({ memberId, at }) => memberId === "pengpeng" && at < nonoEntry.at)
    .reduce((count, { marks }) => count + (marks.earth ?? 0), 0);
  assert.equal(earthSupplied, 5);

  const [, nono] = members;
  const firstBreak = timeline.find(({ action }) => action === "ブレイク");
  assert.ok(firstBreak && firstBreak.at < peipeiEntry.at);
  const consumes = timeline.filter(
    ({ actor, marks, at }) =>
      actor === nono.character.actor &&
      at < firstBreak.at &&
      (marks.earth ?? 0) < 0,
  );
  assert.deepEqual(
    consumes.map(({ action, marks }) => [action, marks.earth]),
    [
      ["ドンドンハンマー", -3],
      ["チャージ攻撃 3段階目", -1],
      ["チャージ攻撃 3段階目", -1],
    ],
  );
  assert.equal(
    damageEvents.filter(
      ({ at, actor, category }) =>
        at <= firstBreak.at &&
        actor === nono.character.actor &&
        category === "地属性EXダメージ",
    ).length,
    3,
  );
  const firstBreakHit = damageEvents.find(
    ({ actor, duringBreak, calculation }) =>
      actor === nono.character.actor &&
      duringBreak &&
      calculation?.kind === "normal",
  );
  assert.equal(firstBreakHit?.calculation?.pursuitStacks, 5);
});

test("星臨者の退場とノノの登場で地の刻印がそろうと、ノノは星響の後にチャージ攻撃を挟む", () => {
  const scenario = scenarioWithParty(
    ["rubina", "nono", "starborn"],
    [
      { kibo: "dragblaze" },
      {
        kibo: "dream-nine-tail",
        anima: "king-of-destruction",
        equipment: "hokosudaki",
      },
      { kibo: "gayaku", characterStage: 4 },
    ],
  );
  const members = withFullStartingCharge(scenario.members);
  const { timeline } = simulate({
    ...scenario,
    members,
    duration: 30 * second,
  });
  const entry = timeline.find(
    ({ memberId, action }) => memberId === "nono" && action === "交代",
  );
  assert.ok(entry);
  assert.equal(
    timeline
      .filter(({ at }) => at < entry.at)
      .reduce((count, { marks }) => count + (marks.earth ?? 0), 0),
    2,
  );
  assert.equal(
    timeline
      .filter(({ at }) => at === entry.at)
      .reduce((count, { marks }) => count + (marks.earth ?? 0), 0),
    3,
  );
  assert.deepEqual(
    timeline
      .filter(
        ({ actor, category }) =>
          actor === members[1].character.actor &&
          (category === "星響スキル" ||
            category === "星極スキル" ||
            category === "チャージ攻撃"),
      )
      .slice(0, 4)
      .map(({ action, marks }) => [action, marks.earth ?? 0]),
    [
      ["ヘビースマッシュ", 0],
      ["チャージ攻撃 3段階目", -1],
      ["ドンドンハンマー", -3],
      ["チャージ攻撃 3段階目", -1],
    ],
  );
});

test("星響の後に地の刻印が3枚だけならノノは星極を先に使う", () => {
  const scenario = scenarioWithParty(
    ["rubina", "nono", "mitty"],
    [{}, { characterStage: 0 }],
  );
  const [main, nono] = withFullStartingCharge(scenario.members);
  const { timeline } = simulate({
    ...scenario,
    members: [
      {
        ...main,
        character: {
          ...main.character,
          onBattleStart(combat, actor) {
            main.character.onBattleStart?.(combat, actor);
            combat.gainMarks("earth", 2);
          },
        },
      },
      nono,
    ],
    duration: 15 * second,
  });
  assert.deepEqual(
    timeline
      .filter(
        ({ actor, category }) =>
          actor === nono.character.actor &&
          (category === "星響スキル" ||
            category === "星極スキル" ||
            category === "チャージ攻撃"),
      )
      .slice(0, 2)
      .map(({ action, marks }) => [action, marks.earth]),
    [
      ["ヘビースマッシュ", 1],
      ["ドンドンハンマー", -3],
    ],
  );
});

test("最後のスターリンク攻撃は主力の攻撃が収まるときだけ交代まで待つ", () => {
  const scenario = scenarioWithParty(["rubina", "nono", "mitty"]);
  const run = (
    supportUnlock: number,
    { breakEndDuration = 0, earlierJoint = false } = {},
  ) => {
    const iceHit = { element: "ice", multiplier: 1 } as const;
    const supportHits = [
      { ...iceHit, at: 0.1, breakMultiplier: earlierJoint ? 0.25 : 0.6 },
      { ...iceHit, at: supportUnlock, breakMultiplier: 0 },
    ];
    if (earlierJoint)
      supportHits.push({ ...iceHit, at: 0.3, breakMultiplier: 0.3 });
    const members = scenario.members.slice(0, 2).map((member): Member => {
      const actor: Actor = {
        id: member.character.actor.id,
        name: member.character.actor.name,
        level: 100,
        baseAttack: 100,
        breakValue: 100,
      };
      const attack: Action = {
        id: "attack",
        name: "攻撃",
        cooldown: 10,
        transitionReference: supportUnlock,
        hits: member.isMain ? [{ ...iceHit, at: 0.8 }] : supportHits,
      };
      const rotation = [attack];
      if (earlierJoint && !member.isMain)
        rotation.push({
          id: "follow-up",
          name: "追加攻撃",
          hits: [{ ...iceHit, at: 1.4 }],
        });
      return {
        ...member,
        character: {
          actor,
          elements: ["ice"],
          normalAttack: attack,
          rotation: (combat) => (combat.ready(actor, attack) ? rotation : []),
          wantsFieldTime: (combat) => combat.ready(actor, attack),
        },
        kibo: {
          actor: member.kibo.actor,
          special: { ...member.kibo.special, chargeCost: 100 },
          skills: [],
          jointAttack: {
            name: "スターリンク攻撃",
            hit: { element: "ice", multiplier: 1 },
          },
        },
      };
    });
    const input: Scenario = {
      ...scenario,
      duration: 2.5 * second,
      members,
      enemy: {
        level: 100,
        defense: 0,
        stance: {
          max: 100,
          jointAttackPoints: earlierJoint ? [0.8, 0.5] : [0.5],
          breakDuration: second,
          breakEndDuration,
          damageMultiplier: 1.5,
        },
      },
    };
    const result = simulate(input);
    const joints = result.timeline.filter(
      ({ category }) => category === "スターリンク攻撃",
    );
    assert.equal(joints.length, earlierJoint ? 2 : 1);
    const joint = joints.at(-1);
    const mainHit = result.damageEvents.find(
      ({ actor }) => actor === members[0].character.actor,
    );
    assert.ok(joint && mainHit);
    assert.deepEqual(result.breakWindows, [
      { start: joint.at, end: joint.at + second },
    ]);
    return { joint, joints, mainHit };
  };

  const held = run(0.5);
  assert.equal(held.joint.memberId, "rubina");
  assert.equal(held.joint.at, 0.5 * second);
  assert.equal(held.mainHit.duringBreak, true);

  const immediately = run(0.5, { breakEndDuration: 0.25 * second });
  assert.equal(immediately.joint.memberId, "nono");
  assert.equal(immediately.joint.at, 0.1 * second);

  const tooLate = run(1.2);
  assert.equal(tooLate.joint.memberId, "nono");
  assert.equal(tooLate.joint.at, 0.1 * second);

  const coolingDown = run(0.5, { earlierJoint: true });
  assert.deepEqual(
    coolingDown.joints.map(({ at, memberId }) => [at, memberId]),
    [
      [0.1 * second, "nono"],
      [0.5 * second, "rubina"],
    ],
  );
  assert.equal(coolingDown.mainHit.duringBreak, true);
});
