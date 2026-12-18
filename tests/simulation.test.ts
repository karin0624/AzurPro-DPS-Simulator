import assert from "node:assert/strict";
import test from "node:test";
import { actorKey, actorLabel } from "../src/simulation/characters/identity.ts";
import { Combat, second } from "../src/simulation/combat.ts";
import { expectedDamage, trueDamage } from "../src/simulation/damage.ts";
import { preset, scenarioWithParty } from "../src/simulation/preset.ts";
import { simulate } from "../src/simulation/simulate.ts";
import type {
  Action,
  Actor,
  Member,
  Scenario,
} from "../src/simulation/types.ts";
import { actionFor, performActions, soloBattle } from "./characters/actions.ts";
import {
  abbyId,
  anaisId,
  cathbelleId,
  hanYouyouId,
  kataluaId,
  lanXiangziId,
  lanXiangziName,
  lurukaId,
  lurukaName,
  mapleId,
  mapleName,
  metsaId,
  metsaName,
  mittyId,
  nonoId,
  peipeiId,
  rubinaId,
  rubinaName,
  shalleId,
  starbornId,
  tushanXiaoyuId,
  tushanXiaoyuShortName,
} from "./characters/identities.ts";

test(`${tushanXiaoyuShortName}の育成・装備・アニマを合算し、選択した効果だけを適用する`, () => {
  const scenario = scenarioWithParty(
    [tushanXiaoyuId, metsaId, mapleId],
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
    target: actorKey(actor),
    duration: 8,
    bonuses: { attackRate: 0.2, flatAttack: 80 },
  });
  assert.equal(Math.round(combat.attackPower(actor) * 10), 37558);

  const changed = scenarioWithParty(
    [tushanXiaoyuId, metsaId, mapleId],
    [{ anima: "momohana-no-ofuda", equipment: "seigetsu-no-waon" }],
  ).members[0].character.actor;
  assert.equal(changed.baseAttack, 1592);
  assert.equal(changed.baseExStrength, 928);
  assert.equal(changed.bonuses?.exStrength, 640);
  assert.equal(changed.bonuses?.exCriticalRate, 0.1625);
  assert.equal(changed.actionBonuses?.星響スキル, 0.13);
});

test(`${rubinaName}は1凸で雷の刻印を消費すると強化通常攻撃の7段目から始める`, () => {
  function openingHits(characterStage: number): number {
    const scenario = scenarioWithParty(
      [rubinaId, hanYouyouId, mittyId],
      [{ characterStage }],
    );
    const [main] = scenario.members;
    const { actor } = main.character;
    const combat = new Combat(scenario);
    combat.gainMarks("lightning", 1);
    combat.switchTo(main);
    const attack = actionFor(
      combat,
      main,
      characterStage ? "enhanced-normal-7" : "enhanced-normal-1",
    );
    combat.perform(main, actor, attack);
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
  const ids = [rubinaId, hanYouyouId, mittyId] as const;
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
    defaults.map(({ kibo }) => actorLabel(kibo.actor)),
    ["ドラグブレイズ", "夢華の九尾", "ルルネフィ"],
  );
  assert.equal(actorLabel(selected[0].kibo.actor), "モフリーネ");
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
  const xiaoyuTeam = [tushanXiaoyuId, metsaId, lanXiangziId] as const;
  const rubinaTeam = [rubinaId, hanYouyouId, mittyId] as const;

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
    () => scenarioWithParty([mittyId, hanYouyouId, mapleId]),
    /主力キャラクター/,
  );
  assert.throws(
    () => scenarioWithParty([rubinaId, hanYouyouId, tushanXiaoyuId]),
    /サポートキャラクター/,
  );
});

