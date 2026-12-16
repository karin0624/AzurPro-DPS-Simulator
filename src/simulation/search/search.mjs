import { actorKey } from "../characters/identity.ts";
import { Combat } from "../combat.ts";
import { blocked, prepareInputs } from "./conditions.mjs";
import { createFastCombat, queuedDamage } from "./fast-combat.mjs";
import { advance, decision, enter, play, prepare, replay } from "./inputs.mjs";

function combos(c, member) {
  const stage = member.characterStage ?? 0;
  const rows = member.character.combos.optimalCombos
    .filter(
      (row) => (row.minStage ?? 0) <= stage && stage <= (row.maxStage ?? 6),
    )
    .map((row) => ({ ids: row.ids ?? row }));
  const actor = member.character.actor;
  const group = { member, id: actorKey(actor), actor, rows };
  prepareInputs(c, group);
  return group;
}

function tryCombo(start, group, row, cache) {
  const { member } = group;
  let node = start;
  for (let i = 0; i < row.ids.length; i++) {
    const id = row.ids[i];
    if (!cache.has(id)) cache.set(id, prepare(node, member, row.ids.slice(i)));
    const token = cache.get(id);
    if (!token) {
      if (
        i &&
        member.character.combos.comboExhausted?.(member, node, row.ids.slice(i))
      )
        break;
      return;
    }
    if (!i && blocked(token.ready.c, group, row)) return;
    node = play(token, member, id);
    cache = token.next ??= new Map();
  }
  return advance(node, node.c.time);
}

function* visits(root, group) {
  const { member } = group;
  // A pending mark copy can change special timing even for a shared prefix.
  const separate =
    root.c.events.some((e) => e.repeatsMark) ||
    (root.c.active !== member && root.c.active?.character.onExit);
  const cache = new Map();
  const start = separate ? undefined : enter(root, member);
  for (const row of group.rows) {
    const origin = separate ? enter(root, member, row.ids) : start;
    if (!origin) continue;
    const end = tryCombo(origin, group, row, separate ? new Map() : cache);
    if (end && end.c.battleTime < end.c.scenario.duration) yield end;
  }
}

/** @see [Selection and commitment](../../../docs/specs/simulation.md#ダメージの比較と確定) */
function choose(root, groups) {
  let winner;
  let best = -Infinity;
  let longest = 0;
  const shorter = [];
  function score(end) {
    const damage = end.c.totalDamage + queuedDamage(end.c);
    if (damage > best) {
      winner = end;
      best = damage;
    }
  }
  function visit(node, depth) {
    if (node.c.time >= node.c.actionDeadline) return;
    for (const group of groups) {
      if (depth > 1 && group.member === node.c.active) continue;
      for (const end of visits(node, group)) {
        if (depth > longest) {
          shorter.length = 0;
          longest = depth;
        }
        if (depth === 3) score(end);
        else {
          visit(decision(end), depth + 1);
          if (depth === longest) shorter.push(end);
        }
      }
    }
  }
  visit(root, 1);
  for (const end of shorter) score(end);
  return winner;
}

export function search(scenario, options) {
  const c = createFastCombat(scenario, options);
  const groups = c.members.map((member) => combos(c, member));
  let node = { c };
  while (node.c.time < node.c.actionDeadline) {
    node = decision(node);
    const winner = choose(node, groups);
    if (!winner) {
      node = advance(node, node.c.actionDeadline);
      break;
    }
    node = winner;
  }
  return replay(new Combat(scenario, options), node.path);
}
