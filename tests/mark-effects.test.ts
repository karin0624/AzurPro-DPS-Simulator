import assert from "node:assert/strict";
import test from "node:test";
import { Combat, second } from "../src/simulation/combat.ts";
import type { Action, Member } from "../src/simulation/types.ts";

const attack: Action = {
  id: "normal",
  name: "通常攻撃",
  category: "通常攻撃",
  hits: [{ at: 0, element: "fire", multiplier: 1 }],
};

function member(id: string, isMain: boolean): Member {
  const actor = {
    id,
    name: id,
    level: 100,
    baseAttack: 1000,
    bonuses: { damageBonus: 0.25, elementDamageBonus: 0.1 },
  };
  return {
    character: {
      actor,
      elements: ["fire"],
      normalAttack: attack,
      rotation: () => [attack],
    },
    isMain,
    kibo: {
      actor: { ...actor, id: `${id}/kibo` },
      skills: [],
      special: { id: "special", name: "特殊スキル" },
    },
    anima: "hana-no-mai",
    animaStage: 0,
    equipment: "jihi-no-hikari",
  };
}

function battle() {
  const main = member("主力", true);
  const support = member("サポート", false);
  const combat = new Combat({
    members: [main, support],
    duration: 30 * second,
    enemy: { level: 100, defense: 1000 },
    windCharge: { held: 0.004, consumed: 0.3 },
  });
  combat.switchTo(main);
  return { combat, main, support };
}

function checkHit(combat: Combat, attacker: Member, expected: number) {
  combat.perform(attacker, attacker.character.actor, attack);
  const actual = combat.result().damageEvents.at(-1)?.damage;
  assert.ok(
    actual !== undefined && Math.abs(actual - expected) < 0.00001,
    `${actual} ≠ ${expected}`,
  );
}

test("水・闇・氷の刻印は所持数に応じてチームの与ダメージ・全属性ダメージ・防御貫通を上げる", () => {
  const { combat, main, support } = battle();
  checkHit(combat, main, (1000 / 2) * 1.25 * 1.1);
  combat.gainMarks("water", 2);
  combat.gainMarks("dark", 3);
  combat.gainMarks("ice", 4);
  combat.switchTo(support);
  checkHit(
    combat,
    support,
    (1000 / (2 - 4 * 0.003)) * (1.25 + 2 * 0.004) * (1.1 + 3 * 0.004),
  );
});

test("浸没と崩壊は消費した刻印数に応じて味方の攻撃にも作用し、発動ごとに15秒で切れる", () => {
  const { combat, main, support } = battle();
  function consume(count: number) {
    combat.gainMarks("water", count);
    combat.gainMarks("dark", count);
    combat.perform(main, main.character.actor, {
      ...attack,
      hits: [
        {
          at: 0,
          element: "fire",
          multiplier: 1,
          consumes: { water: count, dark: count },
        },
      ],
    });
  }
  function damage(count: number) {
    return (1000 / (2 - 0.005 * count)) * 1.25 * (1.1 + 0.004 * count);
  }
  consume(2);
  combat.perform(main, main.character.actor, {
    id: "wait",
    name: "待機",
    effectDuration: 4,
  });
  consume(1);
  combat.switchTo(support);
  checkHit(combat, support, damage(3));
  combat.perform(support, support.character.actor, {
    id: "wait",
    name: "待機",
    effectDuration: 11,
  });
  checkHit(combat, support, damage(1));
  combat.perform(support, support.character.actor, {
    id: "wait",
    name: "待機",
    effectDuration: 4,
  });
  checkHit(combat, support, damage(0));
});

test("退場後に竜巻を発動したキャラクター自身が星極チャージを回復する", () => {
  const { combat, main, support } = battle();
  combat.gainMarks("wind", 2);
  combat.gainFixedCharge(main.character.actor, 99.5);
  combat.gainFixedCharge(support.character.actor, 99.5);
  combat.startAction(main, {
    ...attack,
    hits: [{ at: 1, element: "wind", multiplier: 1, consumes: { wind: 2 } }],
  });
  combat.switchTo(support);
  combat.wait(second);
  const ultimate = { id: "ultimate", name: "星極スキル", chargeCost: 100 };
  assert.ok(combat.ready(main.character.actor, ultimate));
  assert.equal(combat.ready(support.character.actor, ultimate), false);
});
