import { add, divide, less, subtract } from "../arithmetic.ts";
import { availableCombos } from "../characters/combos.mjs";
import { actorKey } from "../characters/identity.ts";
import { Combat } from "../combat.ts";
import { Branches } from "../verified/Branches.js";
import { Selection } from "../verified/Selection.js";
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
import {
  findFullUse,
  improvesDamage,
  markConflict,
  resolvesConflict,
} from "./mark-order.mjs";

function combos(c, member) {
  const rows = availableCombos(member);
  // After the last shared input, no other row can read the intermediate state.
  for (const row of rows) row.shared = Branches.Shared(row, rows, Object.is);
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
    exclusive = Branches.Exclusive(i, row.shared);
    if (!exclusive) cache = token.next ??= new Map();
  }
  const end = advance(node, node.c.time, [], false, exclusive);
  end.exclusive = exclusive;
  return end;
}

function* visits(root, group, budget) {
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
    if (budget) {
      if (budget.tried >= budget.limit) {
        budget.exhausted = true;
        return;
      }
      budget.tried++;
    }
    const origin = start ?? advance(entered, entered.c.time, row.ids);
    const end = tryCombo(origin, group, row, separate ? new Map() : cache);
    if (end && end.c.battleTime < end.c.scenario.duration) yield end;
  }
}

function earliestInput(c) {
  return Math.max(c.time, Math.min(c.attackInputAt, c.skillInputAt));
}

function ranking(root) {
  root.c.firstCast = root.c.timeline.length;
  const start = root.c.battleTimeAt(earliestInput(root.c));
  const selection = new Selection();
  selection.Init(undefined, -Infinity);
  function score(end, depth) {
    const { c } = end;
    const until = c.battleTimeAt(Math.min(c.actionDeadline, earliestInput(c)));
    selection.Score(
      end,
      depth,
      c.totalDamage,
      queuedDamage(c, end.exclusive),
      root.c.totalDamage,
      start,
      until,
      add,
      subtract,
      divide,
      less,
    );
  }
  return { selection, score };
}

/** @see [Selection and commitment](../../../docs/specs/simulation.md#ダメージの比較と確定) */
function choose(root, groups, budget) {
  const { selection, score } = ranking(root);
  const shorter = [];
  function visit(node, depth) {
    if (node.c.time >= node.c.actionDeadline) return;
    for (const group of groups) {
      if (!Selection.Allowed(depth, group.member === node.c.active)) continue;
      for (const end of visits(node, group, budget)) {
        if (selection.Observe(depth)) shorter.length = 0;
        if (depth === Selection.MaxDepth()) score(end, depth);
        else {
          visit(decision(end), depth + 1);
          if (budget?.exhausted) return;
          if (depth === selection.longest) shorter.push({ end, depth });
        }
      }
    }
  }
  visit(root, 1);
  if (budget?.exhausted) return;
  for (const { end, depth } of shorter) score(end, depth);
  const winner = selection.winner;
  // In-place scoring ran past the final input. Only commit inputs, never future hits.
  return winner?.c.reservedOrders ? replaySelection(root, winner.path) : winner;
}

function complete(start, groups, budget, history) {
  let node = start;
  while (node.c.time < node.c.actionDeadline) {
    node = decision(node);
    const winner = choose(node, groups, budget);
    if (!winner) {
      if (!budget?.exhausted) node = advance(node, node.c.actionDeadline);
      break;
    }
    if (history && winner.c.active === node.c.main)
      history.push({ root: node, path: winner.path });
    node = winner;
  }
  return node.path;
}

function includesAction(start, path, id) {
  for (let p = path; p !== start; p = p.parent)
    if (p.input.kind === "action" && p.input.id === id) return true;
  return false;
}

function replacement(root, conflict, group, budget) {
  const { before, later, earlier } = conflict;
  const prefix =
    before === root.path ? root : decision(replaySelection(root, before));
  const rows = group.rows.filter((row) => row.ids.includes(later.input.id));
  const { selection, score } = ranking(root);
  selection.Observe(1);
  for (const end of visits(prefix, { ...group, rows }, budget)) {
    if (includesAction(prefix.path, end.path, earlier.input.id)) continue;
    const uses = [];
    // Include pending hits before the next input, without advancing the scored branch.
    decision(replaySelection(prefix, end.path, uses));
    if (findFullUse(uses, later)) score(end, 1);
  }
  if (selection.winner && !budget.exhausted)
    return replaySelection(prefix, selection.winner.path);
}

/** @see [Mark order](../../../docs/specs/simulation.md#刻印の消費順の再検討) */
export function search(scenario, options) {
  const c = createFastCombat(scenario, options);
  const groups = c.members.map((member) => combos(c, member));
  const main = groups.find((group) => group.member === c.main);
  const history = main.canReorderMarks === false ? undefined : [];
  const budget = history && { tried: 0, limit: Infinity };
  const path = complete({ c }, groups, budget, history);
  if (!history?.length) return replay(new Combat(scenario, options), path);
  const uses = [];
  const original = replay(new Combat(scenario, options), path, uses);
  const extra = { tried: 0, limit: Math.floor(budget.tried / 2) };
  for (const { root, path } of history.reverse()) {
    const conflict = markConflict(root.path, path, uses);
    if (!conflict) continue;
    const start = replacement(root, conflict, main, extra);
    if (extra.exhausted) break;
    if (!start) continue;
    const alternative = complete(start, groups, extra);
    if (extra.exhausted) break;
    const revised = [];
    const result = replay(new Combat(scenario, options), alternative, revised);
    if (
      resolvesConflict(conflict, start.path, revised) &&
      improvesDamage(c.main, original, result)
    )
      return result;
    break;
  }
  return original;
}
