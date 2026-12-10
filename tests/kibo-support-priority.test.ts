import assert from "node:assert/strict";
import test from "node:test";
import { Combat, type ObservedHit } from "../src/simulation/combat.ts";
import { scenarioWithParty } from "../src/simulation/preset.ts";
import { simulate } from "../src/simulation/simulate.ts";
import { supportCoverage } from "../src/simulation/support-effects.ts";
import {
  type Action,
  type Buff,
  type Kibo,
  type Member,
  partyTarget,
  type Scenario,
} from "../src/simulation/types.ts";

const attack: Action = {
  id: "attack",
  name: "主力の攻撃",
  category: "通常攻撃",
  cooldown: 10,
  hits: [{ at: 1.4, element: "fire", multiplier: 1 }],
};

function observeBranch(combat: Combat) {
  const hits: ObservedHit[] = [];
  const branch = combat.fork({
    observe: {
      hit: (_, hit) => {
        hits.push(hit);
      },
    },
  });
  return { branch, hits };
}

function setup(kibo: "amaltheia" | "trango" | "gayaku" | "dream-nine-tail") {
  const { members, ...base } = scenarioWithParty(
    ["rubina", "mitty", "han-youyou"],
    [{}, { kibo }],
  );
  const [originalMain, originalSupport] = members;
  const inactiveKibo = ({ actor, special }: Kibo) => ({
    actor,
    special: { ...special, chargeCost: 1000 },
    skills: [],
  });
  const main: Member = {
    ...originalMain,
    anima: "itakunai",
    equipment: "hijin-no-hasei",
    character: {
      ...originalMain.character,
      onEntry: undefined,
      onExit: undefined,
      onBattleStart: undefined,
      rotation: () => [attack],
      wantsReentry: undefined,
    },
    kibo: inactiveKibo(originalMain.kibo),
  };
  const support: Member = {
    ...originalSupport,
    anima: "itakunai",
    equipment: "hijin-no-hasei",
    character: {
      ...originalSupport.character,
      onEntry: undefined,
      onExit: undefined,
      onBattleStart: undefined,
      wantsFieldTime: undefined,
      rotation: () => [],
      kiboTrigger: undefined,
      normalAttack: {
        id: "normal",
        name: "通常攻撃",
        category: "通常攻撃",
        hits: [{ at: 0.1, element: "wind", multiplier: 1 }],
      },
    },
  };
  const scenario = (first = main, second = support): Scenario => ({
    ...base,
    members: [first, second],
    duration: 4000,
    enemy: { level: 100, defense: 100 },
  });
  return { main, support, scenario };
}

test("必要な支援技と一緒でも対象外のキボの属性強化は使わない", () => {
  const { main, support, scenario } = setup("amaltheia");
  const buff = {
    id: "味方の攻撃力増加",
    duration: 10,
    bonuses: { attackRate: 0.2 },
  };
  const resonance: Action = {
    id: "resonance",
    name: "支援の星響スキル",
    category: "星響スキル",
    cooldown: 10,
    partyBuffsOnStart: () => [buff],
  };
  support.character = {
    ...support.character,
    rotation: (combat, member) =>
      combat.ready(member.character.actor, resonance) ? [resonance] : [],
    wantsFieldTime: (combat) => !combat.hasBuff(buff.id),
  };
  support.kibo = { ...support.kibo, skills: [] };
  for (const element of ["fire", "light"] as const) {
    const primary: Member = {
      ...main,
      character: {
        ...main.character,
        rotation: () => [
          { ...attack, hits: [{ at: 0.2, element, multiplier: 1 }] },
        ],
      },
    };
    const { timeline } = simulate(scenario(primary, support));
    const firstAttack = timeline.findIndex(
      ({ action }) => action === attack.name,
    );
    assert.ok(firstAttack >= 0);
    const preparation = timeline.slice(0, firstAttack);
    assert.ok(preparation.some(({ action }) => action === resonance.name));
    assert.equal(
      preparation.some(({ action }) => action === "輝光の甘露"),
      element === "light",
    );
  }
});

test("トランゴは共有効果の有効中も不足する光の刻印を供給する", () => {
  const { main, support, scenario } = setup("trango");
  for (const startingMarks of [1, 2]) {
    const primary: Member = {
      ...main,
      character: {
        ...main.character,
        onBattleStart(combat) {
          combat.gainMarks("light", startingMarks);
          combat.buff({
            id: "地揺れの残響",
            target: partyTarget,
            duration: 8,
            bonuses: { attackRate: 0.09 },
          });
        },
        rotation: () => [
          {
            ...attack,
            hits: [
              {
                at: 0.2,
                element: "fire",
                multiplier: 1,
                minimumMarks: 2,
                consumes: { light: 2 },
              },
            ],
          },
        ],
      },
    };
    const { timeline } = simulate(scenario(primary));
    assert.equal(
      timeline.find(({ action }) => action === attack.name)?.marks.light,
      -2,
    );
    assert.equal(
      timeline.some(({ action }) => action === support.kibo.special.name),
      startingMarks === 1,
    );
  }
});

