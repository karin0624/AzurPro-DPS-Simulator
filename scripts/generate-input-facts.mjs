import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  gameActions,
  primitiveChoices,
} from "../src/simulation/characters/combos.mjs";
import { actorKey } from "../src/simulation/characters/identity.ts";
import { memberPresets } from "../src/simulation/characters/presets.ts";
import {
  actionDuration,
  actionInputTimes,
  usesSkillInput,
} from "../src/simulation/combat.ts";

const unknown = Symbol();

function enumerate(member, select) {
  const result = [];
  const id = actorKey(member.character.actor);
  const bounds = member.character.combos.inputBounds;
  function visit(answers) {
    let position = 0;
    const choose = (options) => {
      if (position === answers.length) throw options;
      return answers[position++];
    };
    const bool = () => choose([true, false]);
    const combat = new Proxy(
      {
        active: member,
        characterStageFor: (actor) => {
          if (actorKey(actor) !== id) throw unknown;
          return member.characterStage;
        },
        countMarks: () => {
          if (!bounds.readsMarks) throw unknown;
          // The high sentinel covers threshold checks only. Exact counts need a different bound.
          return choose([0, 100]);
        },
        hasBuff: bool,
        ready: bool,
        hasBuffAfterPendingHits: bool,
        get time() {
          if (bounds.readsTime) return 0;
          throw unknown;
        },
        get battleTime() {
          if (bounds.readsBattleTime) return 0;
          throw unknown;
        },
        resource: (key) => {
          const options = bounds.resources?.[key];
          if (!Array.isArray(options)) throw unknown;
          return choose(options);
        },
      },
      {
        get(target, key) {
          if (key in target) return Reflect.get(target, key);
          throw unknown;
        },
      },
    );
    try {
      result.push(select(combat));
    } catch (error) {
      if (!Array.isArray(error)) throw error;
      // Limit exponential expansion. Unknown inputs must fall back to runtime checks.
      if (answers.length > 14) throw unknown;
      for (const answer of error) visit([...answers, answer]);
    }
  }
  try {
    visit([]);
    return result;
  } catch (error) {
    if (error !== unknown) throw error;
    return null;
  }
}

function actionFacts(member, actions) {
  let skill = 0;
  let attack = 0;
  let hitCharge = 0;
  const costs = actions.map((action) => action.chargeCost ?? 0);
  const cooldownFor = ({
    id,
    category,
    cooldown,
    sharedCooldown,
    maxCharges,
  }) => ({
    id,
    category,
    cooldown,
    sharedCooldown,
    maxCharges,
  });
  const first = actions[0];
  const firstCooldown = cooldownFor(first);
  const signature = JSON.stringify(firstCooldown);
  const cooldown = actions.every(
    (action) => JSON.stringify(cooldownFor(action)) === signature,
  )
    ? firstCooldown
    : null;
  for (const action of actions) {
    assert.equal(usesSkillInput(action), usesSkillInput(first));
    const forms =
      typeof action.hits === "function"
        ? enumerate(member, (combat) =>
            action.hits(combat, member.character.actor, 0),
          )
        : [action.hits ?? []];
    if (!forms) {
      skill = attack = hitCharge = null;
      break;
    }
    for (const hits of forms) {
      const duration = actionDuration(action, hits);
      const motion = actionInputTimes(action, hits, duration, 0);
      skill = Math.max(skill, motion.skill);
      attack = Math.max(attack, motion.attack);
      hitCharge = Math.max(
        hitCharge,
        [...hits, ...(action.hitsAfterEnd ?? [])].reduce(
          (sum, hit) => sum + Math.max(0, hit.charge ?? 0),
          0,
        ),
      );
    }
  }
  return {
    skill,
    attack,
    hitCharge,
    usesSkill: usesSkillInput(first),
    maxCost: Math.max(...costs),
    cooldown,
    minCost: Math.min(...costs),
  };
}

function stageFacts(member, preceding) {
  const forms = new Map();
  const edges = {};
  for (const previous of preceding) {
    const variants = enumerate(member, (combat) =>
      primitiveChoices(combat, member, previous),
    );
    if (!variants) return null;
    const choices = new Set();
    for (const available of variants) {
      for (const { id, action } of available) {
        choices.add(id);
        if (!forms.has(id)) forms.set(id, new Set());
        forms.get(id).add(action);
      }
    }
    edges[previous] = [...choices].sort();
  }
  const actions = Object.fromEntries(
    [...forms.keys()]
      .sort()
      .map((id) => [id, actionFacts(member, [...forms.get(id)])]),
  );
  return { actions, edges };
}

const facts = {};
for (const { character } of memberPresets) {
  const id = actorKey(character.actor);
  const member = { character, characterStage: 0 };
  const definitions = gameActions(member);
  for (const combo of character.combos.optimalCombos) {
    const ids = combo.ids ?? combo;
    assert.ok(ids.length, `Empty combo for ${id}`);
    for (const key of ids)
      assert.ok(
        definitions.get(key)?.category,
        `Missing input category for ${id}/${key}`,
      );
  }
  if (!character.combos.inputBounds) continue;
  const preceding = new Set([
    "",
    character.onEntry?.id ?? "",
    ...character.combos.optimalCombos
      .flatMap((combo) => combo.ids ?? combo)
      .sort(),
  ]);
  const variants = new Map();
  const stages = Array.from({ length: 7 }, (_, stage) => {
    member.characterStage = stage;
    const key = JSON.stringify(stageFacts(member, preceding));
    if (!variants.has(key)) variants.set(key, variants.size);
    return variants.get(key);
  });
  facts[id] = {
    stages,
    variants: [...variants.keys()].map((key) => JSON.parse(key)),
  };
}

const file = new URL(
  "../src/simulation/characters/input-facts.json",
  import.meta.url,
);
const biome = fileURLToPath(import.meta.resolve("@biomejs/biome/bin/biome"));
const data = execFileSync(
  process.execPath,
  [biome, "format", "--stdin-file-path", fileURLToPath(file)],
  { input: JSON.stringify(facts, null, 2), encoding: "utf8" },
);
if (process.argv.includes("--check"))
  assert.equal(readFileSync(file, "utf8"), data);
else writeFileSync(file, data);
