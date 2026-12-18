import { gameActions, primitiveChoices } from "../characters/combos.mjs";
import { Branches } from "../verified/Branches.js";
import { specialDelay } from "./mark-delay.mjs";
import { rejectionMessage } from "./trace.mjs";

function manualAction(node, id, detail) {
  const { c, previous } = node;
  const member = c.active;
  const choice = primitiveChoices(c, member, previous).find((p) => p.id === id);
  const action = choice?.action;
  const rejection = action && c.inputRejection(member.character.actor, action);
  if (action && !rejection) return action;
  if (detail) detail.reason = rejectionMessage(node, id, rejection);
}

function entryAtSwitch(c, member) {
  const entry = member.character.onEntry;
  return entry && c.ready(member.character.actor, entry) ? entry.id : undefined;
}

function execute(node, input, action) {
  const { c } = node;
  const { kind, member, id } = input;
  if (kind === "switch") {
    node.previous = entryAtSwitch(c, member);
    c.active?.character.combos?.beforeDeparture?.(c);
    c.switchTo(member, { waitForEffects: false });
  } else if (kind === "action") {
    action ??= manualAction(node, id);
    if (!action || c.active !== member)
      throw Error(`Invalid input at ${c.time}: ${id}`);
    c.startAction(member, action);
    node.previous = id;
  } else if (kind === "special") {
    if (!c.canStartKiboSpecial(member) || c.active !== member)
      throw Error("Invalid Kibo special");
    c.startKiboSpecial(member);
  } else {
    const joint = c.availableJointAttack();
    if (joint?.member !== member || joint.readyAt > c.time)
      throw Error("Invalid Star Link");
    c.startJointAttack(joint);
  }
}

function append(node, kind, member, id, action) {
  const input = { kind, member, id, at: node.c.time };
  execute(node, input, action);
  node.path = { input, parent: node.path };
}

function replayInputs(node, path, uses, record) {
  const casts = uses && new Map();
  if (casts) {
    node.c.onMarkUse = (cast, element, limit, count, at) => {
      const input = casts.get(cast);
      if (input) uses.push({ input, element, limit, count, at });
    };
  }
  const inputs = [];
  for (let p = path; p !== node.path; p = p.parent) inputs.push(p.input);
  for (const input of inputs.reverse()) {
    node.c.advanceUntil(input.at);
    if (casts && input.kind === "action" && input.member === node.c.main)
      casts.set(node.c.timeline.length, input);
    if (record && (input.kind === "action" || input.kind === "switch"))
      input.timelineIndex = node.c.timeline.length;
    execute(node, input);
  }
  node.path = path;
  return node;
}

export function replaySelection(root, path, uses) {
  return replayInputs(fork(root), path, uses);
}

export function replay(c, path, uses, record) {
  replayInputs({ c }, path, uses, record);
  c.advanceUntil(c.actionDeadline);
  return c.result();
}

function specialAt(c) {
  const m = c.active;
  if (!m || m.disabledKibo) return Infinity;
  const { actor, special } = m.kibo;
  let at = c.time;
  for (const cd of c.actionCooldowns(actor, special))
    at = Math.max(at, c.cooldownAvailableAt("action", cd));
  if (at <= c.time && c.actionRejection(actor, special)) return Infinity;
  return Math.ceil(at);
}

function linkAt(c) {
  const joint = c.availableJointAttack();
  if (joint && joint.member === c.active && joint.readyAt < c.jointExpiry)
    return Math.max(c.time, Math.ceil(joint.readyAt));
  return Infinity;
}

function fork(node) {
  return { c: node.c.fork(), previous: node.previous, path: node.path };
}

/** @see [Input order](../../../docs/specs/simulation.md#同時刻の処理順) */
export function advance(
  origin,
  until,
  remaining = [],
  stopBeforeInput = false,
  exclusive = false,
) {
  let node = origin;
  while (node.c.time < node.c.actionDeadline) {
    const { c } = node;
    const special = specialAt(c);
    const link = linkAt(c);
    if (stopBeforeInput && Math.min(special, link) <= c.time) break;
    const cast =
      special <= c.time &&
      !(specialDelay(c, remaining, node.previous) > c.time);
    if (cast || link <= c.time) {
      if (Branches.NeedsCopy(exclusive, node === origin)) node = fork(origin);
      append(node, cast ? "special" : "joint", c.active);
      continue;
    }
    if (c.time >= until) break;
    const next = Math.min(
      until,
      c.actionDeadline,
      c.events[0]?.at ?? Infinity,
      special > c.time ? special : Infinity,
      link,
      c.pendingJoint && c.ultimateInputLockUntil > c.time
        ? c.ultimateInputLockUntil
        : Infinity,
    );
    if (Branches.NeedsCopy(exclusive, node === origin)) node = fork(origin);
    node.c.advanceUntil(next);
  }
  return node;
}

export function decision(node) {
  const { c } = node;
  const gate = Math.min(
    c.inputReadyAt(),
    c.inputReadyAt({ category: "通常攻撃" }),
    c.inputReadyAt({ category: "星響スキル" }),
  );
  return gate > c.time ? advance(node, gate, [], true) : node;
}

export function enter(ready, member) {
  if (ready.c.active === member) return ready;
  const node = fork(ready);
  append(node, "switch", member);
  return node;
}

export function prepare(node, member, ids, exclusive, detail) {
  const id = ids[0];
  const actionDefinition = gameActions(member).get(id);
  const at = Math.max(node.c.time, node.c.inputReadyAt(actionDefinition));
  if (at >= node.c.actionDeadline) {
    if (detail)
      detail.reason = `${actionDefinition?.name ?? id}を入力できる時刻が戦闘終了以降`;
    return;
  }
  // An exhausted combo ends before the failed input's wait and its pending hits.
  const reuse = exclusive && !member.character.combos.comboExhausted;
  const ready = advance(node, at, ids, false, reuse);
  const action = manualAction(ready, id, detail);
  if (action) return { ready, action };
}

export function play(token, member, id, exclusive) {
  if (!token.end) {
    token.end = Branches.NeedsCopy(exclusive, true)
      ? fork(token.ready)
      : token.ready;
    append(token.end, "action", member, id, token.action);
  }
  return token.end;
}
