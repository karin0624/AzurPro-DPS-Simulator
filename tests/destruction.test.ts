import assert from "node:assert/strict";
import test from "node:test";
import { Combat, second } from "../src/simulation/combat.ts";
import { scenarioWithParty } from "../src/simulation/preset.ts";
import { simulate } from "../src/simulation/simulate.ts";
import type { Action, Actor, Member, Result } from "../src/simulation/types.ts";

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
  const { timeline } = simulate({ ...scenario, members }, "standard");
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

test("ルビーナが雷の刻印を必要とする場合、星臨者をキャスベルのために先行させない", () => {
  const scenario = scenarioWithParty(["rubina", "cathbelle", "starborn"]);
  const members = withFullStartingCharge(scenario.members);
  const { timeline } = simulate({ ...scenario, members }, "standard");
  assert.equal(
    timeline.find(({ action }) => action === "出場")?.memberId,
    "cathbelle",
  );
  const entry = timeline.find(
    ({ memberId, action }) => memberId === "rubina" && action === "刹那の灼熱",
  );
  assert.equal(entry?.marks.lightning, -1);
});

function assertShalleHasTwoLightMarksForFirstSpear(
  { timeline, damageEvents }: Result,
  actor: Actor,
): void {
  const ultimate = timeline.find(
    (entry) => entry.actor === actor && entry.action === "永世の槍",
  );
  assert.equal(ultimate?.marks.light, 1);
  const spear = timeline.find(
    (entry) =>
      entry.actor === actor && entry.action === "チャージ攻撃の第二形態",
  );
  const firstUltimateHit = damageEvents.find(
    (event) => event.actor === actor && event.category === "星極スキル",
  );
  assert.ok(spear && firstUltimateHit && firstUltimateHit.at < spear.at);
  const lightBeforeSpear = timeline
    .filter(({ at }) => at < spear.at)
    .reduce((count, { marks }) => count + (marks.light ?? 0), 0);
  assert.equal(lightBeforeSpear, 2);
}

test("キャスベルが5段階の追い打ちを準備し、シャルは光の刻印2つで最初の槍を投げる", () => {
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
    .slice(0, 2);
  assert.deepEqual(
    opening.map(({ action }) => action),
    ["永世の槍", "チャージ攻撃の第二形態"],
  );
  assertShalleHasTwoLightMarksForFirstSpear(result, actor);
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
  const result = simulate({ ...scenario, members, duration: 26_920 });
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
  assertShalleHasTwoLightMarksForFirstSpear(result, shalle.character.actor);
});

test("ポンポンが先に地の刻印を供給し、ノノが主力の出場前に星極とチャージ攻撃で使う", () => {
  const scenario = scenarioWithParty(["peipei", "nono", "pengpeng"]);
  const members = withFullStartingCharge(scenario.members);
  const { timeline, damageEvents } = simulate(
    { ...scenario, members },
    "standard",
  );
  const turns = timeline
    .filter(({ action }) => action === "出場" || action === "交代")
    .slice(0, 3);
  assert.deepEqual(
    turns.map(({ memberId }) => memberId),
    ["pengpeng", "nono", "peipei"],
  );
  const [, nonoEntry, peipeiEntry] = turns;
  const earthSupplied = timeline
    .filter(({ memberId, at }) => memberId === "pengpeng" && at < nonoEntry.at)
    .reduce((count, { marks }) => count + (marks.earth ?? 0), 0);
  assert.equal(earthSupplied, 5);

  const [, nono] = members;
  const consumes = timeline.filter(
    ({ actor, marks, at }) =>
      actor === nono.character.actor &&
      at < peipeiEntry.at &&
      (marks.earth ?? 0) < 0,
  );
  assert.deepEqual(
    consumes.slice(0, 2).map(({ action, marks }) => [action, marks.earth]),
    [
      ["ドンドンハンマー", -3],
      ["チャージ攻撃 3段階目", -1],
    ],
  );
  assert.equal(
    damageEvents.filter(
      ({ at, actor, category }) =>
        at < peipeiEntry.at &&
        actor === nono.character.actor &&
        category === "地属性EXダメージ",
    ).length,
    2,
  );
});

