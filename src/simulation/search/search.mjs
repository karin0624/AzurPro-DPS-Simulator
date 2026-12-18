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
import { DecisionTrace } from "./trace.mjs";

function combos(c, member) {
  const rows = availableCombos(member);
  // After the last shared input, no other row can read the intermediate state.
  for (const row of rows) row.shared = Branches.Shared(row, rows, Object.is);
  const actor = member.character.actor;
  const group = { member, id: actorKey(actor), actor, rows };
  prepareInputs(c, group);
  return group;
}

function tryCombo(start, group, row, cache, detail) {
  const { member } = group;
  let node = start;
  let exclusive = false;
  for (let i = 0; i < row.ids.length; i++) {
    const id = row.ids[i];
    let token = cache.get(id);
    if (exclusive || !cache.has(id)) {
      token =
        prepare(node, member, row.ids.slice(i), exclusive, detail) ?? detail;
      if (!exclusive) cache.set(id, token);
    }
    if (!token || token.reason) {
      if (
        i &&
        member.character.combos.comboExhausted?.(member, node, row.ids.slice(i))
      )
        break;
      if (detail) detail.reason = token.reason;
      return;
    }
    if (!i && blocked(token.ready.c, group, row, detail)) return;
    node = play(token, member, id, exclusive);
    exclusive = Branches.Exclusive(i, row.shared);
    if (!exclusive) cache = token.next ??= new Map();
  }
  const end = advance(node, node.c.time, [], false, exclusive);
  end.exclusive = exclusive;
  return end;
}

function* visits(root, group, budget, trace) {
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
    if (row.after && !row.after.includes(previous)) {
      trace?.previous(root.path, member, row, previous);
      continue;
    }
    if (budget) {
      if (budget.tried >= budget.limit) {
        budget.exhausted = true;
        return;
      }
      budget.tried++;
    }
    const origin = start ?? advance(entered, entered.c.time, row.ids);
    const detail = trace && {};
    const end = tryCombo(
      origin,
      group,
      row,
      separate ? new Map() : cache,
      detail,
    );
    if (end && end.c.battleTime < end.c.scenario.duration) yield end;
    else
      trace?.reject(
        root.path,
        member,
        row,
        detail.reason ?? "戦闘時間内に連携が完了しない",
      );
  }
}

function earliestInput(c) {
  return Math.max(c.time, Math.min(c.attackInputAt, c.skillInputAt));
}

function ranking(root, trace) {
  root.c.firstCast = root.c.timeline.length;
  const start = root.c.battleTimeAt(earliestInput(root.c));
  const selection = new Selection();
  selection.Init(undefined, -Infinity);
  function score(end, depth) {
    const { c } = end;
    const until = c.battleTimeAt(Math.min(c.actionDeadline, earliestInput(c)));
    let scored;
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
      trace
        ? (value, duration) => {
            const rate = divide(value, duration);
            scored = trace.score(end, value, duration, rate);
            return rate;
          }
        : divide,
      less,
    );
    if (scored && selection.winner === end) {
      trace.inputs = scored.inputs;
      trace.winner = scored.candidate;
    }
  }
  return { selection, score };
}

/** @see [Selection and commitment](../../../docs/specs/simulation.md#ダメージの比較と確定) */
function choose(root, groups, budget, trace) {
  const { selection, score } = ranking(root, trace);
  const shorter = [];
  function visit(node, depth) {
    if (node.c.time >= node.c.actionDeadline) return;
    let extended = false;
    for (const group of groups) {
      if (!Selection.Allowed(depth, group.member === node.c.active)) continue;
      for (const end of visits(node, group, budget, trace)) {
        extended = true;
        if (selection.Observe(depth)) {
          if (trace)
            for (const pending of shorter)
              trace.exclude(
                pending.end.path,
                "他の候補より成立した連携が少ないためDPSの比較対象外",
              );
          shorter.length = 0;
        }
        if (depth === Selection.MaxDepth()) score(end, depth);
        else {
          const next = visit(decision(end), depth + 1);
          if (budget?.exhausted) return;
          if (depth === selection.longest) shorter.push({ end, depth });
          else if (!next)
            trace?.exclude(
              end.path,
              "他の候補より成立した連携が少ないためDPSの比較対象外",
            );
        }
      }
    }
    return extended;
  }
  trace?.stageConditions(groups);
  visit(root, 1);
  if (budget?.exhausted) return;
  for (const { end, depth } of shorter) score(end, depth);
  trace?.finish(selection.longest);
  const winner = selection.winner;
  // In-place scoring ran past the final input. Only commit inputs, never future hits.
  return winner?.c.reservedOrders ? replaySelection(root, winner.path) : winner;
}

