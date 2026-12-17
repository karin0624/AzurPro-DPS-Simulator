import assert from "node:assert/strict";
import test from "node:test";
import type { AnimaStage } from "../src/simulation/anima.ts";
import { actorKey } from "../src/simulation/characters/identity.ts";
import { Combat, second } from "../src/simulation/combat.ts";
import { availableMembers, preset } from "../src/simulation/preset.ts";
import type { ActionTiming, Hit, Member } from "../src/simulation/types.ts";
import {
  lilyId,
  minamotoChiyoId,
  morwynId,
  symphoriaId,
  teraraId,
} from "./characters/identities.ts";

function battle(id: string, animaStage: AnimaStage = 4) {
  const base = availableMembers.find(
    ({ character }) => actorKey(character.actor) === id,
  );
  assert.ok(base);
  const actor = { id, name: id, level: 100, baseAttack: 1000 };
  const member: Member = {
    ...base,
    character: {
      actor,
      elements: ["fire"],
      normalAttack: { id: "normal", name: "通常攻撃" },
    },
    isMain: true,
    animaStage,
    disabledKibo: true,
    disabledEquipment: true,
    equipmentAffixes: undefined,
  };
  const combat = new Combat({
    ...preset,
    members: [member],
    enemy: { level: 100, defense: 0 },
  });
  combat.switchTo(member);
  function hit(
    timing: ActionTiming = { category: "通常攻撃" },
    changes?: Partial<Hit>,
  ) {
    const name = timing.category ?? "攻撃";
    combat.perform(member, actor, {
      id: name,
      name,
      ...timing,
      hits: [
        {
          at: timing.battleClockPause ?? 0,
          element: "fire",
          multiplier: 1,
          ...changes,
        },
      ],
    });
    const event = combat.result().damageEvents.at(-1);
    assert.ok(event);
    return event.calculation.bonuses;
  }
  return { combat, hit };
}

const charged = { category: "チャージ攻撃" } as const;
const resonance = { category: "星響スキル" } as const;
const ultimate = { category: "星極スキル", battleClockPause: 1 } as const;

test("妖影斬りは闇の刻印2つ以上で鋭刃を獲得し、獲得方法ごとに3秒の間隔がある", () => {
  const { combat, hit } = battle(minamotoChiyoId);
  combat.gainMarks("dark", 1);
  hit(charged);
  combat.gainMarks("dark", 1);
  assert.equal(hit(charged).criticalRate, 0);
  combat.advanceUntil(3 * second - 1);
  assert.equal(hit(charged).criticalRate, 0.1);
  assert.equal(hit(resonance).criticalRate, 0.1);
  assert.equal(hit(resonance).criticalRate, 3 * 0.1);
  combat.advanceUntil(3 * second);
  assert.equal(hit(charged).criticalRate, 3 * 0.1);
  assert.equal(hit().criticalRate, 0.4);
});

test("妖影斬りLv.5は星極スキルで鋭刃を3スタック獲得し、最大4スタックで12秒間続く", () => {
  const { combat, hit } = battle(minamotoChiyoId);
  combat.gainMarks("dark", 2);
  hit(ultimate);
  assert.equal(hit(ultimate).criticalDamageBonus, 3 * 0.28);
  assert.equal(hit(resonance).criticalRate, 3 * 0.1);
  const capped = hit();
  assert.equal(capped.criticalRate, 0.4);
  assert.equal(capped.criticalDamageBonus, 1.12);
  combat.advanceUntil(combat.time + 12 * second);
  assert.equal(hit().criticalRate, 0);
});

test("キッチンの秘密は星響スキル発動時から20秒間、最大3回までEX強度を上げる", () => {
  const { combat, hit } = battle(morwynId, 1);
  assert.equal(hit(resonance).exStrengthRate, 0.0938);
  hit(resonance);
  hit(resonance);
  assert.equal(hit(resonance).exStrengthRate, 3 * 0.0938);
  combat.advanceUntil(20 * second);
  assert.equal(hit().exStrengthRate ?? 0, 0);
});

test("風が語る願いはチャージ攻撃でEX強度が上がり、4スタックで24%になる", () => {
  const { combat, hit } = battle(symphoriaId);
  hit(resonance);
  assert.equal(hit(charged).exStrengthRate, 0.06);
  for (let i = 0; i < 4; i++) hit(charged);
  assert.equal(hit().exStrengthRate, 0.24);
  combat.advanceUntil(6 * second);
  assert.equal(hit().exStrengthRate ?? 0, 0);
});

test("狩りの心得は火か風のEXダメージの後、16秒間だけ火属性ダメージを上げる", () => {
  for (const element of ["fire", "wind"] as const) {
    const { combat, hit } = battle(teraraId);
    hit();
    assert.equal(hit().elementDamageBonus, 0);
    combat.gainMarks(element, 1);
    hit(charged, { consumes: { [element]: 1 } });
    assert.equal(hit().elementDamageBonus, 0.3);
    assert.equal(hit(charged, { element: "wind" }).elementDamageBonus, 0);
    combat.advanceUntil(16 * second);
    assert.equal(hit().elementDamageBonus, 0);
  }
});

test("スイーツタイムはガード成功がなければ風の刻印を獲得しても攻撃力が上がらない", () => {
  const { hit } = battle(lilyId);
  hit(resonance, { grantsMarks: { wind: 1 } });
  assert.equal(hit().temporaryAttackRate, 0);
});
