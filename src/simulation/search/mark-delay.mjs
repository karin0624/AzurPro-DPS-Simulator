import { gameActions, primitiveChoices } from "../characters/combos.mjs";
import { usesSkillInput, wantedMarks } from "../combat.ts";
import { actionHits } from "../hits.ts";
import { consumedMarkCount, holdsAnyMarks } from "../marks.ts";

function markUse(request, stock) {
  if (request.held)
    return Number(holdsAnyMarks(request.held, (element) => stock[element]));
  return consumedMarkCount(request.hit, stock);
}

function projectComboInputs(c, member, remainingIds, previous) {
  const definitions = gameActions(member);
  const inputs = [];
  const clock = c.battleClock.fork();
  const source = member.character.actor;
  let next;
  for (const id of remainingIds) {
    const action =
      primitiveChoices(c, member, previous).find((p) => p.id === id)?.action ??
      definitions.get(id);
    if (!action) break;
    const nextInput = usesSkillInput(action) ? next?.skill : next?.attack;
    const at = nextInput ?? Math.max(c.time, c.inputReadyAt(action));
    if (at >= clock.deadline) break;
    clock.applyAction(at, c.clockAction(source, action));
    const hits = actionHits(c, source, action, at);
    inputs.push({
      at,
      action,
      events: c.actionMarkEvents(source, action, at, hits),
    });
    next = c.inputTimesAfterAction(source, action, hits, at);
    previous = id;
  }
  return { inputs, deadline: clock.deadline };
}

function collectMarkRequests(c, member, remainingIds, previous) {
  const requests = [];
  let deadline = c.actionDeadline;
  const comboEvents = [];
  const castAt = new Map();
  if (remainingIds.length) {
    const { inputs, deadline: projectedDeadline } = projectComboInputs(
      c,
      member,
      remainingIds,
      previous,
    );
    deadline = projectedDeadline;
    for (const input of inputs) {
      if (input.at >= deadline) break;
      for (const event of input.events) {
        if (event.at > deadline) continue;
        comboEvents.push(event);
        castAt.set(event, input.at);
        const held =
          event.phase === "start" && input.action.heldMarkAlternatives;
        if (held || event.hit?.consumes)
          requests.push({ at: event.at, before: event, held, hit: event.hit });
      }
    }
  }
  for (const e of c.events) {
    if (e.at > deadline) break;
    if (e.markHit?.consumes)
      requests.push({ at: e.at, pendingOrder: e.order, hit: e.markHit });
  }
  return { requests, comboEvents, castAt };
}

function markConflicts(requests, reserved, immediate, changed) {
  const conflicts = [];
  for (const [i, request] of requests.entries()) {
    const baseline = reserved[i];
    const count = markUse(request, baseline);
    if (count <= markUse(request, immediate[i])) continue;
    const wanted = request.held || wantedMarks(request.hit, baseline);
    if (
      changed.some(
        ({ order, at, element }) =>
          wanted[element] &&
          baseline[element] > immediate[i][element] &&
          (at < request.at ||
            (at === request.at &&
              (request.pendingOrder === undefined ||
                order < request.pendingOrder))),
      )
    )
      conflicts.push({ i, count });
  }
  return conflicts;
}

/** @see [Mark conflicts](../../../docs/specs/simulation.md#同時刻の処理順) */
export function specialDelay(c, remainingIds, previous) {
  const member = c.active;
  if (
    !member ||
    member.disabledKibo ||
    !c.events.some((e) => e.repeatsMark && e.at > c.time)
  )
    return;

  const { actor, special } = member.kibo;
  const specialEvents = c.actionMarkEvents(actor, special, c.time);
  if (!specialEvents.length) return;
  const { requests, comboEvents, castAt } = collectMarkRequests(
    c,
    member,
    remainingIds,
    previous,
  );
  if (!requests.length) return;
  const repeats = [];
  const reserved = c.markStocksAt(
    requests,
    comboEvents,
    false,
    (order, at, element) => repeats.push({ order, at, element }),
  );
  if (!repeats.length) return;

  const changed = [];
  let index = 0;
  const immediate = c.markStocksAt(
    requests,
    [...specialEvents, ...comboEvents],
    false,
    (_order, _at, obtained) => {
      const repeat = repeats[index++];
      if (repeat.element && repeat.element !== obtained) changed.push(repeat);
    },
  );
  if (!changed.length) return;
  const conflicts = markConflicts(requests, reserved, immediate, changed);
  if (!conflicts.length) return;

  for (const at of new Set(repeats.map((repeat) => repeat.at))) {
    const delayed = c.markStocksAt(requests, [
      ...comboEvents.filter((event) => castAt.get(event) < at),
      ...c.actionMarkEvents(actor, special, at),
      ...comboEvents.filter((event) => castAt.get(event) >= at),
    ]);
    if (
      conflicts.every(
        ({ i, count }) => markUse(requests[i], delayed[i]) >= count,
      )
    )
      return at;
  }
}
