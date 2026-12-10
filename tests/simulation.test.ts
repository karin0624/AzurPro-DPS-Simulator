import assert from "node:assert/strict";
import test from "node:test";
import { shouldHoldForBreak } from "../src/simulation/break-decisions.ts";
import { Combat, second } from "../src/simulation/combat.ts";
import { expectedDamage, trueDamage } from "../src/simulation/damage.ts";
import { resolveActions, rotationFor } from "../src/simulation/execution.ts";
import { preset, scenarioWithParty } from "../src/simulation/preset.ts";
import { runDecision } from "../src/simulation/search.ts";
import { simulate } from "../src/simulation/simulate.ts";
import type {
  Action,
  Actor,
  Member,
  Result,
  Scenario,
} from "../src/simulation/types.ts";

test("小玉の育成・装備・アニマを合算し、選択した効果だけを適用する", () => {
  const scenario = scenarioWithParty(
    ["tushan-xiaoyu", "metsa", "maple"],
    [{}, {}, { kibo: "mofline" }],
  );
  const main = scenario.members[0];
  const { actor } = main.character;
  const combat = new Combat(scenario);
  assert.equal(actor.baseAttack, 1797);
  assert.equal(actor.maxHp, 14892);
  assert.equal(actor.baseExStrength, 928);
  assert.equal(actor.bonuses?.exStrength, 1030);
  assert.equal(actor.bonuses?.exCriticalRate, 0.0825);
  assert.equal(actor.elementBonuses?.wind, 1.08);
  assert.equal(actor.actionBonuses?.星響スキル, 0.13);
  assert.equal(Math.round(combat.attackPower(actor) * 10), 30632);

  combat.buff({
    id: "攻撃力補正",
    target: actor.id,
    duration: 8,
    bonuses: { attackRate: 0.2, flatAttack: 80 },
  });
  assert.equal(Math.round(combat.attackPower(actor) * 10), 37558);

  const changed = scenarioWithParty(
    ["tushan-xiaoyu", "metsa", "maple"],
    [{ anima: "momohana-no-ofuda", equipment: "seigetsu-no-waon" }],
  ).members[0].character.actor;
  assert.equal(changed.baseAttack, 1592);
  assert.equal(changed.baseExStrength, 928);
  assert.equal(changed.bonuses?.exStrength, 640);
  assert.equal(changed.bonuses?.exCriticalRate, 0.1625);
  assert.equal(changed.actionBonuses?.星響スキル, 0.13);
});

test("ルビーナは寒悠悠とミィティから供給された火・雷の刻印を星極スキルで消費する", () => {
  const scenario = scenarioWithParty(["rubina", "han-youyou", "mitty"]);
  const result = simulate({
    ...scenario,
    enemy: { ...scenario.enemy, stance: undefined },
  });
  const ultimate = result.timeline.find(
    ({ memberId, category }) =>
      memberId === "rubina" && category === "星極スキル",
  );
  assert.ok(ultimate);
  assert.deepEqual(ultimate.marks, { fire: -1, lightning: -1 });
  const mittyOpening = result.timeline.filter(
    ({ actor, at }) => actor.id === "mitty" && at < ultimate.at,
  );
  assert.ok(mittyOpening.some(({ action }) => action === "招雷の矢"));
  for (const [id, element] of [
    ["han-youyou", "fire"],
    ["mitty", "lightning"],
  ] as const) {
    assert.ok(
      result.timeline.some(
        ({ actor, at, marks }) =>
          actor.id === id && at < ultimate.at && (marks[element] ?? 0) > 0,
      ),
    );
  }
  assert.ok(
    result.damageEvents.some(
      ({ actor, category }) => actor.id === "rubina" && category === "通常攻撃",
    ),
  );
});

const loadoutWithoutTriggerEffects = {
  anima: "itakunai",
  animaStage: 0,
  equipment: "jihi-no-hikari",
  equipmentAffixes: {},
} as const;

function supportWithKiboSkillAfter(member: Member, trigger: string): Member {
  return {
    ...member,
    ...loadoutWithoutTriggerEffects,
    character: {
      ...member.character,
      onEntry: undefined,
      onExit: undefined,
      wantsFieldTime: undefined,
      rotation: () => [],
    },
    kibo: {
      actor: member.kibo.actor,
      special: { ...member.kibo.special, chargeCost: 100 },
      skills: [
        {
          id: "skill",
          name: "キボスキル",
          cooldown: 30,
          hits: [{ at: 0.05, element: "wind", multiplier: 1 }],
          partyBuffsOnStart: () => [
            {
              id: "キボスキルの強化",
              duration: 10,
              bonuses: { attackRate: 0.2 },
            },
          ],
        },
      ],
      planSupport: (combat) => ({
        triggerSkill: combat.timeline.some(({ action }) => action === trigger),
      }),
    },
  };
}

test("ルビーナは星響から星極までつなぎ、そのあと星臨者がキボスキルを発動する", () => {
  const scenario = scenarioWithParty(["rubina", "starborn", "han-youyou"]);
  const [rubina, starborn] = scenario.members;
  const main: Member = {
    ...rubina,
    ...loadoutWithoutTriggerEffects,
    character: {
      ...rubina.character,
      onEntry: undefined,
      onBattleStart(combat, actor) {
        combat.gainFixedCharge(actor, 100);
        combat.gainMarks("fire", 2);
        combat.gainMarks("lightning", 1);
      },
    },
    kibo: {
      ...rubina.kibo,
      special: { ...rubina.kibo.special, chargeCost: 100 },
      skills: [],
    },
  };
  const support = supportWithKiboSkillAfter(starborn, "芸術の舞曲");
  const { timeline } = simulate({
    ...scenario,
    members: [main, support],
    duration: 8 * second,
    enemy: { ...scenario.enemy, stance: undefined },
  });
  const resonance = timeline.findIndex(({ action }) => action === "芸術の舞曲");
  const ultimate = timeline.findIndex(({ action }) => action === "封印解除！");
  const swap = timeline.findIndex(
    ({ memberId, action }) => memberId === "starborn" && action === "交代",
  );
  const skill = timeline.findIndex(({ actor }) => actor === support.kibo.actor);
  assert.ok(
    resonance >= 0 && resonance < ultimate && ultimate < swap && swap < skill,
  );
  assert.deepEqual(timeline[ultimate].marks, { fire: -1, lightning: -1 });
});

test("ペイペイは強化チャージ攻撃の4段目までつなぎ、そのあと星臨者がキボスキルを発動する", () => {
  const scenario = scenarioWithParty(["peipei", "starborn", "han-youyou"]);
  const [peipei, starborn] = scenario.members;
  const main = {
    ...peipei,
    kibo: {
      ...peipei.kibo,
      special: { ...peipei.kibo.special, chargeCost: 100 },
      skills: [],
    },
  };
  const support = supportWithKiboSkillAfter(starborn, "強化チャージ攻撃 1段目");
  const { timeline } = simulate({
    ...scenario,
    members: [main, support],
    duration: 11 * second,
    enemy: { ...scenario.enemy, stance: undefined },
  });
  const swap = timeline.findIndex(({ action }) => action === "交代");
  assert.ok(swap > 0);
  assert.deepEqual(
    timeline
      .slice(0, swap)
      .filter(({ category }) => category === "チャージ攻撃")
      .map(({ action }) => action),
    [1, 2, 3, 4].map((stage) => `強化チャージ攻撃 ${stage}段目`),
  );
  assert.ok(
    timeline.slice(swap + 1).some(({ actor }) => actor === support.kibo.actor),
  );
});