test("初期編成の行動を60秒間再現する", () => {
  const result = simulate(preset);
  const timeline = result.timeline;
  assert.equal(actorLabel(timeline[0].actor), metsaName);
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
        actorLabel(actor) === mapleName && category === "ニャンニャンラッシュ",
    ),
  );
  assert.equal(result.damagePerSecond, result.totalDamage / 60);
  assert.ok(Math.abs(result.totalDamage - 10_276_505.016228868) < 1e-6);
  assert.deepEqual(
    timeline
      .filter(({ category }) => category === "特殊スキル")
      .slice(0, 3)
      .map(({ memberId, at, action }) => [memberId, at, action]),
    [
      [metsaId, 0, "暴風の音域"],
      [mapleId, 900, "もふもふ爆弾"],
      [tushanXiaoyuId, 2600, "幻惑の風"],
    ],
  );
  assert.deepEqual(
    timeline
      .filter(({ category }) => category === "スターリンク攻撃")
      .slice(0, 4)
      .map(({ at, action }) => [at, action]),
    [
      [15459, "スターリンク攻撃"],
      [15459, "フログレーミの跳躍"],
      [36390, "スターリンク攻撃"],
      [36390, "フログレーミの跳躍"],
    ],
  );
  assert.deepEqual(
    timeline
      .filter(
        ({ memberId, category }) =>
          memberId === mapleId &&
          (category === "星響スキル" || category === "チャージ攻撃"),
      )
      .slice(0, 3)
      .map(({ at, action }) => [at, action]),
    [
      [900, "チャージ攻撃"],
      [2100, "キラキラ旋風 1段目"],
      [2200, "キラキラ旋風 2段目"],
    ],
  );
});

test("シナリオは主力に合うキボを既定にし、明示したキボを優先する", () => {
  const supports = [cathbelleId, lanXiangziId] as const;
  for (const [main, cathbelleKibo, lanKibo] of [
    [tushanXiaoyuId, "ルルネフィ", "黒白無安"],
    [shalleId, "トランゴ", "黒白無安"],
    [rubinaId, "夢華の九尾", "クローネック"],
    [peipeiId, "クローネック", "黒白無安"],
  ]) {
    const { members } = scenarioWithParty([main, ...supports]);
    assert.deepEqual(
      members.slice(1).map(({ kibo }) => actorLabel(kibo.actor)),
      [cathbelleKibo, lanKibo],
    );
  }
  const { members } = scenarioWithParty(
    [shalleId, ...supports],
    [{}, { kibo: "lulunefi" }],
  );
  assert.equal(actorLabel(members[1].kibo.actor), "ルルネフィ");
  const chosen = scenarioWithParty(
    [rubinaId, kataluaId, hanYouyouId],
    [{}, { kibo: "dream-nine-tail" }, { kibo: "dream-nine-tail" }],
  ).members;
  assert.deepEqual(
    chosen.slice(1).map(({ kibo }) => actorLabel(kibo.actor)),
    ["夢華の九尾", "夢華の九尾"],
  );
  const withHanYouyou = scenarioWithParty([rubinaId, cathbelleId, hanYouyouId]);
  assert.deepEqual(
    withHanYouyou.members.slice(1).map(({ kibo }) => actorLabel(kibo.actor)),
    ["ラディーバ", "夢華の九尾"],
  );
  const withSecondPick = scenarioWithParty(
    [shalleId, cathbelleId, starbornId],
    [{}, {}, { kibo: "trango" }],
  );
  assert.deepEqual(
    withSecondPick.members.slice(1).map(({ kibo }) => actorLabel(kibo.actor)),
    ["黒白無安", "トランゴ"],
  );
});

test(`${lurukaName}は回復装備を使い、別の味方が着けていれば旅路の錬磨を使う`, () => {
  const own = scenarioWithParty([shalleId, lurukaId, cathbelleId]).members[1];
  const shared = scenarioWithParty([shalleId, lurukaId, anaisId]).members[1];
  const chosen = scenarioWithParty(
    [shalleId, lurukaId, anaisId],
    [{}, { equipment: "suki-o-tsuku-kage" }],
  ).members[1];
  assert.equal(own.equipment, "jihi-no-hikari");
  assert.equal(shared.equipment, "tabiji-no-renma");
  assert.equal(chosen.equipment, "suki-o-tsuku-kage");
  const withAbby = scenarioWithParty([peipeiId, nonoId, abbyId]).members;
  assert.equal(withAbby[1].equipment, "hokosudaki");
  assert.equal(withAbby[2].equipment, "suki-o-tsuku-kage");
});

test("強化チャージは5つの判定時刻で命中し、風刻印は増えない", () => {
  const [main] = preset.members;
  const combat = new Combat(preset);
  combat.switchTo(main, { waitForEffects: false });
  combat.buff({
    id: "縁結び",
    target: actorKey(main.character.actor),
    duration: 10,
  });
  const charged = main.character.chargedAttack;
  assert.ok(charged);
  combat.perform(main, main.character.actor, charged);
  const attack = combat
    .result()
    .timeline.find(({ action }) => action === "強化チャージ攻撃");
  assert.ok(attack);
  assert.equal(attack.marks.wind ?? 0, 0);
  assert.deepEqual(
    [...new Set(attack.damageEvents.map(({ at }) => at - attack.at))],
    [20, 31, 36, 41, 46].map((frame) => Math.round((frame * second) / 60)),
  );
});

