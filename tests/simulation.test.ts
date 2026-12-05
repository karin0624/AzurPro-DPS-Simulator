import assert from "node:assert/strict";
import test from "node:test";
import { Combat, second } from "../src/simulation/combat.ts";
import { expectedDamage, trueDamage } from "../src/simulation/damage.ts";
import { preset } from "../src/simulation/preset.ts";
import { simulate } from "../src/simulation/simulate.ts";
import type {
  Action,
  Actor,
  Member,
  Scenario,
} from "../src/simulation/types.ts";

test("固定編成の行動を60秒間再現する", () => {
  const result = simulate(preset);
  const timeline = result.timeline;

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
  assert.equal(result.damagePerSecond, result.totalDamage / 60);
  assert.ok(result.totalDamage > 0);

  const frogSpecial = timeline.find((entry) => entry.action === "暴風の音域");
  const frogSkill = timeline.find((entry) => entry.action === "旋風連射");
  assert.ok(frogSpecial && frogSkill);
  assert.equal(frogSpecial.damage, 0);
  assert.ok(frogSkill.at > frogSpecial.at && frogSkill.damage > 0);

  const mapleActions = timeline.filter(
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

  const mainActions = timeline.filter(
    (entry) => entry.actor.name === "塗山小玉",
  );
  assert.ok(mainActions.some((entry) => entry.action === "強化チャージ攻撃"));
  for (const [index, entry] of mainActions.entries()) {
    if (entry.action === "強化特殊チャージ攻撃") {
      assert.ok(
        ["星響スキル", "星極スキル"].includes(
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

test("小玉の強化チャージは正式版の5つの判定時刻で加算する", () => {
  const attack = simulate(preset).timeline.find(
    (entry) => entry.action === "強化チャージ攻撃",
  );
  assert.ok(attack);
  const damageAt = (frame: number) => {
    const duration = attack.at + Math.round((frame * 1_000) / 60);
    return simulate({ ...preset, duration }).timeline.find(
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

const actor: Actor = {
  id: "main",
  name: "主力",
  level: 100,
  baseAttack: 1_000,
};

test("メイプルの法陣は出場と同時に適用され、退場後10秒で切れる", () => {
  const combat = new Combat(preset);
  const [, metsa, maple] = preset.members;
  const carry = maple.character.actor;
  combat.switchTo(maple);
  combat.gainCharge(carry, 100);
  const [ultimate] = maple.character.rotation(combat, maple);
  assert.equal(ultimate?.name, "肉球インパクト");
  combat.perform(maple, carry, ultimate);

  const switchedAt = combat.time;
  combat.switchTo(metsa);
  assert.ok(combat.hasBuff(ultimate.name, metsa.character.actor.id));
  assert.ok(combat.hasBuff(ultimate.name, carry.id));
  combat.perform(metsa, metsa.character.actor, {
    id: "hold-field",
    name: "待機",
    duration: (switchedAt + 10 * second - combat.time) / second,
  });
  assert.equal(combat.hasBuff(ultimate.name, carry.id), false);
  assert.ok(combat.hasBuff(ultimate.name, metsa.character.actor.id));
});

test("60秒をまたぐ技は終了時刻までの命中を加算する", () => {
  const lateAttack: Action = {
    id: "attack",
    name: "攻撃",
    duration: 61,
    hits: [59, 60, 60.01].map((at) => ({ at, element: "wind", multiplier: 1 })),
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
      special: { id: "special", name: "補助", duration: 0, cooldown: 24 },
      skills: [],
    },
  };
  const scenario: Scenario = { ...preset, members: [member] };
  const { totalDamage, timeline } = simulate(scenario);

  assert.equal(totalDamage, 1_000);
  assert.equal(timeline.filter((entry) => entry.action === "攻撃").length, 1);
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
});
