import { gameActions, primitiveChoices } from "../characters/combos.mjs";
import { actionCooldowns } from "../combat.ts";
import { specialDelay } from "./mark-delay.mjs";

function manualAction(node, id) {
  const { c, previous } = node;
  const member = c.active;
  const choice = primitiveChoices(c, member, previous).find((p) => p.id === id);
  const action = choice?.action;
  if (action && !c.inputRejection(member.character.actor, action))
    return action;
}

function execute(node, input, action) {
  const { c } = node;
  const { kind, member, id } = input;
  if (kind === "switch") {
    const entry = member.character.onEntry;
    node.previous =
      entry && c.ready(member.character.actor, entry) ? entry.id : undefined;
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

export function replay(c, path) {
  const inputs = [];
  for (; path; path = path.parent) inputs.push(path.input);
  const node = { c };
  for (const input of inputs.reverse()) {
    c.advanceUntil(input.at);
    execute(node, input);
  }
  c.advanceUntil(c.actionDeadline);
  return c.result();
}

function specialAt(c) {
  const m = c.active;
  if (!m || m.disabledKibo) return Infinity;
  const { actor, special } = m.kibo;
  let at = c.time;
  for (const cd of actionCooldowns(actor, special))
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
      if (node === origin) node = fork(origin);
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
    if (node === origin) node = fork(origin);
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

export function enter(root, member, ids) {
  if (root.c.active === member) return advance(root, root.c.time, ids);
  const ready = advance(root, Math.max(root.c.time, root.c.inputReadyAt()));
  if (ready.c.time >= ready.c.actionDeadline) return;
  const node = fork(ready);
  append(node, "switch", member);
  return advance(node, node.c.time, ids);
}

export function prepare(node, member, ids) {
  const id = ids[0];
  const actionDefinition = gameActions(member).get(id);
  const at = Math.max(node.c.time, node.c.inputReadyAt(actionDefinition));
  if (at >= node.c.actionDeadline) return;
  const ready = advance(node, at, ids);
  const action = manualAction(ready, id);
  if (action) return { ready, action };
}

export function play(token, member, id) {
  if (!token.end) {
    token.end = fork(token.ready);
    append(token.end, "action", member, id, token.action);
  }
  return token.end;
}