function heldJointBattle(recoveryPerSecond = 0) {
  const scenario = scenarioWithParty(["rubina", "nono", "mitty"]);
  const attack: Action = {
    id: "attack",
    name: "攻撃",
    hits: [{ at: 0, element: "ice", multiplier: 1, breakMultiplier: 0.3 }],
  };
  const members = scenario.members.slice(0, 2).map(
    (member): Member => ({
      ...member,
      character: {
        actor: {
          id: member.character.actor.id,
          name: member.character.actor.name,
          level: 100,
          baseAttack: 100,
          breakValue: 100,
        },
        elements: ["ice"],
        normalAttack: attack,
        rotation: () => [attack],
      },
      kibo: {
        actor: member.kibo.actor,
        special: member.kibo.special,
        skills: [],
        jointAttack: {
          name: "スターリンク攻撃",
          hit: { element: "ice", multiplier: 1 },
        },
      },
    }),
  );
  const combat = new Combat(
    {
      ...scenario,
      members,
      enemy: {
        level: 100,
        defense: 0,
        stance: {
          max: 100,
          jointAttackPoints: [0.8, 0.5],
          breakDuration: second,
          damageMultiplier: 1.5,
          recoveryPerSecond,
        },
      },
    },
    { finalJointHoldMs: second },
  );
  const [main, support] = members;
  combat.switchTo(support);
  const hit = () => combat.startAction(support, attack);
  return { combat, main, support, hit };
}

test("最終ポイントは交代しても保持し、クールタイムの明けた出場者が一度だけ発動する", () => {
  const { combat, main, support, hit } = heldJointBattle();
  assert.equal(combat.tryFinalJointAttack(), false);
  hit();
  assert.equal(combat.canHoldFinalJoint, false);
  hit();
  assert.equal(combat.canHoldFinalJoint, true);
  assert.equal(combat.tryFinalJointAttack(), false);
  combat.wait(second / 2);
  combat.switchTo(main);
  assert.equal(combat.canHoldFinalJoint, true);
  assert.equal(combat.tryFinalJointAttack(), true);
  assert.equal(combat.tryFinalJointAttack(), false);
  assert.equal(combat.canHoldFinalJoint, false);
  while (combat.time < 5 * second) combat.wait(5 * second);
  assert.deepEqual(
    combat.timeline
      .filter(({ category }) => category === "スターリンク攻撃")
      .map(({ at, actor }) => [at, actor]),
    [
      [0, support.kibo.actor],
      [second / 2, main.kibo.actor],
    ],
  );
});

test("保留の上限は自動発動を起こさず、上限を過ぎれば交代しても押せない", () => {
  const { combat, main, hit } = heldJointBattle();
  hit();
  hit();
  combat.wait(second + 1);
  combat.switchTo(main);
  assert.equal(combat.hasMissedFinalJoint, true);
  assert.equal(combat.tryFinalJointAttack(), false);
  assert.deepEqual(combat.result().breakWindows, []);
});

test("保留中も次の入力を受け付けるまで出場者は発動できない", () => {
  const { combat, main, hit } = heldJointBattle();
  hit();
  hit();
  combat.switchTo(main);
  combat.startAction(main, {
    id: "warm-up",
    name: "準備",
    hits: [{ at: 1.5, element: "ice", multiplier: 1 }],
  });
  assert.equal(combat.canHoldFinalJoint, true);
  assert.equal(combat.tryFinalJointAttack(), false);
  assert.equal(combat.result().breakWindows.length, 0);
});

test("体勢が回復してから最終ポイントに戻ると入力時刻を更新し、自力で削り切れば保留を解く", () => {
  const { combat, hit } = heldJointBattle(20);
  hit();
  hit();
  assert.equal(combat.canHoldFinalJoint, true);
  combat.wait(second);
  assert.equal(combat.canHoldFinalJoint, false);
  assert.equal(combat.tryFinalJointAttack(), false);
  hit();
  assert.equal(combat.canHoldFinalJoint, true);
  hit();
  assert.equal(combat.canHoldFinalJoint, false);
  assert.equal(combat.tryFinalJointAttack(), false);
  assert.deepEqual(combat.result().breakWindows, [
    { start: second, end: 2 * second },
  ]);
});