test("次の命中までに切れる頭脳明晰を通常キボスキルで更新する", () => {
  const { main, support, scenario } = setup("gayaku");
  support.kibo = {
    ...support.kibo,
    special: { ...support.kibo.special, chargeCost: 1000 },
  };
  for (const duration of [0, 0.25, 10]) {
    const primary: Member = {
      ...main,
      character: {
        ...main.character,
        onBattleStart: (combat) =>
          combat.buff({
            id: "頭脳明晰",
            target: partyTarget,
            duration,
            bonuses: { elementDamageTaken: 0.15 },
          }),
      },
    };
    const { timeline } = simulate(scenario(primary, support));
    const firstAttack = timeline.findIndex(
      ({ action }) => action === attack.name,
    );
    assert.ok(firstAttack >= 0);
    assert.equal(
      timeline[firstAttack].damageEvents[0]?.calculation.bonuses
        .elementDamageTaken,
      0.15,
    );
    assert.equal(
      timeline
        .slice(0, firstAttack)
        .some(({ actor }) => actor === support.kibo.actor),
      duration < 1,
    );
  }
});

test("通常キボスキルを起動できる初撃だけを支援のために追加する", () => {
  const { main, support, scenario } = setup("gayaku");
  const trigger: Action = {
    ...attack,
    id: "normal",
    name: "支援の通常攻撃",
    hits: [{ at: 0.1, element: "wind", multiplier: 1 }],
  };
  const skill: Action = {
    id: "automatic",
    name: "通常キボスキル",
    cooldown: 2,
    sharedCooldown: { id: "shared", duration: 2 },
    hits: [{ at: 0.01, element: "wind", multiplier: 1 }],
  };
  for (const { cooldown, explicit, entry } of [
    { cooldown: 0.05, explicit: false, entry: false },
    { cooldown: 0.2, explicit: false, entry: false },
    { cooldown: 0.2, explicit: true, entry: false },
    { cooldown: 0, explicit: false, entry: true },
  ]) {
    const member: Member = {
      ...support,
      equipment: "hokosudaki",
      character: {
        ...support.character,
        normalAttack: trigger,
        onEntry: entry
          ? {
              ...trigger,
              id: "entry",
              name: "登場攻撃",
              category: "星閃スキル",
            }
          : undefined,
        onBattleStart(combat) {
          if (!cooldown) return;
          combat.perform(member, member.kibo.actor, {
            ...skill,
            name: "再使用待ちの設定",
            cooldown: 0,
            sharedCooldown: { id: "shared", duration: cooldown },
            hits: [],
          });
        },
        rotation: () => (explicit ? [trigger] : []),
        wantsFieldTime: explicit
          ? (combat) => combat.ready(support.character.actor, trigger)
          : undefined,
      },
      kibo: {
        ...support.kibo,
        special: { ...support.kibo.special, chargeCost: 1000 },
        skills: [skill],
      },
    };
    const { timeline } = simulate(scenario(main, member));
    const first = timeline.findIndex(({ action }) => action === attack.name);
    assert.ok(first >= 0);
    const preparation = timeline.slice(0, first);
    const usesNormal = preparation.some(
      ({ action }) => action === trigger.name,
    );
    const usesKibo = preparation.some(({ action }) => action === skill.name);
    assert.equal(usesNormal, explicit || cooldown === 0.05);
    assert.equal(usesKibo, entry || cooldown === 0.05);
  }
});

test("主力の最終撃が起動する通常キボスキルにも支援を合わせる", () => {
  const { main, support, scenario } = setup("gayaku");
  const skill: Action = {
    id: "automatic",
    name: "通常キボスキル",
    cooldown: 5,
    hits: [{ at: 0.2, element: "wind", multiplier: 1 }],
  };
  const buff: Action = {
    id: "buff",
    name: "主力のキボを強化",
    cooldown: 10,
    onStart: (combat) =>
      combat.buff({
        id: "キボ強化",
        target: main.kibo.actor.id,
        duration: 5,
        bonuses: { damageBonus: 1 },
      }),
  };
  main.kibo = { ...main.kibo, skills: [skill] };
  main.character = { ...main.character, blocksSwitch: () => true };
  support.disabledKibo = true;
  support.character = {
    ...support.character,
    supportRotations: () => [{ rotation: [buff] }],
  };
  const { timeline } = simulate(scenario());
  assert.deepEqual(
    timeline
      .filter(({ action }) =>
        [buff.name, attack.name, skill.name].includes(action),
      )
      .map(({ action }) => action),
    [buff.name, attack.name, skill.name],
  );
});

