import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  availableCombos,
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
import { elements } from "../src/simulation/types.ts";

const unknown = Symbol();
const allElements = new Set(elements);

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
      result.push(select(combat, choose));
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

// Effects may trigger extra hits. Unknown operations, including combat.hit,
// keep all elements possible rather than relying on the listed hits alone.
function boundedEffect(member, action, effect) {
  return (
    enumerate(member, (combat, choose) => {
      const state = Object.create(combat);
      state.countMarks = () => {
        throw unknown;
      };
      state.setResource =
        state.gainFixedCharge =
        state.reduceActionCooldown =
          () => {};
      state.tryEffectCooldown = combat.ready;
      state.buff = ({ onDamage, maxStacks = 1 }, count = 1) => {
        if (onDamage || !Number.isSafeInteger(maxStacks) || maxStacks < 1)
          throw unknown;
        if (count >= maxStacks) return maxStacks;
        return choose(Array.from({ length: maxStacks + 1 }, (_, i) => i));
      };
      effect(state, member.character.actor, action);
    }) !== null
  );
}

function collectElements(member, action, forms, consumed) {
  const { actor } = member.character;
  const effects = new Set([actor.onCast, action.onStart, action.onEnd]);
  for (const hits of [...forms, action.hitsAfterEnd ?? []]) {
    for (const hit of hits) {
      if (
        typeof hit.consumes === "function" ||
        hit.onConsumeMarks ||
        hit.selfBuff?.onDamage ||
        hit.partyBuff?.onDamage
      )
        return false;
      for (const element of elements)
        if (hit.consumes?.[element] > 0) consumed.add(element);
      if (hit.onHit) effects.add(hit.onHit);
    }
  }
  for (const effect of effects)
    if (effect && !boundedEffect(member, action, effect)) return false;
  return true;
}

function actionFacts(member, actions, consumers) {
  let consumed = consumers && new Set();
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
      consumed = null;
      break;
    }
    if (consumed && !collectElements(member, action, forms, consumed))
      consumed = null;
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
  if (consumers) consumers.set(first.id, consumed ?? allElements);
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

function canReorderMarks(member, consumers) {
  const { actor } = member.character;
  if (
    actor.onDamage ||
    actor.onConsumeMarks ||
    actor.onOverlimitDamage ||
    actor.onBreak
  )
    return true;
  const rows = availableCombos(member);
  const { comboExhausted } = member.character.combos;
  for (const { ids } of rows) {
    for (const [index, later] of ids.entries()) {
      for (const earlier of ids.slice(0, index)) {
        if (earlier === later) continue;
        const a = consumers.get(earlier) ?? allElements;
        const b = consumers.get(later) ?? allElements;
        if (a.isDisjointFrom(b)) continue;
        if (
          rows.some(
            ({ ids }) =>
              ids.includes(later) &&
              (!ids.includes(earlier) ||
                (comboExhausted && ids.indexOf(later) < ids.indexOf(earlier))),
          )
        )
          return true;
      }
    }
  }
  return false;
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
  const consumers = member.isMain ? new Map() : undefined;
  const actions = Object.fromEntries(
    [...forms.keys()]
      .sort()
      .map((id) => [id, actionFacts(member, [...forms.get(id)], consumers)]),
  );
  return {
    actions,
    edges,
    canReorderMarks: consumers && canReorderMarks(member, consumers),
  };
}

const facts = {};
for (const { character, isMain } of memberPresets) {
  const id = actorKey(character.actor);
  const member = { character, isMain, characterStage: 0 };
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
