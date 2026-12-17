import assert from "node:assert/strict";
import test from "node:test";
import { Combat, second } from "../src/simulation/combat.ts";
import { preset } from "../src/simulation/preset.ts";
import type { Bonuses, Member } from "../src/simulation/types.ts";

function battle(
  equipmentAffixes: Member["equipmentAffixes"],
  bonuses: Bonuses = {},
  equipment: Member["equipment"] = "jihi-no-hikari",
) {
  const actor = {
    id: "main",
    name: "主力",
    level: 100,
    baseAttack: 1000,
    bonuses,
  };
  const member: Member = {
    ...preset.members[0],
    character: {
      actor,
      elements: ["wind"],
      normalAttack: { id: "normal", name: "通常攻撃" },
    },
    equipment,
    equipmentAffixes,
    disabledKibo: true,
    disabledAnima: true,
  };
  const combat = new Combat({
    ...preset,
    members: [member],
    enemy: { level: 100, defense: 0 },
  });
  combat.switchTo(member);
  function hit(
    category: "通常攻撃" | "チャージ攻撃" = "通常攻撃",
    consume = false,
  ) {
    if (consume) combat.gainMarks("wind", 1);
    combat.perform(member, actor, {
      id: category,
      name: category,
      category,
      hits: [
        {
          at: 0,
          element: "wind",
          multiplier: 1,
          consumes: consume ? { wind: 1 } : undefined,
        },
      ],
    });
    return combat.result().damageEvents.at(-1)?.damage;
  }
  return { combat, actor, hit };
}

test("登場から15秒間はEX強度が150、EX会心率が7ポイント上がる", () => {
  const { combat, hit } = battle({ 1023: 4 });
  combat.wait(15 * second - 1);
  assert.equal(hit("通常攻撃", true), 400 * 2.5 * 1.07);
  combat.wait(15 * second);
  assert.equal(hit("通常攻撃", true), 400);
});

test("通常攻撃の会心率に応じて攻撃力と会心ダメージが上がり、最大5重で15秒間続く", () => {
  const { combat, actor, hit } = battle(
    { 1025: 3 },
    { criticalRate: 0.5, exCriticalRate: 1 },
  );
  hit("チャージ攻撃");
  assert.equal(combat.attackPower(actor), 1000);
  hit("通常攻撃", true);
  combat.wait(second);
  assert.equal(hit(), 1000 * 1.015 * (1 + 0.5 * 0.525));
  for (let i = 0; i < 9; i++) hit();
  combat.wait(15 * second);
  assert.equal(combat.attackPower(actor), 1150);
  assert.equal(hit("チャージ攻撃"), 1150 * (1 + 0.5 * 0.75));
  combat.wait(16 * second);
  assert.equal(hit(), 1250);
});

test("通常攻撃の会心で秘刃の破勢のセット効果と追加効果が同時に発動する", () => {
  const { hit } = battle({ 1025: 3 }, { criticalRate: 1 }, "hijin-no-hasei");
  assert.equal(hit(), 1500);
  assert.equal(hit(), 1030 * (1.5 + 0.035 + 0.05));
});