test("ルビーナは強化通常攻撃の12段目から火の刻印を補い、次の強化通常攻撃までつなぐ", () => {
  const scenario = scenarioWithParty(
    ["rubina", "katalua", "luruka"],
    [{}, { kibo: "karabird" }, { kibo: "dream-nine-tail" }],
  );
  const [main] = scenario.members;
  const members = scenario.members.map(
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
  const { timeline } = simulate({
    ...scenario,
    members,
    duration: 24 * second,
    enemy: { ...scenario.enemy, stance: undefined },
  });
  const actions = timeline.filter(
    ({ actor, action }) => actor === main.character.actor || action === "交代",
  );
  const enhanced = actions.filter(({ action }) => action === "強化通常攻撃");
  const lastShot = actions.indexOf(enhanced[11]);
  assert.ok(lastShot >= 0);
  assert.deepEqual(
    actions
      .slice(lastShot + 1, lastShot + 4)
      .map(({ action, marks }) => [action, marks.fire]),
    [
      ["チャージ攻撃", 1],
      ["芸術の舞曲", -1],
      ["強化通常攻撃", undefined],
    ],
  );
});

test("退場星閃の刻印がルビーナの登場星閃を満たせば追加の補給を挟まない", () => {
  const scenario = scenarioWithParty(
    ["rubina", "metsa", "mitty"],
    [{ kibo: "morphore" }, { kibo: "froglemi" }, { kibo: "froglemi" }],
  );
  const { timeline } = simulate({ ...scenario, duration: 10 * second });
  const exitIndex = timeline.findIndex(
    ({ memberId, action }) => memberId === "mitty" && action === "招雷の矢",
  );
  assert.ok(exitIndex > 0);
  const [swap, exit, entry] = timeline.slice(exitIndex - 1, exitIndex + 2);
  assert.equal(swap.action, "交代");
  assert.equal(swap.memberId, "rubina");
  assert.equal(swap.at, entry.at);
  const firstNormal = timeline
    .slice(exitIndex + 2)
    .find(
      ({ memberId, category }) =>
        memberId === "rubina" && category === "通常攻撃",
    );
  assert.equal(exit.marks.lightning, 1);
  assert.equal(entry.action, "刹那の灼熱");
  assert.equal(entry.marks.lightning, -1);
  assert.equal(firstNormal?.action, "強化通常攻撃");
});

test("ルルネフィで雷を補い、ルビーナが登場星閃で補弾して強化通常を始める", () => {
  const scenario = scenarioWithParty(
    ["rubina", "cathbelle", "starborn"],
    [{}, { kibo: "lulunefi" }, { kibo: "cloneck" }],
  );
  const { timeline } = simulate({ ...scenario, duration: 10 * second });
  const opening = timeline
    .filter(
      ({ memberId, action }) =>
        action === "ルルネフィの楽章" ||
        (memberId === "rubina" &&
          ["刹那の灼熱", "芸術の舞曲", "強化通常攻撃"].includes(action)),
    )
    .slice(0, 3);
  assert.deepEqual(
    opening.map(({ action, marks }) => [action, marks.lightning]),
    [
      ["ルルネフィの楽章", 1],
      ["刹那の灼熱", -1],
      ["強化通常攻撃", undefined],
    ],
  );
});

test("ルビーナは1凸で雷の刻印を消費すると強化通常攻撃の7段目から始める", () => {
  function openingHits(characterStage: number): number {
    const scenario = scenarioWithParty(
      ["rubina", "han-youyou", "mitty"],
      [{ characterStage }],
    );
    const [main] = scenario.members;
    const { actor } = main.character;
    const combat = new Combat(scenario);
    combat.gainMarks("lightning", 1);
    combat.switchTo(main);
    const [attack] = runDecision(rotationFor(combat, main));
    combat.perform(main, actor, runDecision(resolveActions(combat, attack)));
    return combat
      .result()
      .damageEvents.filter(
        (event) => event.actor === actor && event.category === "通常攻撃",
      ).length;
  }
  assert.equal(openingHits(0), 3);
  assert.equal(openingHits(1), 4);
});

test("星5の既定は0凸、星4の既定は6凸で、調律とキボを変更できる", () => {
  const ids = ["rubina", "han-youyou", "mitty"] as const;
  const defaults = scenarioWithParty(ids).members;
  const selected = scenarioWithParty(ids, [
    { kibo: "mofline" },
    { characterStage: 0 },
    { characterStage: 0 },
  ]).members;
  assert.equal(preset.members[2].characterStage, 6);
  assert.deepEqual(
    defaults.map(({ characterStage }) => characterStage),
    [0, 6, 6],
  );
  assert.deepEqual(
    defaults.map(({ kibo }) => kibo.actor.name),
    ["ドラグブレイズ", "夢華の九尾", "ルルネフィ"],
  );
  assert.equal(selected[0].kibo.actor.name, "モフリーネ");
  for (const index of [1, 2]) {
    assert.equal(selected[index].characterStage, 0);
    assert.equal(
      defaults[index].character.actor.baseAttack -
        selected[index].character.actor.baseAttack,
      40,
    );
  }
});

test("星5の3凸と5凸でキャラクター固有の調律ステータスが加算される", () => {
  const actorAt = (
    ids: Parameters<typeof scenarioWithParty>[0],
    slot: number,
    stage: number,
  ) =>
    scenarioWithParty(
      ids,
      ids.map((_, index) => (index === slot ? { characterStage: stage } : {})),
    ).members[slot].character.actor;
  const xiaoyuTeam = ["tushan-xiaoyu", "metsa", "lan-xiangzi"] as const;
  const rubinaTeam = ["rubina", "han-youyou", "mitty"] as const;

  const xiaoyu0 = actorAt(xiaoyuTeam, 0, 0);
  const xiaoyu5 = actorAt(xiaoyuTeam, 0, 5);
  assert.equal(
    (xiaoyu5.baseExStrength ?? 0) - (xiaoyu0.baseExStrength ?? 0),
    100,
  );
  assert.equal(
    xiaoyu5.elementBonuses?.wind,
    (xiaoyu0.elementBonuses?.wind ?? 0) + 0.08,
  );
  assert.equal(
    xiaoyu5.bonuses?.exCriticalRate,
    (xiaoyu0.bonuses?.exCriticalRate ?? 0) + 0.05,
  );

  const metsa2 = actorAt(xiaoyuTeam, 1, 2);
  const metsa3 = actorAt(xiaoyuTeam, 1, 3);
  const metsa5 = actorAt(xiaoyuTeam, 1, 5);
  assert.equal((metsa3.baseHp ?? 0) - (metsa2.baseHp ?? 0), 800);
  assert.equal((metsa5.baseHp ?? 0) - (metsa3.baseHp ?? 0), 800);
  assert.equal(
    metsa3.bonuses?.chargeRecovery,
    (metsa2.bonuses?.chargeRecovery ?? 0) + 0.05,
  );

  const lan0 = actorAt(xiaoyuTeam, 2, 0);
  const lan5 = actorAt(xiaoyuTeam, 2, 5);
  assert.equal(lan5.baseAttack - lan0.baseAttack, 50);
  assert.equal(
    Math.round(
      ((lan5.elementBonuses?.ice ?? 0) - (lan0.elementBonuses?.ice ?? 0)) * 100,
    ),
    16,
  );

  const rubina0 = actorAt(rubinaTeam, 0, 0);
  const rubina5 = actorAt(rubinaTeam, 0, 5);
  assert.equal(rubina5.baseAttack - rubina0.baseAttack, 100);
  assert.equal(
    rubina5.bonuses?.criticalDamageBonus,
    (rubina0.bonuses?.criticalDamageBonus ?? 0) + 0.08,
  );
  assert.equal(
    rubina5.bonuses?.defensePenetration,
    (rubina0.bonuses?.defensePenetration ?? 0) + 0.04,
  );
});

test("主力枠とサポート枠は対応するキャラクターだけ選べる", () => {
  assert.throws(
    () => scenarioWithParty(["mitty", "han-youyou", "maple"]),
    /主力キャラクター/,
  );
  assert.throws(
    () => scenarioWithParty(["rubina", "han-youyou", "tushan-xiaoyu"]),
    /サポートキャラクター/,
  );
});

test("初期編成の行動を60秒間再現する", () => {
  const result = simulate(preset);
  const timeline = result.timeline;
  const rotation = timeline.filter(
    ({ action, category }) =>
      action !== "ブレイク" && category !== "スターリンク攻撃",
  );
  assert.deepEqual(simulate(preset), result);
  assert.equal(timeline[0].actor.name, "メーツァ");
  assert.equal(timeline[0].at, 0);
  assert.ok(
    timeline.every((entry, index) => {
      return (
        entry.at < preset.duration &&
        (index === 0 || entry.at >= timeline[index - 1].at)
      );
    }),
  );
  assert.equal(
    timeline.reduce((total, entry) => total + entry.damage, 0),
    result.totalDamage,
  );
  const damageFromHits = result.damageEvents.reduce(
    (total, event) => total + event.damage,
    0,
  );
  assert.ok(Math.abs(damageFromHits - result.totalDamage) < 1e-6);
  assert.ok(
    result.damageEvents.some(
      ({ actor, category }) =>
        actor.name === "メイプル" && category === "ニャンニャンラッシュ",
    ),
  );
  assert.equal(result.damagePerSecond, result.totalDamage / 60);
  assert.ok(result.totalDamage > 0);

  const frogSpecial = timeline.find((entry) => entry.action === "暴風の音域");
  const frogSkill = timeline.find((entry) => entry.action === "旋風連射");
  assert.ok(frogSpecial && frogSkill);
  assert.equal(frogSpecial.damage, 0);
  assert.ok(frogSkill.at > frogSpecial.at && frogSkill.damage > 0);

  const mapleActions = rotation.filter(
    (entry) => entry.actor.name === "メイプル",
  );
  const firstResonance = mapleActions.findIndex(
    (entry) => entry.action === "キラキラ旋風 1段目",
  );
  assert.ok(firstResonance > 0);
  assert.deepEqual(
    mapleActions
      .slice(firstResonance - 1, firstResonance + 3)
      .map((entry) => entry.action),
    ["チャージ攻撃", "キラキラ旋風 1段目", "キラキラ旋風 2段目", "元気鼓舞"],
  );
  assert.equal(
    mapleActions[firstResonance + 1].at - mapleActions[firstResonance].at,
    100,
  );

  const mainActions = rotation.filter(
    (entry) => entry.actor.name === "塗山小玉",
  );
  const firstCharge = mainActions.find(
    (entry) => entry.action === "チャージ攻撃",
  );
  const firstKiboSpecial = timeline.find(
    (entry) => entry.action === "幻惑の風",
  );
  assert.ok(firstCharge && firstKiboSpecial);
  assert.equal(firstCharge.at - firstKiboSpecial.at, second);
  const opening = simulate({ ...preset, duration: firstCharge.at });
  const earlySpecial = opening.timeline.find(
    (entry) => entry.action === firstKiboSpecial.action,
  );
  assert.ok(earlySpecial && earlySpecial.damage > 0);
  assert.ok(earlySpecial.damage < firstKiboSpecial.damage);
  const firstEntry = mainActions.find((entry) => entry.action === "仙風御さん");
  const firstExit = timeline.find((entry) => entry.action === "元気鼓舞");
  assert.ok(firstEntry && firstExit);
  assert.equal(firstEntry.at, firstKiboSpecial.at);
  assert.ok(firstExit.at < firstCharge.at);
  assert.equal(firstExit.marks.light, 1);
  const lightSupply = timeline.find((entry) => entry.action === "もふもふ爆弾");
  assert.ok((lightSupply?.marks.light ?? 0) > 0);
  assert.deepEqual(
    mainActions
      .filter((entry) => entry.action === "チャージ攻撃")
      .slice(0, 3)
      .map((entry) => entry.marks.wind ?? 0),
    [0, 0, 2],
  );
  assert.ok(
    mainActions.some((entry) => entry.action === "通常攻撃（縁結び・3段）"),
  );
  for (const [index, entry] of mainActions.entries()) {
    if (entry.action === "強化特殊チャージ攻撃") {
      assert.ok(
        ["通常攻撃", "星響スキル", "星極スキル"].includes(
          mainActions[index - 1]?.category ?? "",
        ),
      );
    }
  }
  assert.ok(
    mainActions.some(
      (entry) => entry.action === "仙風御さん" && entry.damage > 0,
    ),
  );
  assert.ok(
    mainActions.some(
      (entry) => entry.action === "千重の花影" && entry.marks.light === -1,
    ),
  );
});

test("シナリオは主力に合うキボを既定にし、明示したキボを優先する", () => {
  const supports = ["cathbelle", "lan-xiangzi"] as const;
  for (const [main, cathbelleKibo, lanKibo] of [
    ["tushan-xiaoyu", "ルルネフィ", "黒白無安"],
    ["shalle", "トランゴ", "黒白無安"],
    ["rubina", "夢華の九尾", "クローネック"],
    ["peipei", "クローネック", "黒白無安"],
  ]) {
    const { members } = scenarioWithParty([main, ...supports]);
    assert.deepEqual(
      members.slice(1).map(({ kibo }) => kibo.actor.name),
      [cathbelleKibo, lanKibo],
    );
  }
  const { members } = scenarioWithParty(
    ["shalle", ...supports],
    [{}, { kibo: "lulunefi" }],
  );
  assert.equal(members[1].kibo.actor.name, "ルルネフィ");
  const chosen = scenarioWithParty(
    ["rubina", "katalua", "han-youyou"],
    [{}, { kibo: "dream-nine-tail" }, { kibo: "dream-nine-tail" }],
  ).members;
  assert.deepEqual(
    chosen.slice(1).map(({ kibo }) => kibo.actor.name),
    ["夢華の九尾", "夢華の九尾"],
  );
  const withHanYouyou = scenarioWithParty([
    "rubina",
    "cathbelle",
    "han-youyou",
  ]);
  assert.deepEqual(
    withHanYouyou.members.slice(1).map(({ kibo }) => kibo.actor.name),
    ["ラディーバ", "夢華の九尾"],
  );
  const withSecondPick = scenarioWithParty(
    ["shalle", "cathbelle", "starborn"],
    [{}, {}, { kibo: "trango" }],
  );
  assert.deepEqual(
    withSecondPick.members.slice(1).map(({ kibo }) => kibo.actor.name),
    ["黒白無安", "トランゴ"],
  );
});

test("ルルカは回復装備を使い、別の味方が着けていれば旅路の錬磨を使う", () => {
  const own = scenarioWithParty(["shalle", "luruka", "cathbelle"]).members[1];
  const shared = scenarioWithParty(["shalle", "luruka", "anais"]).members[1];
  const chosen = scenarioWithParty(
    ["shalle", "luruka", "anais"],
    [{}, { equipment: "suki-o-tsuku-kage" }],
  ).members[1];
  assert.equal(own.equipment, "jihi-no-hikari");
  assert.equal(shared.equipment, "tabiji-no-renma");
  assert.equal(chosen.equipment, "suki-o-tsuku-kage");
  const withAbby = scenarioWithParty(["peipei", "nono", "abby"]).members;
  assert.equal(withAbby[1].equipment, "hokosudaki");
  assert.equal(withAbby[2].equipment, "suki-o-tsuku-kage");
});

function mainUltimate(result: Result, scenario: Scenario) {
  const main = scenario.members.find((member) => member.isMain);
  const action = result.timeline.find(
    (entry) =>
      entry.actor === main?.character.actor && entry.category === "星極スキル",
  );
  assert.ok(action);
  return action;
}

test("メイプルが補った光の刻印を小玉がブレイク中に消費する", () => {
  const scenario = {
    ...scenarioWithParty(
      ["tushan-xiaoyu", "metsa", "maple"],
      [{}, {}, { kibo: "dream-nine-tail" }],
    ),
    duration: 240 * second,
    enemy: { ...preset.enemy, stance: { ...preset.enemy.stance, max: 11_750 } },
  };
  const result = simulate(scenario);
  const [{ start, end }] = result.breakWindows;
  const afterBreak = result.timeline.filter(
    ({ at }) => at >= start && at < end,
  );
  const switchToMain = result.timeline.findIndex(
    ({ at, memberId, action }) =>
      at >= start &&
      at < end &&
      memberId === "tushan-xiaoyu" &&
      action === "交代",
  );
  assert.ok(switchToMain >= 0);
  const followUp = result.timeline
    .slice(0, switchToMain)
    .findLast(
      ({ memberId, action }) =>
        memberId === "maple" && action === "キラキラ旋風 2段目",
    );
  assert.equal(followUp?.marks.light, 1);
  assert.ok(
    afterBreak.some(
      ({ memberId, marks }) =>
        memberId === "tushan-xiaoyu" && (marks.light ?? 0) < 0,
    ),
  );
  assert.ok(
    result.damageEvents.some(
      ({ actor, category, duringBreak }) =>
        actor === scenario.members[0].character.actor &&
        duringBreak &&
        (category === "星極スキル" || category === "強化特殊チャージ攻撃"),
    ),
  );
});

test("主力に必要な準備が残っていなければサポートの途中でも交代する", () => {
  const scenario = {
    ...scenarioWithParty(["tushan-xiaoyu", "metsa", "han-youyou"]),
    duration: 240 * second,
    enemy: { ...preset.enemy, stance: { ...preset.enemy.stance, max: 14_000 } },
  };
  const { timeline } = simulate(scenario);
  const down = timeline.findIndex(({ action }) => action === "ブレイク");
  const breaker = timeline[down]?.memberId;
  assert.ok(breaker && breaker !== "tushan-xiaoyu");
  assert.equal(
    timeline.slice(down + 1).find(({ action }) => action === "交代")?.memberId,
    "tushan-xiaoyu",
  );
});

test("ブレイクが近くてもルビーナは星極を温存しない", () => {
  const base = scenarioWithParty(["rubina", "mitty", "maple"]);
  const [rubina] = base.members;
  const { ultimate: skill } = rubina.character;
  assert.ok(skill);
  const main: Member = {
    ...rubina,
    character: {
      ...rubina.character,
      onEntry: undefined,
      onBattleStart(combat, actor) {
        combat.gainFixedCharge(actor, 100);
        combat.gainMarks("fire", 1);
        combat.perform(main, main.kibo.actor, {
          id: "reserved-break-hit",
          name: "体勢を削り切る予約済みの攻撃",
          hits: [
            { at: 0, element: "fire", multiplier: 1, breakMultiplier: 0.5 },
            { at: 3, element: "fire", multiplier: 1, breakMultiplier: 0.5 },
          ],
        });
      },
    },
    kibo: {
      ...rubina.kibo,
      actor: { ...rubina.kibo.actor, breakValue: 100 },
      special: { ...rubina.kibo.special, chargeCost: 1000 },
      skills: [],
    },
  };
  const scenario = {
    ...base,
    duration: 10 * second,
    members: [main],
    enemy: {
      ...base.enemy,
      stance: { ...preset.enemy.stance, max: 100, jointAttackPoints: [] },
    },
  };
  const start = new Combat(scenario);
  start.switchTo(main, { waitForEffects: false });
  assert.ok(start.ready(main.character.actor, skill));
  assert.ok(
    runDecision(shouldHoldForBreak(start, main.character.actor, skill)),
  );

  const result = simulate(scenario);
  const ultimate = mainUltimate(result, scenario);
  const breakIndex = result.timeline.findIndex(
    ({ action }) => action === "ブレイク",
  );
  assert.ok(breakIndex > result.timeline.indexOf(ultimate));
  assert.equal(ultimate.at, 0);
});

test("体勢を削り切る見込みが薄い敵では星極を通常どおり使う", () => {
  const scenario = scenarioWithParty(["rubina", "mitty", "maple"]);
  const toughEnemy = {
    ...scenario,
    enemy: {
      ...scenario.enemy,
      stance: { ...preset.enemy.stance, max: 1_000_000 },
    },
  };
  const result = simulate(toughEnemy);
  assert.deepEqual(result.breakWindows, []);
  assert.ok(mainUltimate(result, toughEnemy).damage > 0);
});

test("メーツァがブレイクを取ると小玉に戻し、星極と強化特殊チャージを重ねる", () => {
  const scenario = {
    ...scenarioWithParty(
      ["tushan-xiaoyu", "metsa", "han-youyou"],
      [{}, {}, { kibo: "mofline" }],
    ),
    enemy: { ...preset.enemy, stance: { ...preset.enemy.stance, max: 10_300 } },
  };
  const result = simulate(scenario);
  const breakIndex = result.timeline.findIndex(
    ({ action }) => action === "ブレイク",
  );
  const [{ start, end }] = result.breakWindows;
  const ultimate = mainUltimate(result, scenario);

  assert.equal(result.timeline[breakIndex]?.memberId, "metsa");
  const returnToMain = result.timeline
    .slice(breakIndex + 1)
    .find(({ action }) => action === "交代");
  assert.equal(returnToMain?.actor, ultimate.actor);
  assert.ok(ultimate.at >= start && ultimate.at < end);
  assert.ok(
    result.damageEvents.some(
      ({ actor, at, category, duringBreak }) =>
        actor === ultimate.actor &&
        at >= ultimate.at &&
        at < end &&
        duringBreak &&
        category === "強化特殊チャージ攻撃",
    ),
  );
});

test("4分戦は一度だけ開始し、ルビーナがブレイク前半に星極を使う", () => {
  const scenario = scenarioWithParty(["rubina", "han-youyou", "mitty"]);
  const [main, ...supports] = scenario.members;
  let starts = 0;
  const members = [
    {
      ...main,
      character: {
        ...main.character,
        onBattleStart(combat: Combat, actor: Actor) {
          starts += 1;
          main.character.onBattleStart?.(combat, actor);
        },
      },
    },
    ...supports,
  ];
  const input = { ...scenario, members, duration: 240 * second };
  const result = simulate(input);
  assert.equal(starts, 1);
  const ultimate = mainUltimate(result, input);
  const [{ start, end }] = result.breakWindows;
  assert.ok(ultimate.at >= start && ultimate.at < start + (end - start) / 2);
});

test("ブレイクで交代した小玉は星極が使えないときも再交代の前に攻撃する", () => {
  const base = scenarioWithParty(["tushan-xiaoyu", "metsa", "lan-xiangzi"]);
  const [xiaoyu, metsa, lan] = base.members;
  const main: Member = {
    ...xiaoyu,
    character: {
      ...xiaoyu.character,
      onBattleStart(combat, actor) {
        combat.buff({
          id: "縁結び",
          target: actor.id,
          duration: 6,
          bonuses: {},
        });
      },
    },
  };
  const breakAttack: Action = {
    id: "break-attack",
    name: "体勢を削り切る攻撃",
    cooldown: 10,
    hits: [{ at: 0.05, element: "wood", multiplier: 1, breakMultiplier: 2 }],
  };
  const supportBuff: Action = {
    id: "support-buff",
    name: "攻撃力上昇",
    cooldown: 10,
    partyBuffsOnStart: () => [
      { id: "攻撃力上昇", duration: 3, bonuses: { attackRate: 0.2 } },
    ],
  };
  const breaker: Member = {
    ...metsa,
    character: {
      ...metsa.character,
      actor: { ...metsa.character.actor, breakValue: 100 },
      onEntry: undefined,
      onExit: undefined,
      wantsFieldTime: (combat, { character: { actor } }) =>
        combat.ready(actor, breakAttack),
      rotation: (combat) => (combat.isEnemyBroken ? [] : [breakAttack]),
    },
  };
  const buffer: Member = {
    ...lan,
    kibo: {
      ...lan.kibo,
      special: { ...lan.kibo.special, chargeCost: 1000 },
      skills: [],
      planSupport: undefined,
    },
    character: {
      ...lan.character,
      onEntry: undefined,
      onExit: undefined,
      wantsFieldTime: undefined,
      rotation: (combat) =>
        combat.active === main && combat.isEnemyBroken ? [supportBuff] : [],
    },
  };
  const scenario = {
    ...base,
    members: [main, breaker, buffer],
    duration: 6 * second,
    enemy: {
      ...base.enemy,
      stance: { ...preset.enemy.stance, max: 100, jointAttackPoints: [] },
    },
  };
  const { timeline } = simulate(scenario);
  const breakIndex = timeline.findIndex(({ action }) => action === "ブレイク");
  assert.equal(timeline[breakIndex]?.memberId, "metsa");
  const duringBreak = timeline.slice(breakIndex + 1);
  const firstSwitch = duringBreak.findIndex(({ action }) => action === "交代");
  const secondSwitch = duringBreak.findIndex(
    ({ action }, index) => index > firstSwitch && action === "交代",
  );
  assert.equal(duringBreak[firstSwitch]?.memberId, "tushan-xiaoyu");
  assert.ok(secondSwitch > firstSwitch);
  const mainActions = duringBreak
    .slice(firstSwitch + 1, secondSwitch)
    .filter(({ actor }) => actor === scenario.members[0].character.actor);
  assert.ok(
    mainActions.some(
      ({ category, damage }) => category === "星響スキル" && damage > 0,
    ),
  );
  assert.ok(mainActions.every(({ category }) => category !== "星極スキル"));
});

test("支援は主力に足りない刻印を補い、他の効果を持つ技も使う", () => {
  const attack: Action = {
    id: "attack",
    name: "主力の攻撃",
    cooldown: 10,
    hits: [{ at: 0.2, element: "wind", multiplier: 1, consumes: { wind: 1 } }],
  };
  const supply: Action = {
    id: "supply",
    name: "補給",
    grantsMarks: { wind: 1 },
  };
  const followUp: Action = {
    id: "follow-up",
    name: "支援の攻撃",
    grantsMarks: { wind: 1 },
    hits: [{ at: 0.1, element: "wind", multiplier: 1 }],
  };
  const [base, support] = preset.members;
  const main: Member = {
    ...base,
    kibo: {
      ...base.kibo,
      special: { ...base.kibo.special, chargeCost: 100 },
      skills: [],
    },
    character: {
      actor,
      elements: ["wind"],
      normalAttack: attack,
      rotation: () => [attack],
    },
  };
  const supporter: Member = {
    ...support,
    kibo: {
      ...support.kibo,
      special: { ...support.kibo.special, chargeCost: 100 },
      skills: [],
    },
    character: {
      actor: { ...actor, id: "support" },
      elements: ["wind"],
      normalAttack: followUp,
      rotation: () => [
        supply,
        { ...supply, id: "extra", name: "追加の補給" },
        followUp,
      ],
    },
  };
  const { timeline } = simulate({
    ...preset,
    duration: second,
    members: [main, supporter],
  });
  assert.deepEqual(
    timeline.map(({ action }) => action),
    ["出場", "補給", "支援の攻撃", "交代", "主力の攻撃"],
  );
  assert.equal(timeline.at(-1)?.marks.wind, -1);

  const provisionedMain: Member = {
    ...main,
    character: {
      ...main.character,
      onEntry: { ...attack, id: "entry", name: "主力の登場技" },
    },
    kibo: {
      ...main.kibo,
      special: {
        ...supply,
        name: "主力のキボ特殊",
        grantsMarks: { wind: 2 },
        cooldown: 10,
      },
    },
  };
  const { timeline: withKibo } = simulate({
    ...preset,
    duration: 2 * second,
    members: [provisionedMain, supporter],
  });
  assert.deepEqual(
    withKibo.map(({ action }) => action),
    ["出場", "主力の登場技", "主力のキボ特殊", "主力の攻撃"],
  );
  assert.equal(withKibo[1]?.marks.wind, -1);
  assert.equal(withKibo.at(-1)?.marks.wind, -1);
});

test("攻撃の命中に間に合う支援効果を先に適用する", () => {
  const attack: Action = {
    id: "attack",
    name: "サポートの攻撃",
    cooldown: 10,
    hits: [{ at: 0.25, element: "wind", multiplier: 1 }],
  };
  const applyDebuff: Action = {
    id: "debuff",
    name: "防御力低下",
    cooldown: 10,
    hits: [
      {
        at: 0.1,
        element: "wind",
        multiplier: 0,
        partyBuff: {
          id: "debuff",
          duration: 5,
          bonuses: { defenseReduction: 0.2 },
        },
      },
    ],
  };
  const [base, attacker, supplier] = preset.members;
  const members = [base, attacker, supplier].map((member, index): Member => {
    const action = [{ ...attack, name: "主力の攻撃" }, attack, applyDebuff][
      index
    ];
    const actor: Actor = {
      id: member.character.actor.id,
      name: member.character.actor.name,
      level: 100,
      baseAttack: 100,
    };
    return {
      ...member,
      character: {
        actor,
        elements: ["wind"],
        normalAttack: action,
        rotation: (combat) => (combat.ready(actor, action) ? [action] : []),
        wantsFieldTime: (combat) => combat.ready(actor, action),
      },
      kibo: {
        actor: member.kibo.actor,
        special: { ...member.kibo.special, chargeCost: 100 },
        skills: [],
      },
    };
  });
  const { damageEvents, timeline } = simulate({
    ...preset,
    members,
    duration: second,
    enemy: { level: 100, defense: 100 },
  });
  const debuff = timeline.findIndex(
    ({ action }) => action === applyDebuff.name,
  );
  const attackIndex = timeline.findIndex(
    ({ action }) => action === attack.name,
  );
  const hit = damageEvents.find(
    ({ actor }) => actor === members[1].character.actor,
  );
  assert.ok(debuff >= 0 && debuff < attackIndex);
  assert.equal(hit?.calculation.bonuses.defenseReduction, 0.2);
});

test("強化チャージは5つの判定時刻で命中し、風刻印は増えない", () => {
  const scenario = { ...preset, members: [preset.members[0]] };
  const attack = simulate(scenario).timeline.find(
    (entry) => entry.action === "強化チャージ攻撃",
  );
  assert.ok(attack);
  assert.equal(attack.marks.wind ?? 0, 0);
  const damageAt = (frame: number) => {
    const duration = attack.at + Math.round((frame * 1_000) / 60);
    return simulate({ ...scenario, duration }).timeline.find(
      (entry) => entry.at === attack.at && entry.action === attack.action,
    )?.damage;
  };

  let previousDamage = 0;
  for (const frame of [20, 31, 36, 41, 46]) {
    assert.equal(damageAt(frame - 1), previousDamage);
    const damage = damageAt(frame);
    assert.ok(damage !== undefined && damage > previousDamage);
    previousDamage = damage;
  }
  assert.equal(previousDamage, attack.damage);
});

test("通常時の5段目で風を獲得し、縁結び中の通常3段で花舞を得る", () => {
  const [main] = preset.members;
  const { actor, normalAttack } = main.character;
  const combat = new Combat({ ...preset, members: [main] });
  combat.switchTo(main);
  combat.perform(
    main,
    actor,
    runDecision(resolveActions(combat, normalAttack)),
  );
  assert.equal(combat.countMarks("wind"), 1);
  assert.ok(combat.hasBuff("花舞", actor.id));

  combat.buff({ id: "縁結び", target: actor.id, duration: 10 });
  combat.perform(
    main,
    actor,
    runDecision(resolveActions(combat, normalAttack)),
  );
  assert.equal(combat.countMarks("wind"), 1);
  assert.ok(
    combat.timeline.some(
      (entry) => entry.action === "通常攻撃（縁結び・3段）" && entry.damage > 0,
    ),
  );
});

test("縁結び中の通常攻撃は前段の命中を残して次の段へ進む", () => {
  const [main] = preset.members;
  const { actor, normalAttack } = main.character;
  const damageAt = (duration: number) => {
    const combat = new Combat({ ...preset, members: [main], duration });
    combat.switchTo(main);
    combat.buff({ id: "縁結び", target: actor.id, duration: 10 });
    combat.perform(
      main,
      actor,
      runDecision(resolveActions(combat, normalAttack)),
    );
    return combat
      .result()
      .damageEvents.filter((event) => event.category === "通常攻撃")
      .map((event) => event.at);
  };
  assert.deepEqual(damageAt(2_000).slice(-4), [1_827, 1_910, 1_917, 2_000]);
  assert.deepEqual(damageAt(2_083).slice(-4), [1_910, 1_917, 2_000, 2_083]);
});

test("小玉の通常時の3・4段の合算は4段目開始の12フレーム後に計上する", () => {
  const [main] = preset.members;
  const { actor, normalAttack } = main.character;
  const damageAt = (duration: number) => {
    const combat = new Combat({ ...preset, members: [main], duration });
    combat.switchTo(main);
    combat.perform(
      main,
      actor,
      runDecision(resolveActions(combat, normalAttack)),
    );
    const attack = combat.timeline.find(
      (entry) => entry.action === "通常攻撃（5段）",
    );
    assert.ok(attack);
    return attack.damage;
  };

  const damageBefore = damageAt(1_991);
  assert.ok(damageBefore > 0);
  assert.ok(damageAt(1_992) > damageBefore);
});

test("星響中に縁結びが切れると通常の特殊チャージへ派生する", () => {
  const [main] = preset.members;
  const { actor } = main.character;
  const combat = new Combat({ ...preset, members: [main] });
  combat.switchTo(main);
  combat.buff({ id: "縁結び", target: actor.id, duration: 0.5 });
  combat.gainMarks("wind", 1);
  for (const action of runDecision(rotationFor(combat, main))) {
    combat.perform(main, actor, runDecision(resolveActions(combat, action)));
  }

  const followUp = combat.timeline
    .filter((entry) => entry.actor === actor)
    .at(-1);
  assert.equal(followUp?.action, "特殊チャージ攻撃");
  assert.equal(followUp.marks.wind, -1);
  assert.equal(combat.resource("縁結び値"), 40);
});

test("長押し連携は途中で縁結びが切れても強化特殊チャージまで続く", () => {
  const [main] = preset.members;
  const { actor } = main.character;
  const combat = new Combat({ ...preset, members: [main] });
  combat.switchTo(main);
  combat.buff({ id: "縁結び", target: actor.id, duration: 10 });
  const [resonance] = runDecision(rotationFor(combat, main));
  combat.perform(main, actor, runDecision(resolveActions(combat, resonance)));

  combat.buff({ id: "縁結び", target: actor.id, duration: 2 });
  combat.gainMarks("wind", 1);
  const start = combat.timeline.length;
  for (const action of runDecision(rotationFor(combat, main))) {
    combat.perform(main, actor, runDecision(resolveActions(combat, action)));
  }
  assert.equal(combat.hasBuff("縁結び", actor.id), false);
  assert.equal(combat.resource("縁結び値"), 0);

  const [next] = runDecision(rotationFor(combat, main));
  combat.perform(main, actor, runDecision(resolveActions(combat, next)));

  const actions = combat.timeline
    .slice(start)
    .filter((entry) => entry.actor === actor);
  assert.deepEqual(
    actions.map((entry) => entry.action),
    ["通常攻撃（縁結び・3段）", "強化特殊チャージ攻撃", "チャージ攻撃"],
  );
  assert.ok(actions[1].at > actions[0].at + 2 * second);
  assert.equal(actions[1].marks.wind, -1);
});

test("6凸の小玉は特殊チャージで風の刻印を2つ消費したときだけ1つ得る", () => {
  const scenario = scenarioWithParty(
    ["tushan-xiaoyu", "metsa", "maple"],
    [{ characterStage: 6 }],
  );
  const [main] = scenario.members;
  const { actor } = main.character;
  function attack(windMarks: number) {
    const combat = new Combat(scenario);
    combat.switchTo(main);
    combat.gainMarks("wind", windMarks);
    combat.buff({ id: "縁結び", target: actor.id, duration: 10 });
    const damageEvents = combat.result().damageEvents.length;
    const [, followUp] = runDecision(rotationFor(combat, main));
    combat.perform(main, actor, runDecision(resolveActions(combat, followUp)));
    const exDamage = combat
      .result()
      .damageEvents.slice(damageEvents)
      .find(
        (event) =>
          event.actor === actor && event.category === "風属性EXダメージ",
      );
    assert.ok(exDamage);
    return { wind: combat.countMarks("wind"), damage: exDamage.damage };
  }
  const single = attack(1);
  const double = attack(2);
  assert.equal(single.wind, 0);
  assert.equal(double.wind, 1);
  assert.equal(double.damage, 2 * single.damage);
});

test("メーツァの星響は最初の命中より前に風の刻印を付与する", () => {
  const [, metsa] = preset.members;
  const { actor } = metsa.character;
  const combat = new Combat({ ...preset, duration: 1 });
  combat.switchTo(metsa);
  const [action] = runDecision(rotationFor(combat, metsa));
  combat.perform(metsa, actor, runDecision(resolveActions(combat, action)));
  assert.equal(combat.countMarks("wind"), 1);
  assert.equal(combat.result().totalDamage, 0);

  const [resonance, charge] = simulate(preset).timeline.filter(
    (entry) => entry.actor === actor && entry.category,
  );
  assert.equal(resonance.action, "疾る若葉");
  assert.equal(charge.action, "チャージ攻撃");
  assert.equal(charge.at - resonance.at, 1_158);
});

test("2凸のメーツァは星響で星極がたまれば星極から短縮チャージ攻撃につなぐ", () => {
  const scenario = scenarioWithParty(
    ["tushan-xiaoyu", "metsa", "maple"],
    [{}, { characterStage: 2 }],
  );
  const [, metsa] = scenario.members;
  const { actor } = metsa.character;
  const combat = new Combat(scenario);
  combat.switchTo(metsa);
  combat.gainFixedCharge(actor, 99);
  for (const action of runDecision(rotationFor(combat, metsa)))
    combat.perform(metsa, actor, runDecision(resolveActions(combat, action)));

  const result = combat.result();
  const [resonance, ultimate, charge] = result.timeline.filter(
    (entry) => entry.actor === actor && entry.category,
  );
  assert.equal(resonance.action, "疾る若葉");
  assert.equal(ultimate.action, "翠緑の祈り");
  assert.equal(charge.action, "チャージ攻撃");
  const firstChargeHit = result.damageEvents.find(
    (event) => event.actor === actor && event.category === "チャージ攻撃",
  );
  assert.equal(firstChargeHit?.at, charge.at + Math.round((17 * second) / 60));
  assert.ok(combat.hasBuff("ガーデンの風"));
});

test("暴風の音域は発動時に刻印を付けて星極チャージを5回回復する", () => {
  const [main, metsa] = preset.members;
  const recipient = {
    ...main.character.actor,
    chargePerSecond: undefined,
    bonuses: undefined,
  };
  const scenario = {
    ...preset,
    windCharge: { ...preset.windCharge, held: 0 },
    members: [
      { ...main, character: { ...main.character, actor: recipient } },
      metsa,
    ],
  };
  const wait: Action = { id: "wait", name: "待機" };
  const combatAt = (duration: number) => {
    const combat = new Combat({ ...scenario, duration });
    combat.switchTo(metsa);
    combat.perform(metsa, metsa.kibo.actor, metsa.kibo.special);
    combat.perform(metsa, metsa.character.actor, {
      ...wait,
      effectDuration: (duration - combat.time) / second,
    });
    return combat;
  };
  const canSpendAt = (duration: number, chargeCost: number) =>
    combatAt(duration).ready(recipient, { ...wait, chargeCost });

  assert.equal(combatAt(1).countMarks("wind"), 1);
  for (let tick = 1; tick <= 5; tick += 1) {
    const at = 233 + (tick - 1) * second;
    const charge = tick * 1.6 - 0.001;
    assert.equal(canSpendAt(at - 1, charge), false);
    assert.ok(canSpendAt(at, charge));
  }
  assert.equal(canSpendAt(5 * second + 233, 8.01), false);
});

test("フログレーミの通常キボスキルは2秒の共通クールタイムを使う", () => {
  const [, metsa] = preset.members;
  const { actor, normalAttack } = metsa.character;
  const combat = new Combat(preset);
  combat.switchTo(metsa);
  for (let attack = 0; attack < 8; attack += 1)
    combat.perform(
      metsa,
      actor,
      runDecision(resolveActions(combat, normalAttack)),
    );

  const skills = combat.timeline.filter(
    (entry) => entry.actor === metsa.kibo.actor,
  );
  assert.deepEqual(
    skills.map((entry) => entry.action),
    ["旋風連射", "召雷"],
  );
  const interval = skills[1].at - skills[0].at;
  assert.ok(interval >= 2 * second && interval < 2 * second + skills[0].at);
});

test("蘭香子とルルカのキボ特殊から星響への間隔を組み合わせごとに適用する", () => {
  for (const [firstSupport, otherSupport, kibo, delay] of [
    ["lan-xiangzi", "luruka", "dream-nine-tail", 333],
    ["luruka", "lan-xiangzi", "dream-nine-tail", 200],
    ["luruka", "lan-xiangzi", "dying-light-starmie", 1000],
    ["lan-xiangzi", "luruka", "black-white-wuan", 1000],
  ] as const) {
    const scenario = scenarioWithParty(
      ["rubina", firstSupport, otherSupport],
      [{}, { kibo }],
    );
    const [, member] = scenario.members;
    const combat = new Combat({ ...scenario, duration: 2 * second });
    combat.switchTo(member);
    const [next] = runDecision(rotationFor(combat, member));
    assert.ok(
      next && typeof next !== "function" && next.category === "星響スキル",
    );
    const specialAt = combat.time;
    const resumeAt = combat.startKiboSpecial(member, next);
    assert.equal(resumeAt - specialAt, delay);
    while (combat.time < resumeAt) combat.wait(resumeAt);
    assert.ok(combat.inputReady(next));
    combat.startAction(member, next);
    const special = combat.timeline.find(
      (entry) => entry.action === member.kibo.special.name,
    );
    const resonance = combat.timeline.find(
      (entry) =>
        entry.actor === member.character.actor &&
        entry.category === "星響スキル",
    );
    assert.ok(special && resonance);
    assert.equal(resonance.at - special.at, delay);
  }
});

test("夢華の九尾から星響を先行入力できる間も、他の入力は1秒まで待つ", () => {
  const scenario = scenarioWithParty(
    ["rubina", "lan-xiangzi", "luruka"],
    [{}, { kibo: "dream-nine-tail" }],
  );
  const [, lan] = scenario.members;
  const combat = new Combat(scenario);
  combat.switchTo(lan);
  combat.perform(lan, lan.kibo.actor, lan.kibo.special, {
    id: "resonance",
    name: "幽寒柩",
    category: "星響スキル",
  });
  assert.equal(combat.inputReady({ category: "星響スキル" }), true);
  for (const category of ["星極スキル", "通常攻撃", "チャージ攻撃"] as const)
    assert.equal(combat.inputReady({ category }), false);
  assert.equal(combat.inputReady(), false);
  while (combat.time < second) combat.wait(second);
  assert.equal(combat.inputReady(), true);
});

test("キボ特殊スキルの後に使用可能になった支援の星響を使う", () => {
  const scenario = scenarioWithParty(
    ["tushan-xiaoyu", "lan-xiangzi", "metsa"],
    [{}, { kibo: "froglemi" }],
  );
  const actions = simulate(scenario).timeline.filter(
    (entry) => entry.memberId === "lan-xiangzi" && entry.category,
  );
  const [, secondSpecial] = actions.filter(
    (entry) => entry.action === "暴風の音域",
  );
  assert.ok(secondSpecial);
  const next = actions[actions.indexOf(secondSpecial) + 1];
  assert.equal(next?.action, "幽寒柩");
  assert.equal(next.at - secondSpecial.at, second);
});

test("同じサポートキャラクターを2枠に編成できない", () => {
  assert.throws(
    () =>
      simulate(
        scenarioWithParty(["tushan-xiaoyu", "lan-xiangzi", "lan-xiangzi"]),
      ),
    /同じキャラクターを編成できません/,
  );
});

test("2体のフログレーミが個別にスキルを使い、同名のチームバフを更新する", () => {
  const scenario = scenarioWithParty(
    ["tushan-xiaoyu", "metsa", "lan-xiangzi"],
    [{}, { kibo: "froglemi" }, { kibo: "froglemi" }],
  );
  const [main, metsa, lanXiangzi] = scenario.members;

  function fight(metsaUsesSpecial: boolean) {
    const combat = new Combat(scenario);
    for (const member of [metsa, lanXiangzi]) {
      const { character, kibo } = member;
      combat.switchTo(member);
      if (member === lanXiangzi || metsaUsesSpecial)
        combat.perform(member, kibo.actor, kibo.special);
      combat.perform(
        member,
        character.actor,
        runDecision(resolveActions(combat, character.normalAttack)),
      );
      if (member === metsa) {
        assert.equal(combat.canTriggerKiboSkill(metsa), false);
        assert.ok(combat.canTriggerKiboSkill(lanXiangzi));
      }
    }
    combat.switchTo(main);
    combat.gainMarks("fire", 1);
    combat.perform(main, main.character.actor, {
      id: "attack",
      name: "攻撃",
      hits: [{ at: 0, element: "fire", multiplier: 1, consumes: { fire: 1 } }],
    });
    return combat.result().timeline;
  }

  const timeline = fight(true);
  for (const name of ["暴風の音域", "旋風連射"]) {
    const skills = timeline.filter((entry) => entry.action === name);
    assert.deepEqual(
      skills.map((entry) => entry.memberId),
      ["metsa", "lan-xiangzi"],
    );
  }
  const damage = timeline.find((entry) => entry.action === "攻撃")?.damage;
  assert.ok(damage);
  assert.equal(
    damage,
    fight(false).find((entry) => entry.action === "攻撃")?.damage,
  );
});

test("星極チャージが不足している蘭香子は通常攻撃4段と星閃で木棺を強化する", () => {
  const scenario = scenarioWithParty(["tushan-xiaoyu", "lan-xiangzi", "maple"]);
  const [main, lanXiangzi] = scenario.members;
  const combat = new Combat(scenario);
  combat.switchTo(lanXiangzi);
  for (const action of runDecision(rotationFor(combat, lanXiangzi)))
    combat.perform(
      lanXiangzi,
      lanXiangzi.character.actor,
      runDecision(resolveActions(combat, action)),
    );
  combat.switchTo(main);

  const actions = combat.timeline.filter(
    (entry) => entry.actor.name === "蘭香子",
  );
  assert.deepEqual(
    actions.map((entry) => entry.action),
    [
      "出場",
      "幽寒柩",
      "湮魂 1段目",
      "湮魂 2段目",
      "湮魂 3段目",
      "湮魂 4段目",
      "護影の札",
    ],
  );
  const coffin = actions[1];
  const damageOnSwitch = coffin.damage;
  combat.perform(main, main.character.actor, {
    id: "wait",
    name: "待機",
    effectDuration: 13 - combat.time / second,
  });
  assert.ok(coffin.damage > damageOnSwitch);
  assert.equal(combat.countMarks("ice"), 4);
  assert.ok(combat.hasBuff("dream"));

  combat.perform(main, main.character.actor, {
    id: "wait",
    name: "待機",
    effectDuration: 6,
  });
  const damageAfterExpiry = coffin.damage;
  combat.perform(main, main.character.actor, {
    id: "wait",
    name: "待機",
    effectDuration: 5,
  });
  assert.equal(combat.countMarks("ice"), 5);
  assert.equal(coffin.damage, damageAfterExpiry);
});

test("4凸の蘭香子は氷の刻印を2つ得てから退場星閃で木棺を第三形態にする", () => {
  const scenario = scenarioWithParty(
    ["tushan-xiaoyu", "lan-xiangzi", "maple"],
    [{}, { characterStage: 4 }],
  );
  const [main, lan] = scenario.members;
  const { actor } = lan.character;
  const combat = new Combat(scenario);
  combat.switchTo(lan);
  for (const action of runDecision(rotationFor(combat, lan)))
    combat.perform(lan, actor, runDecision(resolveActions(combat, action)));
  assert.equal(combat.countMarks("ice"), 2);
  combat.switchTo(main);
  assert.deepEqual(
    combat.timeline
      .filter((entry) => entry.actor === actor && entry.category)
      .map((entry) => entry.action),
    ["幽寒柩", "護影の札"],
  );
  combat.perform(main, main.character.actor, {
    id: "wait",
    name: "待機",
    effectDuration: 4,
  });
  assert.equal(combat.countMarks("ice"), 4);
});

test("星響の命中で星極チャージが満タンになった蘭香子は続けて星極を使う", () => {
  const scenario = scenarioWithParty(["tushan-xiaoyu", "lan-xiangzi", "maple"]);
  const [, lanXiangzi] = scenario.members;
  const { actor } = lanXiangzi.character;
  const combat = new Combat(scenario);
  combat.switchTo(lanXiangzi);
  combat.gainFixedCharge(actor, 99);
  for (const action of runDecision(rotationFor(combat, lanXiangzi)))
    combat.perform(
      lanXiangzi,
      actor,
      runDecision(resolveActions(combat, action)),
    );

  const actions = combat.timeline.filter(
    (entry) => entry.actor === actor && entry.category,
  );
  assert.deepEqual(
    actions.map((entry) => entry.action),
    ["幽寒柩", "深窟の幽蘭"],
  );
  assert.equal(actions[1].marks.dark, 2);
  assert.ok(actions[1].damage > 0);
  assert.ok(combat.hasBuff("深窟の幽蘭"));
  assert.ok(combat.hasBuff("hajin-no-yushi"));
});

test("光の刻印の追撃は5秒経過後の命中で1回発動する", () => {
  const [, metsa] = preset.members;
  const member: Member = {
    ...metsa,
    isMain: true,
    character: {
      ...metsa.character,
      actor: { ...metsa.character.actor, chargePerSecond: undefined },
    },
    kibo: { ...metsa.kibo, skills: [] },
  };
  const scenario = { ...preset, members: [member] };
  const attack: Action = {
    id: "attack",
    name: "攻撃",
    hits: [0, 4.999, 5, 5, 9.999, 10].map((at) => ({
      at,
      element: "light",
      multiplier: 0,
    })),
  };
  const damageAt = (duration: number) => {
    const combat = new Combat({ ...scenario, duration });
    combat.switchTo(member);
    combat.gainMarks("light", 1);
    combat.perform(member, member.character.actor, attack);
    return combat.result().totalDamage;
  };

  const proc = damageAt(5 * second);
  assert.ok(proc > 0);
  assert.equal(damageAt(5 * second - 1), 0);
  assert.equal(damageAt(10 * second - 1), proc);
  assert.equal(damageAt(10 * second), proc * 2);

  const idle = new Combat(scenario);
  idle.gainMarks("light", 1);
  idle.wait();
  assert.equal(idle.time, scenario.duration);
});

test("メーツァの種は回収時に星極チャージと慈悲の光を付与する", () => {
  const [main, template] = preset.members;
  const recipient = {
    ...main.character.actor,
    chargePerSecond: undefined,
    bonuses: { chargeRecovery: 0.5 },
  };
  const actor = {
    ...template.character.actor,
    bonuses: { ...template.character.actor.bonuses, chargeRecovery: -1 },
  };
  const metsa = {
    ...template,
    character: { ...template.character, actor },
  };
  const combat = new Combat({
    ...preset,
    windCharge: { ...preset.windCharge, held: 0 },
    members: [
      { ...main, character: { ...main.character, actor: recipient } },
      metsa,
    ],
  });
  const canSpend = (chargeCost: number) =>
    combat.ready(recipient, {
      id: "charge-probe",
      name: "星極スキル",
      chargeCost,
    });

  combat.switchTo(metsa);
  combat.gainFixedCharge(actor, 100);
  const [ultimate, resonance, charge] = runDecision(rotationFor(combat, metsa));
  combat.perform(metsa, actor, runDecision(resolveActions(combat, ultimate)));
  combat.perform(metsa, actor, runDecision(resolveActions(combat, resonance)));
  assert.equal(canSpend(1), false);

  combat.perform(metsa, actor, runDecision(resolveActions(combat, charge)));
  assert.ok(canSpend(7));
  assert.equal(canSpend(7.01), false);

  const wait: Action = { id: "wait", name: "待機", effectDuration: 29.999 };
  combat.perform(metsa, actor, wait);
  assert.ok(combat.hasBuff("jihi-no-hikari", recipient.id));
  combat.perform(metsa, actor, { ...wait, effectDuration: 0.001 });
  assert.equal(combat.hasBuff("jihi-no-hikari", recipient.id), false);
});

test("小玉の星極は終盤の判定を残して強化特殊チャージへ派生する", () => {
  const [main] = preset.members;
  const member: Member = {
    ...main,
    kibo: { ...main.kibo, special: { ...main.kibo.special, chargeCost: 100 } },
    character: {
      ...main.character,
      onEntry: {
        id: "entry",
        name: "準備",
        onStart: (combat, actor) => {
          combat.gainCharge(actor, 100);
          combat.gainMarks("wind", 4);
        },
      },
    },
  };
  const timelineAt = (duration: number) =>
    simulate({ ...preset, members: [member], duration }).timeline;

  const timeline = timelineAt(preset.duration);
  const ultimate = timeline.find((entry) => entry.action === "俗世の縁");
  const followUp = timeline.find(
    (entry) => entry.action === "強化特殊チャージ攻撃",
  );
  assert.ok(ultimate && followUp);
  assert.ok(main.character.ultimate);
  const clockPause = main.character.ultimate.battleClockPause * second;
  const lastHitAt = ultimate.at + Math.round((284 * second) / 60) - clockPause;
  assert.equal(followUp.at - ultimate.at, 3_623 - clockPause);
  assert.ok(followUp.at < lastHitAt);
  assert.equal(ultimate.marks.wind, -3);
  assert.equal(followUp.marks.wind, -1);

  const damageAt = (duration: number) =>
    timelineAt(duration).find((entry) => entry.action === ultimate.action)
      ?.damage ?? 0;
  assert.ok(damageAt(lastHitAt) > damageAt(lastHitAt - 1));
  assert.equal(damageAt(lastHitAt), ultimate.damage);
});

const actor: Actor = {
  id: "main",
  name: "主力",
  level: 100,
  baseAttack: 1_000,
};

test("先に出した技でブレイクが間に合うときは派生の命中をブレイクに重ねる", () => {
  const attacker = { ...actor, breakValue: 100 };
  const opener: Action = {
    id: "opener",
    name: "始動技",
    cooldown: 10,
    hits: [
      { at: 0.1, element: "wind", multiplier: 1, breakMultiplier: 0.9 },
      { at: 0.8, element: "wind", multiplier: 1, breakMultiplier: 0.1 },
    ],
  };
  const followUp: Action = {
    id: "charged-follow-up",
    name: "特殊チャージ攻撃",
    category: "チャージ攻撃",
    holdForBreak: true,
    hits: [{ at: 0.05, element: "wind", multiplier: 1 }],
  };
  const base = preset.members[0];
  const scenario: Scenario = {
    ...preset,
    duration: 2 * second,
    enemy: {
      ...preset.enemy,
      stance: { ...preset.enemy.stance, max: 100, jointAttackPoints: [] },
    },
    members: [
      {
        ...base,
        character: {
          actor: attacker,
          elements: ["wind"],
          normalAttack: opener,
          rotation: (combat) =>
            combat.ready(attacker, opener) ? [opener, followUp] : [],
        },
        kibo: {
          ...base.kibo,
          special: { ...base.kibo.special, chargeCost: 100 },
          skills: [],
        },
      },
    ],
  };
  const result = simulate(scenario);
  const [{ start }] = result.breakWindows;
  const chargedHit = result.damageEvents.find(
    ({ category }) => category === followUp.name,
  );
  assert.equal(start, 800);
  assert.equal(chargedHit?.duringBreak, true);
});

test("次の入力によって行動開始を早め、先に出した技の命中と終了効果を保つ", () => {
  const attack: Action = {
    id: "charged",
    name: "攻撃",
    category: "チャージ攻撃",
    cooldown: 10,
    hits: [1.8, 0.3].map((at) => ({ at, element: "wind", multiplier: 1 })),
    onStart: (combat, actor) =>
      combat.buff({ id: "試算効果", target: actor.id, duration: 0.3504 }),
    onEnd: (combat, actor) => combat.fixedDamage(actor, 1, "終了効果"),
  };
  for (const [timing, at, lastHitAt] of [
    [{ category: "星響スキル" }, 400, 1_800],
    [{ category: "星極スキル", battleClockPause: 0.5 }, 400, 1_300],
    [{ category: "通常攻撃" }, 1_125, 1_800],
  ] as const) {
    const followUp: Action = {
      id: "follow-up",
      name: "次の技",
      cooldown: 10,
      ...timing,
    };
    const member: Member = {
      ...preset.members[0],
      character: {
        actor,
        elements: ["wind"],
        normalAttack: attack,
        rotation: () => [attack, followUp],
      },
      kibo: {
        ...preset.members[0].kibo,
        special: { ...preset.members[0].kibo.special, chargeCost: 100 },
        skills: [],
      },
    };
    const result = simulate({ ...preset, members: [member], duration: 2_000 });
    assert.equal(
      result.timeline.find((entry) => entry.action === "次の技")?.at,
      at,
    );
    assert.deepEqual(
      result.damageEvents.map((event) => [event.category, event.at]),
      [
        ["攻撃", 300],
        ["攻撃", lastHitAt],
        ["終了効果", lastHitAt],
      ],
    );
    const original = result.timeline.find(({ action }) => action === "攻撃");
    const next = result.timeline.find(({ action }) => action === "次の技");
    assert.deepEqual(original?.damageEvents, result.damageEvents);
    assert.deepEqual(next?.damageEvents, []);
  }
});

test("再入力を待つ間に支援が可能になると先に交代し、直前の技は命中する", () => {
  const attack: Action = {
    id: "charged",
    name: "攻撃",
    category: "チャージ攻撃",
    cooldown: 10,
    hits: [
      { at: 0.3, element: "wind", multiplier: 1 },
      {
        at: 0.6,
        element: "wind",
        multiplier: 1,
        onHit: (combat) => combat.setResource("支援要求", 1),
      },
      { at: 1.8, element: "wind", multiplier: 1 },
    ],
  };
  const followUp: Action = {
    id: "normal",
    name: "次の通常攻撃",
    category: "通常攻撃",
    cooldown: 10,
  };
  const supportAction: Action = {
    id: "support",
    name: "支援",
    effectDuration: 2,
    cooldown: 10,
  };
  const [base, support] = preset.members;
  const main: Member = {
    ...base,
    kibo: {
      ...base.kibo,
      special: { ...base.kibo.special, chargeCost: 100 },
      skills: [],
    },
    character: {
      actor,
      elements: ["wind"],
      normalAttack: followUp,
      rotation: () => [attack, followUp],
    },
  };
  const supporter: Member = {
    ...support,
    ...loadoutWithoutTriggerEffects,
    kibo: {
      ...support.kibo,
      special: { ...support.kibo.special, chargeCost: 100 },
      skills: [],
      planSupport: undefined,
    },
    character: {
      ...support.character,
      onEntry: undefined,
      onExit: undefined,
      wantsFieldTime: (combat) => combat.resource("支援要求") > 0,
      rotation: (combat, member) =>
        combat.ready(member.character.actor, supportAction)
          ? [supportAction]
          : [],
    },
  };
  const result = simulate({
    ...preset,
    members: [main, supporter],
    duration: 2_000,
  });
  assert.equal(
    result.timeline.find((entry) => entry.action === "交代")?.at,
    600,
  );
  assert.equal(
    result.timeline.find((entry) => entry.action === "支援")?.at,
    600,
  );
  assert.ok(!result.timeline.some((entry) => entry.action === followUp.name));
  assert.deepEqual(
    result.damageEvents.map((event) => event.at),
    [300, 600, 1_800],
  );
  assert.ok(result.damageEvents.every((event) => event.actor === actor));
});

test("メイプルの法陣は出場と同時に適用され、退場後10秒で切れる", () => {
  const combat = new Combat(preset);
  const [, metsa, maple] = preset.members;
  const carry = maple.character.actor;
  combat.switchTo(maple);
  combat.gainCharge(carry, 100);
  const [ultimate] = runDecision(rotationFor(combat, maple));
  assert.ok(ultimate && typeof ultimate !== "function");
  assert.equal(ultimate.name, "肉球インパクト");
  const startedAt = combat.time;
  combat.perform(maple, carry, ultimate);
  assert.equal(combat.time - startedAt, 2_300);
  const attack = combat.timeline.find(
    (entry) => entry.action === ultimate.name,
  );
  assert.ok(attack);
  const damageBeforeField = attack.damage;

  const switchedAt = combat.time;
  combat.switchTo(metsa);
  assert.ok(attack.damage > damageBeforeField);
  assert.ok(combat.hasBuff(ultimate.name, metsa.character.actor.id));
  assert.ok(combat.hasBuff(ultimate.name, carry.id));
  combat.perform(metsa, metsa.character.actor, {
    id: "hold-field",
    name: "待機",
    effectDuration: (switchedAt + 10 * second - combat.time) / second,
  });
  assert.equal(combat.hasBuff(ultimate.name, carry.id), false);
  assert.ok(combat.hasBuff(ultimate.name, metsa.character.actor.id));
});

test("メイプルの調律1は交代先の命中に24秒間ニャンニャンラッシュを追加する", () => {
  const damageAfterSwitch = (characterStage: number) => {
    const scenario = scenarioWithParty(
      ["tushan-xiaoyu", "metsa", "maple"],
      [{}, {}, { characterStage, kibo: "mofline" }],
    );
    const [configured, , maple] = scenario.members;
    const main = {
      ...configured,
      character: { ...configured.character, onEntry: undefined },
      kibo: { ...configured.kibo, skills: [] },
    };
    const combat = new Combat({ ...scenario, members: [main, maple] });
    combat.switchTo(maple);
    const [charge] = runDecision(rotationFor(combat, maple));
    combat.perform(
      maple,
      maple.character.actor,
      runDecision(resolveActions(combat, charge)),
    );
    combat.switchTo(main);
    assert.equal(
      combat.hasBuff("ニャンニャンラッシュ", maple.character.actor.id),
      characterStage === 0,
    );
    const damage = [combat.time, 12 * second, 24 * second].map((at) => {
      combat.perform(main, main.character.actor, {
        id: "wait",
        name: "待機",
        effectDuration: (at - combat.time) / second,
      });
      combat.perform(main, main.character.actor, {
        id: "attack",
        name: "攻撃",
        hits: [{ at: 0, element: "water", multiplier: 1 }],
      });
      const entry = combat.timeline.at(-1);
      assert.ok(entry && entry.actor === main.character.actor);
      return entry.damage;
    });
    return { damage, actor: maple.character.actor };
  };

  const { damage: before } = damageAfterSwitch(0);
  const { damage: after, actor: maple } = damageAfterSwitch(1);
  const extra = trueDamage(maple, maple.bonuses ?? {}, 0.03);
  assert.ok(Math.abs(after[0] - before[0] - extra) < 1e-9);
  assert.ok(Math.abs(after[1] - before[1] - extra) < 1e-9);
  assert.equal(after[2], before[2]);
});

test("60秒をまたぐ技は終了時刻までの命中を加算する", () => {
  const lateAttack: Action = {
    id: "attack",
    name: "攻撃",
    hits: [58, 59, 59.01].map((at) => ({ at, element: "wind", multiplier: 1 })),
  };
  const member: Member = {
    ...preset.members[0],
    character: {
      actor,
      elements: ["wind"],
      normalAttack: lateAttack,
      rotation: () => [lateAttack],
    },
    kibo: {
      ...preset.members[0].kibo,
      special: { id: "special", name: "補助", cooldown: 24 },
      skills: [],
    },
  };
  const scenario: Scenario = { ...preset, members: [member] };
  const { totalDamage, timeline, damageEvents } = simulate(scenario);

  assert.equal(totalDamage, 1_000);
  assert.equal(timeline.filter((entry) => entry.action === "攻撃").length, 1);
  assert.deepEqual(
    damageEvents.map(({ at, damage }) => [at, damage]),
    [
      [59 * second, 500],
      [60 * second, 500],
    ],
  );
});

test("体勢を削り切った次の命中から起き上がりが終わるまで、通常・EX・真ダメージを1.5倍にする", () => {
  const attacker = { ...actor, breakValue: 100 };
  const attack: Action = {
    id: "attack",
    name: "攻撃",
    grantsMarks: { light: 1 },
    hits: [
      { at: 1, element: "wind", multiplier: 1, breakMultiplier: 2 },
      { at: 1, element: "wind", multiplier: 1, breakMultiplier: 1 },
      { at: 2, element: "wind", multiplier: 1, consumes: { light: 1 } },
      { at: 12, element: "wind", multiplier: 1, breakMultiplier: 1 },
      { at: 13, element: "wind", multiplier: 1, breakMultiplier: 1 },
      { at: 14, element: "wind", multiplier: 1 },
    ],
  };
  const main: Member = {
    ...preset.members[0],
    character: {
      actor: attacker,
      elements: ["wind"],
      normalAttack: attack,
      rotation: () => [attack],
    },
  };
  const fight = (withStance: boolean) => {
    const combat = new Combat({
      ...preset,
      duration: 14 * second,
      members: [main],
      enemy: {
        ...preset.enemy,
        stance: withStance
          ? { ...preset.enemy.stance, max: 100, jointAttackPoints: [] }
          : undefined,
      },
    });
    combat.perform(main, attacker, attack);
    return combat.result();
  };
  const normal = fight(false);
  const broken = fight(true);
  assert.deepEqual(normal.breakWindows, []);
  assert.equal(normal.stanceDamageByActor.size, 0);
  assert.ok(normal.damageEvents.every((hit) => !hit.duringBreak));
  assert.deepEqual(broken.breakWindows, [
    { start: 1_000, end: 12_000 },
    { start: 13_000, end: 14_000 },
  ]);
  assert.deepEqual(broken.stanceDamageByActor, new Map([[attacker, 200]]));
  assert.equal(broken.jointAttackStanceDamageByKibo.size, 0);
  assert.deepEqual(
    broken.timeline
      .filter(({ action }) => action === "ブレイク")
      .map(({ at }) => at),
    [1_000, 13_000],
  );
  assert.deepEqual(
    broken.damageEvents.map(({ at, category, damage, duringBreak }) => [
      at,
      category,
      damage,
      duringBreak,
    ]),
    normal.damageEvents.map(({ at, category, damage }, index) => {
      const duringBreak = index === 1 || [2_000, 12_000, 14_000].includes(at);
      return [at, category, duringBreak ? damage * 1.5 : damage, duringBreak];
    }),
  );
});

test("スターリンク攻撃は協力攻撃ポイントで両者が命中し、最後のポイントでブレイクさせる", () => {
  const attacker = { ...actor, breakValue: 100 };
  let clearMindOnLastHit = false;
  const [configured] = scenarioWithParty(
    ["tushan-xiaoyu", "metsa", "maple"],
    [{ kibo: "froglemi" }],
  ).members;
  const attack: Action = {
    id: "attack",
    name: "攻撃",
    cooldown: 30,
    hits: [
      { at: 1, element: "wind", multiplier: 1, breakMultiplier: 0.3 },
      { at: 2, element: "wind", multiplier: 1, breakMultiplier: 0.17 },
      {
        at: 10,
        element: "wind",
        multiplier: 1,
        onHit: (combat) => {
          clearMindOnLastHit = combat.hasBuff("頭脳明晰");
        },
      },
    ],
  };
  const main: Member = {
    ...configured,
    character: {
      actor: attacker,
      elements: ["wind"],
      normalAttack: attack,
      rotation: () => [attack],
      jointAttack: { element: "wind", multiplier: 0.84, breakMultiplier: 0.1 },
    },
    kibo: {
      ...configured.kibo,
      special: { ...configured.kibo.special, chargeCost: 100 },
      skills: [],
    },
  };
  const result = simulate({
    ...preset,
    members: [main],
    duration: 10_100,
    enemy: { ...preset.enemy, stance: { ...preset.enemy.stance, max: 100 } },
  });

  const {
    damageEvents,
    timeline,
    stanceDamageByActor,
    jointAttackStanceDamageByKibo,
  } = result;
  assert.deepEqual(stanceDamageByActor, new Map([[attacker, 47]]));
  assert.deepEqual(
    jointAttackStanceDamageByKibo,
    new Map([[main.kibo.actor, 53]]),
  );
  assert.ok(clearMindOnLastHit);
  assert.deepEqual(
    damageEvents
      .filter(({ category }) => category === "スターリンク攻撃")
      .map(({ at, actor }) => [at, actor.name]),
    [
      [1_000, attacker.name],
      [1_000, main.kibo.actor.name],
      [6_000, attacker.name],
      [6_000, main.kibo.actor.name],
    ],
  );
  assert.deepEqual(
    timeline.filter(({ action }) => action === "ブレイク").map(({ at }) => at),
    [6_000],
  );
});

test("正式版の参照式で通常・EX・真ダメージの強度補正を計算する", () => {
  const bonuses = {
    exStrength: 100,
    criticalRate: 0.5,
    exCriticalRate: 0.25,
    damageBonus: 0.25,
    exDamageBonus: 0.25,
  };
  const normal = expectedDamage(actor, preset.enemy, bonuses, "wind", 1);
  const ex = expectedDamage(actor, preset.enemy, bonuses, "wind", 0.4, true);
  assert.equal(normal, 500 * 1.25 * 1.025 * 1.25);
  assert.equal(ex, 200 * 1.5 * 2 * 1.25);
  assert.equal(trueDamage(actor, { exStrength: 200 }, 1.8), 1890);
  assert.equal(
    expectedDamage(
      { ...actor, baseExStrength: 100 },
      { level: 100, defense: 0 },
      { exStrength: 100, exStrengthRate: 0.25, temporaryExStrength: 50 },
      "wind",
      0.4,
      true,
    ),
    1600,
  );
});

test("属性の被ダメージ増加は属性枠、汎用の被ダメージ増加は汎用枠に加算する", () => {
  const bonuses = {
    damageBonus: 0.25,
    damageTaken: 0.5,
    elementDamageBonus: 0.5,
    elementDamageTaken: 0.125,
    exDamageBonus: 0.25,
  };
  assert.equal(
    expectedDamage(actor, preset.enemy, bonuses, "wind", 1),
    500 * 1.625 * 1.75,
  );
  assert.equal(
    expectedDamage(actor, preset.enemy, bonuses, "wind", 0.5, true),
    250 * 1.625 * 2,
  );
});

test("鋒砕きは小玉の通常攻撃の各段で与ダメージを増やす", () => {
  const scenario = scenarioWithParty(
    ["tushan-xiaoyu", "metsa", "maple"],
    [{ equipment: "hokosudaki", anima: "momohana-no-ofuda" }],
  );
  const [configured] = scenario.members;
  const main = {
    ...configured,
    character: { ...configured.character, onEntry: undefined },
    kibo: { ...configured.kibo, skills: [] },
  };
  const { actor, normalAttack } = main.character;
  const combat = new Combat({ ...scenario, members: [main] });
  combat.switchTo(main);
  combat.perform(
    main,
    actor,
    runDecision(resolveActions(combat, normalAttack)),
  );
  assert.equal(
    combat.result().damageEvents[0]?.damage,
    expectedDamage(
      actor,
      scenario.enemy,
      {
        ...actor.bonuses,
        damageBonus: (actor.actionBonuses?.通常攻撃 ?? 0) + 0.025,
        elementDamageBonus: actor.elementBonuses?.wind,
      },
      "wind",
      0.42,
    ),
  );
  combat.perform(main, actor, {
    id: "probe",
    name: "装備効果の確認",
    category: "星閃スキル",
    hits: [{ at: 0, element: "water", multiplier: 1 }],
  });
  assert.equal(
    combat.timeline.at(-1)?.damage,
    expectedDamage(
      actor,
      scenario.enemy,
      { ...actor.bonuses, damageBonus: 0.025 * 5 },
      "water",
      1,
    ),
  );
});

test("別ロールのアニマ指定にはキャラクターの初期アニマを使う", () => {
  const scenario = scenarioWithParty(
    ["tushan-xiaoyu", "metsa", "maple"],
    [{ anima: "dream" }, { anima: "momohana-no-ofuda" }, { anima: "dream" }],
  );
  assert.deepEqual(
    scenario.members.map(({ anima }) => anima),
    ["hana-no-mai", "rebirth", "dream"],
  );
});

test("装着できるすべてのアニマでランクを上げると効果が増える", () => {
  const selections = [
    [0, "hana-no-mai", "maple"],
    [0, "momohana-no-ofuda", "maple"],
    [1, "rebirth", "maple"],
    [1, "itakunai", "maple"],
    [2, "future-star", "maple"],
    [2, "dream", "lan-xiangzi"],
  ] as const;

  for (const [slot, anima, support] of selections) {
    const damage = [0, 1, 2, 3, 4].map((animaStage) => {
      const scenario = scenarioWithParty(
        ["tushan-xiaoyu", "metsa", support],
        Array.from({ length: 3 }, (_, index) =>
          index === slot ? { anima, animaStage } : {},
        ),
      );
      if (anima !== "itakunai") return simulate(scenario).totalDamage;

      const combat = new Combat(scenario);
      const member = scenario.members[slot];
      const { character } = member;
      combat.switchTo(member);
      combat.gainFixedCharge(character.actor, 100);
      for (const action of runDecision(rotationFor(combat, member)))
        combat.perform(
          member,
          character.actor,
          runDecision(resolveActions(combat, action)),
        );
      return combat.result().totalDamage;
    });
    assert.ok(
      damage.slice(1).every((value, index) => value > damage[index]),
      anima,
    );
  }
});
