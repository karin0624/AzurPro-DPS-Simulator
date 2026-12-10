import assert from "node:assert/strict";
import test from "node:test";
import { second } from "../src/simulation/combat.ts";
import { scenarioWithParty } from "../src/simulation/preset.ts";
import { simulate } from "../src/simulation/simulate.ts";
import {
  type Action,
  type Member,
  partyTarget,
} from "../src/simulation/types.ts";

function withoutKibo(member: Member): Member {
  return {
    ...member,
    kibo: {
      actor: member.kibo.actor,
      special: { id: "special", name: "特殊スキル", chargeCost: 100 },
      skills: [],
    },
  };
}

test("シャルは連係を挟んでも星極の全段が間に合うときに旋光を先に使う", () => {
  const scenario = scenarioWithParty(["shalle", "abby", "starborn"]);
  const original = withoutKibo(scenario.members[0]);
  const breaker: Action = {
    id: "break",
    name: "ブレイクを起こす命中",
    hits: [{ at: 0, element: "water", multiplier: 0, breakMultiplier: 10 }],
  };
  const main: Member = {
    ...original,
    character: {
      ...original.character,
      onEntry: undefined,
      onBattleStart(combat, actor) {
        combat.gainFixedCharge(actor, 100);
        combat.startAction(main, breaker);
      },
    },
  };
  for (const [duration, expected] of [
    [11, ["旋光", "チャージ攻撃の第二形態", "永世の槍"]],
    [5, ["永世の槍", "チャージ攻撃の第二形態"]],
  ] as const) {
    const result = simulate({
      ...scenario,
      members: [main],
      duration: 12 * second,
      enemy: {
        level: 100,
        defense: 100,
        stance: {
          max: 1,
          breakDuration: duration * second,
          damageMultiplier: 1.5,
        },
      },
    });
    const rotation = result.timeline.filter(({ category }) =>
      ["星響スキル", "チャージ攻撃", "星極スキル"].some(
        (type) => type === category,
      ),
    );
    assert.deepEqual(
      rotation.slice(0, expected.length).map(({ action }) => action),
      expected,
    );
    const ultimate = rotation.find(({ action }) => action === "永世の槍");
    assert.ok(ultimate);
    assert.equal(ultimate.damageEvents.length, 11);
    assert.ok(ultimate.damageEvents.every(({ duringBreak }) => duringBreak));
    assert.equal(
      ultimate.damageEvents[0].calculation.bonuses.temporaryAttackRate ?? 0,
      duration === 11 ? 0.2 : 0,
    );
  }
});

test("寒悠悠は星極のEX強度を付け、火属性の攻撃には焔火も準備する", () => {
  const scenario = scenarioWithParty(
    ["tushan-xiaoyu", "han-youyou", "mitty"],
    [{}, { characterStage: 6, equipment: "hijin-no-hasei" }],
  );
  const main = withoutKibo(scenario.members[0]);
  const support = withoutKibo(scenario.members[1]);
  const cooldown: Action = {
    id: "resonance",
    name: "星響の再使用待ち",
    category: "星響スキル",
    cooldown: 24,
    maxCharges: 2,
  };
  for (const [element, waiting] of [
    ["wind", true],
    ["wind", false],
    ["fire", false],
  ] as const) {
    const attack: Action = {
      id: "main-hit",
      name: "主力の攻撃",
      cooldown: 20,
      hits: [{ at: 1, element, multiplier: 1, consumes: { earth: 1 } }],
    };
    const buffer: Member = {
      ...support,
      character: {
        ...support.character,
        onExit: undefined,
        onBattleStart(combat, actor) {
          combat.gainFixedCharge(actor, 100);
          combat.buff(
            {
              id: "灼炎",
              duration: 24,
              maxStacks: 2,
              bonuses: { exStrengthRate: 0.08 },
              target: partyTarget,
            },
            2,
          );
          combat.buff({
            id: "秘宝の道標",
            duration: 24,
            elements: ["fire"],
            bonuses: { elementDamageTaken: 0.12 },
            target: partyTarget,
          });
          if (!waiting) return;
          combat.startAction(buffer, cooldown);
          combat.startAction(buffer, cooldown);
        },
      },
    };
    const result = simulate({
      ...scenario,
      members: [
        {
          ...main,
          character: {
            ...main.character,
            onEntry: undefined,
            onBattleStart: (combat) => combat.gainMarks("earth", 1),
            rotation: () => [attack],
          },
        },
        buffer,
      ],
      duration: 8 * second,
      enemy: { level: 100, defense: 100 },
    });
    const ultimate = result.timeline.findIndex(
      ({ action }) => action === "沐星雨",
    );
    const fireworks = result.timeline.findIndex(
      ({ action }) => action === "花照る夜",
    );
    const ex = result.damageEvents.find(
      ({ category, actor }) =>
        category === "地属性EXダメージ" && actor === main.character.actor,
    );
    assert.ok(ultimate >= 0 && ex && result.timeline[ultimate].at < ex.at);
    assert.ok((ex.calculation.bonuses.exStrengthRate ?? 0) >= 0.24);
    assert.equal(fireworks >= 0 && fireworks < ultimate, element === "fire");
    if (element === "fire") {
      const mainHit = result.timeline.find(
        ({ action }) => action === attack.name,
      );
      assert.ok(
        (mainHit?.damageEvents[0].calculation.bonuses.elementDamageBonus ??
          0) >= 0.16,
      );
    }
  }
});

test("ルルカは攻撃に間に合わず切れるアウラを更新する", () => {
  const scenario = scenarioWithParty(
    ["tushan-xiaoyu", "luruka", "mitty"],
    [{}, { characterStage: 0, equipment: "hijin-no-hasei" }],
  );
  const attack: Action = {
    id: "main-hit",
    name: "主力の攻撃",
    cooldown: 20,
    hits: [{ at: 0.9, element: "wind", multiplier: 1 }],
  };
  const main = withoutKibo(scenario.members[0]);
  const support = withoutKibo(scenario.members[1]);
  for (const duration of [0, 0.1, 1, 20]) {
    const result = simulate({
      ...scenario,
      members: [
        {
          ...main,
          character: {
            ...main.character,
            onEntry: undefined,
            onBattleStart: undefined,
            rotation: () => [attack],
          },
        },
        {
          ...support,
          character: {
            ...support.character,
            onExit: undefined,
            onBattleStart(combat) {
              combat.buff({
                id: "知恵のアウラ",
                duration,
                bonuses: { criticalRate: 0.15 },
                target: partyTarget,
              });
              combat.buff({
                id: "流水のアウラ",
                duration,
                bonuses: { defenseReduction: 0.21 },
                target: partyTarget,
              });
            },
          },
        },
      ],
      duration: 5 * second,
      enemy: { level: 100, defense: 100 },
    });
    const renewal = result.timeline.find(({ action }) => action === "秘流の源");
    const mainHit = result.damageEvents.find(
      ({ actor }) => actor === main.character.actor,
    );
    assert.equal(
      !!(renewal && mainHit && renewal.at < mainHit.at),
      duration < 0.9,
    );
    assert.equal(mainHit?.calculation.bonuses.defenseReduction, 0.21);
  }
});