test("予約済みの初撃で出場者が変わっていなければキボの効果を見積もる", () => {
  const { main, support, scenario } = setup("gayaku");
  const trigger: Action = {
    id: "trigger",
    name: "通常キボスキルを起動する攻撃",
    category: "通常攻撃",
    hits: [{ at: 0.1, element: "wind", multiplier: 1 }],
  };
  for (const { switchAt, blockSharedCooldown } of [
    { switchAt: 50, blockSharedCooldown: false },
    { switchAt: 300, blockSharedCooldown: false },
    { switchAt: 300, blockSharedCooldown: true },
  ]) {
    const member: Member = blockSharedCooldown
      ? {
          ...support,
          kibo: {
            ...support.kibo,
            skills: [
              {
                ...support.kibo.skills[0],
                id: "shared-cooldown",
                name: "共通の再使用待ちを使う通常キボスキル",
                hits: [],
              },
              ...support.kibo.skills,
            ],
          },
        }
      : support;
    const combat = new Combat(scenario(main, member));
    const { actor } = main.character;
    combat.switchTo(member, { waitForEffects: false });
    combat.startAction(member, trigger);
    const firstNewCast = combat.timeline.length;
    const { branch, hits } = observeBranch(combat);
    const attackAfterSwitch = (state: Combat) => {
      state.advanceUntil(switchAt);
      state.switchTo(main, { waitForEffects: false });
      state.startAction(main, attack);
      state.advanceUntil(2500);
    };
    attackAfterSwitch(branch);
    const provides = supportCoverage(hits, [actor], firstNewCast).provides([
      member.kibo.actor,
    ]);
    attackAfterSwitch(combat);
    const applied = combat
      .result()
      .damageEvents.find((hit) => hit.actor === actor);
    const applies = switchAt > 100 && !blockSharedCooldown;
    assert.equal(provides, applies);
    assert.equal(
      applied?.calculation.bonuses.elementDamageTaken ?? 0,
      applies ? 0.15 : 0,
    );
  }
});

test("通常キボスキルの命中と同時刻でも先に予約された攻撃には効果が乗らない", () => {
  const { main, support, scenario } = setup("gayaku");
  const combat = new Combat(scenario());
  for (const [member, at] of [
    [main, 0.7],
    [support, 0.1],
  ] as const) {
    combat.switchTo(member, { waitForEffects: false });
    combat.startAction(member, {
      ...attack,
      transitionReference: 0,
      hits: [{ at, element: "fire", multiplier: 1 }],
    });
  }
  const { actor } = main.character;
  const { branch, hits } = observeBranch(combat);
  branch.advanceUntil(1000);
  assert.equal(
    supportCoverage(hits, [actor], combat.timeline.length).provides([
      support.kibo.actor,
    ]),
    false,
  );
  while (combat.time < 1000) combat.wait(1000);
  const hit = combat
    .result()
    .damageEvents.find((event) => event.actor === actor);
  assert.equal(hit?.at, 700);
  assert.equal(hit?.calculation.bonuses.elementDamageTaken ?? 0, 0);
  assert.ok(combat.hasBuff("頭脳明晰"));
});

test("夢華の九尾は同じ特殊スキルで縁が9段階に達すると繋がる縁を付ける", () => {
  const { main, support, scenario } = setup("dream-nine-tail");
  const fate: Buff = {
    id: "縁",
    target: partyTarget,
    duration: 16,
    maxStacks: 9,
    elements: ["fire"],
    bonuses: { elementDamageBonus: 0.01 },
  };
  for (const stacks of [3, 6]) {
    const combat = new Combat(scenario());
    combat.buff(fate, stacks);
    const { branch, hits } = observeBranch(combat);
    branch.switchTo(support, { waitForEffects: false });
    const resumeAt = branch.startKiboSpecial(support);
    assert.equal(branch.hasBuff("繋がる縁"), stacks === 6);
    branch.advanceUntil(resumeAt);
    branch.switchTo(main, { waitForEffects: false });
    branch.startAction(main, attack);
    branch.advanceUntil(resumeAt + 1500);
    const coverage = supportCoverage(
      hits,
      [main.character.actor],
      combat.timeline.length,
    );
    const providers = [support.kibo.actor];
    assert.ok(coverage.provides(providers, ({ id }) => id === fate.id));
    assert.equal(
      coverage.provides(providers, ({ id }) => id === "繋がる縁"),
      stacks === 6,
    );
  }
});