test("通常時の5段目で風を獲得し、縁結び中の通常3段で花舞を得る", () => {
  const [main] = preset.members;
  const { actor, normalAttack } = main.character;
  const combat = new Combat({ ...preset, members: [main] });
  combat.switchTo(main);
  combat.perform(main, actor, normalAttack);
  assert.equal(combat.countMarks("wind"), 1);
  assert.ok(combat.hasBuff("花舞", actorKey(actor)));

  combat.buff({ id: "縁結び", target: actorKey(actor), duration: 10 });
  combat.perform(main, actor, normalAttack);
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
    combat.buff({ id: "縁結び", target: actorKey(actor), duration: 10 });
    combat.perform(main, actor, normalAttack);
    return combat
      .result()
      .damageEvents.filter((event) => event.category === "通常攻撃")
      .map((event) => event.at);
  };
  assert.deepEqual(damageAt(2_000).slice(-4), [1_827, 1_910, 1_917, 2_000]);
  assert.deepEqual(damageAt(2_083).slice(-4), [1_910, 1_917, 2_000, 2_083]);
});

test(`${tushanXiaoyuShortName}の通常時の3・4段の合算は4段目開始の12フレーム後に計上する`, () => {
  const [main] = preset.members;
  const { actor, normalAttack } = main.character;
  const damageAt = (duration: number) => {
    const combat = new Combat({ ...preset, members: [main], duration });
    combat.switchTo(main);
    combat.perform(main, actor, normalAttack);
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
  combat.buff({ id: "縁結び", target: actorKey(actor), duration: 0.5 });
  combat.gainMarks("wind", 1);
  performActions(combat, main, "resonance", "special-charged");

  const followUp = combat.timeline
    .filter((entry) => entry.actor === actor)
    .at(-1);
  assert.equal(followUp?.action, "特殊チャージ攻撃");
  assert.equal(followUp.marks.wind, -1);
  assert.equal(combat.resource("縁結び値"), 40);
});

test(`6凸の${tushanXiaoyuShortName}は特殊チャージで風の刻印を2つ消費したときだけ1つ得る`, () => {
  const scenario = scenarioWithParty(
    [tushanXiaoyuId, metsaId, mapleId],
    [{ characterStage: 6 }],
  );
  const [main] = scenario.members;
  const { actor } = main.character;
  function attack(windMarks: number) {
    const combat = new Combat(scenario);
    combat.switchTo(main);
    combat.gainMarks("wind", windMarks);
    combat.buff({ id: "縁結び", target: actorKey(actor), duration: 10 });
    const damageEvents = combat.result().damageEvents.length;
    const followUp = actionFor(
      combat,
      main,
      "enhanced-special-charged",
      "resonance",
    );
    combat.perform(main, actor, followUp);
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

test(`${metsaName}の星響は最初の命中より前に風の刻印を付与する`, () => {
  const [, metsa] = preset.members;
  const { actor } = metsa.character;
  const combat = new Combat({ ...preset, duration: 1 });
  combat.switchTo(metsa);
  const action = actionFor(combat, metsa, "resonance");
  combat.perform(metsa, actor, action);
  assert.equal(combat.countMarks("wind"), 1);
  assert.equal(combat.result().totalDamage, 0);
});

test(`2凸の${metsaName}は星響で星極がたまれば星極から短縮チャージ攻撃につなぐ`, () => {
  const scenario = scenarioWithParty(
    [tushanXiaoyuId, metsaId, mapleId],
    [{}, { characterStage: 2 }],
  );
  const [, metsa] = scenario.members;
  const { actor } = metsa.character;
  const combat = new Combat(scenario);
  combat.switchTo(metsa);
  combat.gainFixedCharge(actor, 99);
  performActions(combat, metsa, "resonance", "ultimate", "charged");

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
    combat.perform(metsa, actor, normalAttack);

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

test("キボの特殊スキルを発動してもキャラクターの次の入力時刻は変わらない", () => {
  const scenario = scenarioWithParty(
    [rubinaId, lanXiangziId, lurukaId],
    [{}, { kibo: "dream-nine-tail" }],
  );
  const [, member] = scenario.members;
  const combat = new Combat(scenario);
  combat.switchTo(member);
  combat.startAction(member, actionFor(combat, member, "resonance"));
  const categories = ["通常攻撃", "星響スキル", "星極スキル"] as const;
  const locks = () =>
    categories.map((category) => combat.inputReadyAt({ category }));
  const before = locks();
  assert.ok(before.some((at) => at > combat.time));
  assert.ok(combat.canStartKiboSpecial(member));
  combat.startKiboSpecial(member);
  assert.deepEqual(locks(), before);
});

test("同じサポートキャラクターを2枠に編成できない", () => {
  assert.throws(
    () =>
      simulate(scenarioWithParty([tushanXiaoyuId, lanXiangziId, lanXiangziId])),
    /同じキャラクターを編成できません/,
  );
});

test("2体のフログレーミが個別にスキルを使い、同名のチームバフを更新する", () => {
  const scenario = scenarioWithParty(
    [tushanXiaoyuId, metsaId, lanXiangziId],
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
      combat.perform(member, character.actor, character.normalAttack);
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
      [metsaId, lanXiangziId],
    );
  }
  const damage = timeline.find((entry) => entry.action === "攻撃")?.damage;
  assert.ok(damage);
  assert.equal(
    damage,
    fight(false).find((entry) => entry.action === "攻撃")?.damage,
  );
});

test(`星極チャージが不足している${lanXiangziName}は通常攻撃4段と星閃で木棺を強化する`, () => {
  const scenario = scenarioWithParty([tushanXiaoyuId, lanXiangziId, mapleId]);
  const [main, lanXiangzi] = scenario.members;
  const combat = new Combat(scenario);
  combat.switchTo(lanXiangzi);
  performActions(
    combat,
    lanXiangzi,
    "resonance",
    "normal-1",
    "normal-2",
    "normal-3",
    "normal-4",
  );
  combat.switchTo(main);

  const actions = combat.timeline.filter(
    (entry) => actorLabel(entry.actor) === lanXiangziName,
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

test(`4凸の${lanXiangziName}は氷の刻印を2つ得てから退場星閃で木棺を第三形態にする`, () => {
  const scenario = scenarioWithParty(
    [tushanXiaoyuId, lanXiangziId, mapleId],
    [{}, { characterStage: 4 }],
  );
  const [main, lan] = scenario.members;
  const { actor } = lan.character;
  const combat = new Combat(scenario);
  combat.switchTo(lan);
  performActions(combat, lan, "resonance");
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

test(`星響の命中で星極チャージが満タンになった${lanXiangziName}は続けて星極を使う`, () => {
  const scenario = scenarioWithParty([tushanXiaoyuId, lanXiangziId, mapleId]);
  const [, lanXiangzi] = scenario.members;
  const { actor } = lanXiangzi.character;
  const combat = new Combat(scenario);
  combat.switchTo(lanXiangzi);
  combat.gainFixedCharge(actor, 99);
  performActions(combat, lanXiangzi, "resonance", "ultimate");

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

test(`${metsaName}の種は回収時に星極チャージと慈悲の光を付与する`, () => {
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
  const ultimate = actionFor(combat, metsa, "ultimate");
  const resonance = actionFor(combat, metsa, "resonance");
  const charge = actionFor(combat, metsa, "charged");
  combat.perform(metsa, actor, ultimate);
  combat.perform(metsa, actor, resonance);
  assert.equal(canSpend(1), false);

  combat.perform(metsa, actor, charge);
  assert.ok(canSpend(7));
  assert.equal(canSpend(7.01), false);

  const wait: Action = { id: "wait", name: "待機", effectDuration: 29.999 };
  combat.perform(metsa, actor, wait);
  assert.ok(combat.hasBuff("jihi-no-hikari", actorKey(recipient)));
  combat.perform(metsa, actor, { ...wait, effectDuration: 0.001 });
  assert.equal(combat.hasBuff("jihi-no-hikari", actorKey(recipient)), false);
});

test(`${tushanXiaoyuShortName}の星極は最終撃が命中してから強化特殊チャージへ派生する`, () => {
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
  const combat = new Combat({ ...preset, members: [member] });
  combat.switchTo(member, { waitForEffects: false });
  const first = actionFor(combat, member, "ultimate");
  combat.startAction(member, first);
  const follow = actionFor(
    combat,
    member,
    "enhanced-special-charged",
    "ultimate",
  );
  combat.advanceUntil(combat.inputReadyAt(follow) - 1);
  assert.equal(combat.countMarks("wind"), 1);
  combat.advanceUntil(combat.inputReadyAt(follow));
  assert.equal(combat.countMarks("wind"), 3);
  combat.startAction(member, follow);
  combat.advanceUntil(combat.actionDeadline);
  const { timeline } = combat.result();
  const ultimate = timeline.find((entry) => entry.action === "俗世の縁");
  const followUp = timeline.find(
    (entry) => entry.action === "強化特殊チャージ攻撃",
  );
  assert.ok(ultimate && followUp);
  assert.ok(main.character.ultimate);
  const clockPause = main.character.ultimate.battleClockPause * second;
  const lastHitAt = ultimate.at + Math.round((284 * second) / 60) - clockPause;
  assert.equal(followUp.at, lastHitAt);
  assert.equal(ultimate.marks.wind, -1);
  assert.equal(followUp.marks.wind, -1);

  assert.equal(ultimate.damageEvents.at(-1)?.at, lastHitAt);
});

test(`${tushanXiaoyuShortName}の星極で縁結びを更新しても風の刻印を得ない`, () => {
  const combat = soloBattle(tushanXiaoyuId, 6);
  const [main] = combat.members;
  const { actor } = main.character;
  combat.switchTo(main);
  combat.gainCharge(actor, 100);
  combat.buff({ id: "縁結び", target: actorKey(actor), duration: 1 });
  performActions(combat, main, "ultimate");
  assert.ok(combat.hasBuff("縁結び", actorKey(actor)));
  assert.equal(combat.countMarks("wind"), 0);
});

const actor: Actor = {
  id: "main",
  name: "主力",
  level: 100,
  baseAttack: 1_000,
};

test("次の入力によって行動開始を早め、先に出した技の命中と終了効果を保つ", () => {
  const attack: Action = {
    id: "charged",
    name: "攻撃",
    category: "チャージ攻撃",
    cooldown: 10,
    hits: [1.8, 0.3].map((at) => ({ at, element: "wind", multiplier: 1 })),
    onStart: (combat, actor) =>
      combat.buff({
        id: "試算効果",
        target: actorKey(actor),
        duration: 0.3504,
      }),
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
      },
      kibo: {
        ...preset.members[0].kibo,
        special: { ...preset.members[0].kibo.special, chargeCost: 100 },
        skills: [],
      },
    };
    const combat = new Combat({ ...preset, members: [member], duration: 2000 });
    combat.switchTo(member);
    combat.startAction(member, attack);
    combat.advanceUntil(combat.inputReadyAt(followUp));
    combat.startAction(member, followUp);
    combat.advanceUntil(combat.actionDeadline);
    const result = combat.result();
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

test(`${mapleName}の法陣は出場と同時に適用され、退場後10秒で切れる`, () => {
  const combat = new Combat(preset);
  const [, metsa, maple] = preset.members;
  const carry = maple.character.actor;
  combat.switchTo(maple);
  combat.gainCharge(carry, 100);
  const ultimate = actionFor(combat, maple, "ultimate");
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
  assert.ok(combat.hasBuff(ultimate.name, actorKey(metsa.character.actor)));
  assert.ok(combat.hasBuff(ultimate.name, actorKey(carry)));
  combat.perform(metsa, metsa.character.actor, {
    id: "hold-field",
    name: "待機",
    effectDuration: (switchedAt + 10 * second - combat.time) / second,
  });
  assert.equal(combat.hasBuff(ultimate.name, actorKey(carry)), false);
  assert.ok(combat.hasBuff(ultimate.name, actorKey(metsa.character.actor)));
});

test(`${mapleName}の調律1は交代先の命中に24秒間ニャンニャンラッシュを追加する`, () => {
  const damageAfterSwitch = (characterStage: number) => {
    const scenario = scenarioWithParty(
      [tushanXiaoyuId, metsaId, mapleId],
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
    const charge = actionFor(combat, maple, "charged");
    combat.perform(maple, maple.character.actor, charge);
    combat.switchTo(main);
    assert.equal(
      combat.hasBuff("ニャンニャンラッシュ", actorKey(maple.character.actor)),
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
    },
    kibo: {
      ...preset.members[0].kibo,
      special: { id: "special", name: "補助", cooldown: 24 },
      skills: [],
    },
  };
  const scenario: Scenario = { ...preset, members: [member] };
  const combat = new Combat(scenario);
  combat.switchTo(member);
  combat.advanceUntil(second);
  combat.startAction(member, lateAttack);
  combat.advanceUntil(combat.actionDeadline);
  const { totalDamage, timeline, damageEvents } = combat.result();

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
    [tushanXiaoyuId, metsaId, mapleId],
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

      jointAttack: { element: "wind", multiplier: 0.84, breakMultiplier: 0.1 },
    },
    kibo: {
      ...configured.kibo,
      special: { ...configured.kibo.special, chargeCost: 100 },
      skills: [],
    },
  };
  const combat = new Combat({
    ...preset,
    members: [main],
    duration: 10_100,
    enemy: { ...preset.enemy, stance: { ...preset.enemy.stance, max: 100 } },
  });

  combat.switchTo(main);
  combat.startAction(main, attack);
  for (const at of [1000, 6000]) {
    combat.advanceUntil(at);
    const joint = combat.availableJointAttack();
    assert.ok(joint);
    combat.startJointAttack(joint);
  }
  combat.advanceUntil(combat.actionDeadline);
  const {
    damageEvents,
    timeline,
    stanceDamageByActor,
    jointAttackStanceDamageByKibo,
  } = combat.result();
  assert.deepEqual(stanceDamageByActor, new Map([[attacker, 47]]));
  assert.deepEqual(
    jointAttackStanceDamageByKibo,
    new Map([[main.kibo.actor, 53]]),
  );
  assert.ok(clearMindOnLastHit);
  assert.deepEqual(
    damageEvents
      .filter(({ category }) => category === "スターリンク攻撃")
      .map(({ at, actor }) => [at, actorLabel(actor)]),
    [
      [1_000, actorLabel(attacker)],
      [1_000, actorLabel(main.kibo.actor)],
      [6_000, actorLabel(attacker)],
      [6_000, actorLabel(main.kibo.actor)],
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

test(`鋒砕きは${tushanXiaoyuShortName}の通常攻撃の各段で与ダメージを増やす`, () => {
  const scenario = scenarioWithParty(
    [tushanXiaoyuId, metsaId, mapleId],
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
  combat.perform(main, actor, normalAttack);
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
    [tushanXiaoyuId, metsaId, mapleId],
    [{ anima: "dream" }, { anima: "momohana-no-ofuda" }, { anima: "dream" }],
  );
  assert.deepEqual(
    scenario.members.map(({ anima }) => anima),
    ["hana-no-mai", "rebirth", "dream"],
  );
});

test("装着できるすべてのアニマでランクを上げると効果が増える", () => {
  const selections = [
    [0, "hana-no-mai", mapleId],
    [0, "momohana-no-ofuda", mapleId],
    [1, "rebirth", mapleId],
    [1, "itakunai", mapleId],
    [2, "future-star", mapleId],
    [2, "dream", lanXiangziId],
  ] as const;

  for (const [slot, anima, support] of selections) {
    const damage = [0, 1, 2, 3, 4].map((animaStage) => {
      const scenario = scenarioWithParty(
        [tushanXiaoyuId, metsaId, support],
        Array.from({ length: 3 }, (_, index) =>
          index === slot ? { anima, animaStage } : {},
        ),
      );
      const combat = new Combat(scenario);
      const member = scenario.members[slot];
      combat.switchTo(member);
      combat.gainFixedCharge(member.character.actor, 100);
      combat.gainMarks("wind", 5);
      if (slot === 0) {
        performActions(combat, member, "ultimate", "enhanced-special-charged");
      } else if (slot === 1) {
        performActions(combat, member, "ultimate", "resonance", "charged");
      } else {
        performActions(combat, member, "resonance", "ultimate");
      }
      combat.switchTo(scenario.members[0]);
      combat.perform(
        scenario.members[0],
        scenario.members[0].character.actor,
        scenario.members[0].character.normalAttack,
      );
      return combat.result().totalDamage;
    });
    assert.ok(
      damage.slice(1).every((value, index) => value > damage[index]),
      anima,
    );
  }
});
