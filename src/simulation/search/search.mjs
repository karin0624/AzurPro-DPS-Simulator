import { actorKey } from "../characters/identity.ts";
import { Combat } from "../combat.ts";
import { blocked, prepareInputs } from "./conditions.mjs";
import { createFastCombat, queuedDamage } from "./fast-combat.mjs";
import {
  advance,
  decision,
  enter,
  play,
  prepare,
  replay,
  replaySelection,
} from "./inputs.mjs";

function combos(c, member) {
  const stage = member.characterStage ?? 0;
  const rows = member.character.combos.optimalCombos
    .filter(
      (row) => (row.minStage ?? 0) <= stage && stage <= (row.maxStage ?? 6),
    )
    .map((row) => ({ ids: row.ids ?? row, after: row.after }));
  // After the last shared input, no other row can read the intermediate state.
  for (const row of rows) {
    row.shared = 0;
    for (const other of rows) {
      if (row === other) continue;
      let i = 0;
      while (i < row.ids.length && row.ids[i] === other.ids[i]) i++;
      row.shared = Math.max(row.shared, i);
    }
  }
  const actor = member.character.actor;
  const group = { member, id: actorKey(actor), actor, rows };
  prepareInputs(c, group);
  return group;
}

function tryCombo(start, group, row, cache) {
  const { member } = group;
  let node = start;
  let exclusive = false;
  for (let i = 0; i < row.ids.length; i++) {
    const id = row.ids[i];
    let token = cache.get(id);
    if (exclusive || !cache.has(id)) {
      token = prepare(node, member, row.ids.slice(i), exclusive);
      if (!exclusive) cache.set(id, token);
    }
    if (!token) {
      if (
        i &&
        member.character.combos.comboExhausted?.(member, node, row.ids.slice(i))
      )
        break;
      return;
    }
    if (!i && blocked(token.ready.c, group, row)) return;
    node = play(token, member, id, exclusive);
    exclusive = i >= row.shared;
    if (!exclusive) cache = token.next ??= new Map();
  }
  const end = advance(node, node.c.time, [], false, exclusive);
  end.exclusive = exclusive;
  return end;
}

function* visits(root, group) {
  const { member } = group;
  // A pending mark copy can change special timing even for a shared prefix.
  const switching = root.c.active !== member;
  const ready = switching ? advance(root, root.c.inputReadyAt()) : root;
  if (ready.c.time >= ready.c.actionDeadline) return;
  const entered = enter(ready, member);
  const previous = entered.previous;
  const separate = entered.c.events.some((event) => event.repeatsMark);
  const cache = new Map();
  const start = separate ? undefined : advance(entered, entered.c.time);
  for (const row of group.rows) {
    if (row.after && !row.after.includes(previous)) continue;
    const origin = start ?? advance(entered, entered.c.time, row.ids);
    const end = tryCombo(origin, group, row, separate ? new Map() : cache);
    if (end && end.c.battleTime < end.c.scenario.duration) yield end;
  }
}

function earliestInput(c) {
  return Math.max(c.time, Math.min(c.attackInputAt, c.skillInputAt));
}

/** @see [Selection and commitment](../../../docs/specs/simulation.md#ダメージの比較と確定) */
function choose(root, groups) {
  root.c.firstCast = root.c.timeline.length;
  const start = root.c.battleTimeAt(earliestInput(root.c));
  let winner;
  let best = -Infinity;
  let longest = 0;
  const shorter = [];
  function score(end) {
    const { c } = end;
    const until = c.battleTimeAt(Math.min(c.actionDeadline, earliestInput(c)));
    const prior = c.totalDamage;
    const damage = prior + queuedDamage(c, end.exclusive) - root.c.totalDamage;
    const rate = damage / Math.max(1, until - start);
    if (rate > best) {
      winner = end;
      best = rate;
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
  // In-place scoring ran past the final input. Only commit inputs, never future hits.
  return winner?.c.reservedOrders ? replaySelection(root, winner.path) : winner;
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