function complete(start, groups, budget, history, records) {
  let node = start;
  while (node.c.time < node.c.actionDeadline) {
    node = decision(node);
    const trace = records && new DecisionTrace(node);
    const winner = choose(node, groups, budget, trace);
    if (!winner) {
      if (!budget?.exhausted) node = advance(node, node.c.actionDeadline);
      break;
    }
    if (history && winner.c.active === node.c.main)
      history.push({ root: node, path: winner.path, index: records?.length });
    records?.push(trace);
    node = winner;
  }
  return node.path;
}

function includesAction(start, path, id) {
  for (let p = path; p !== start; p = p.parent)
    if (p.input.kind === "action" && p.input.id === id) return true;
  return false;
}

function replacement(root, conflict, group, budget, trace) {
  const { before, later, earlier } = conflict;
  const prefix =
    before === root.path ? root : decision(replaySelection(root, before));
  const rows = group.rows.filter((row) => row.ids.includes(later.input.id));
  const { selection, score } = ranking(root, trace);
  selection.Observe(1);
  for (const end of visits(prefix, { ...group, rows }, budget, trace)) {
    if (includesAction(prefix.path, end.path, earlier.input.id)) {
      trace?.exclude(
        end.path,
        "先に刻印を消費する技が含まれるため差し替え対象外",
      );
      continue;
    }
    const uses = [];
    // Include pending hits before the next input, without advancing the scored branch.
    decision(replaySelection(prefix, end.path, uses));
    if (findFullUse(uses, later)) score(end, 1);
    else
      trace?.exclude(
        end.path,
        "次の入力までに刻印を上限まで消費できないため差し替え対象外",
      );
  }
  trace?.finish(1);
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
  const records = options?.decisions && [];
  const path = complete({ c }, groups, budget, history, records);
  const uses = history?.length ? [] : undefined;
  const original = replay(new Combat(scenario, options), path, uses, records);
  const extra = { tried: 0, limit: Math.floor((budget?.tried ?? 0) / 2) };
  let final = original;
  for (const { root, path, index } of history?.reverse() ?? []) {
    const conflict = markConflict(root.path, path, uses);
    if (!conflict) continue;
    const entry = records?.[index];
    const review = entry && new DecisionTrace(root);
    const start = replacement(root, conflict, main, extra, review);
    if (entry && !start) entry.markReview = review.markReason(conflict, extra);
    if (extra.exhausted) break;
    if (!start) continue;
    const revisedRecords = records && [];
    const alternative = complete(
      start,
      groups,
      extra,
      undefined,
      revisedRecords,
    );
    if (extra.exhausted) {
      if (entry) entry.markReview = review.markReason(conflict, extra);
      break;
    }
    const revised = [];
    const result = replay(
      new Combat(scenario, options),
      alternative,
      revised,
      records,
    );
    const resolved = resolvesConflict(conflict, start.path, revised);
    const accepted = resolved && improvesDamage(c.main, original, result);
    if (entry) {
      entry.markReview = review.markReason(conflict, extra, {
        original,
        result,
        resolved,
        accepted,
        main: c.main,
      });
      if (accepted) {
        review.markReview = `当初の選択は${entry.winner.combo}。${entry.markReview}`;
        review.reason = "刻印の消費順を見直し、最後の連携を差し替えた";
        records.splice(
          index,
          records.length - index,
          review,
          ...revisedRecords,
        );
      }
    }
    if (accepted) final = result;
    break;
  }
  records?.forEach((record, index) => {
    options.decisions.push(record.publish(index));
  });
  return final;
}
