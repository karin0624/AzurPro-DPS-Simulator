import {
  type Combat,
  kiboSpecialInput,
  type MarkEvent,
  usesSkillInput,
} from "./combat.ts";
import { actionHits } from "./hits.ts";
import { holdsAnyMarks, markRequestForHit, resolveActions } from "./marks.ts";
import {
  type Action,
  type Actor,
  elements,
  type MarkRequest,
  type Marks,
  type Member,
  type PlannedAction,
} from "./types.ts";

type MarkVisit = {
  member: Member;
  rotation: readonly PlannedAction[];
  special?: Action;
};

export type MarkInput = {
  actor: Actor;
  action: Action;
  at: number;
  events: readonly MarkEvent[];
};

export function markInputs(
  combat: Combat,
  visits: readonly MarkVisit[],
  requirements?: MarkRequest[],
): MarkInput[] {
  const inputs: MarkInput[] = [];
  let active = combat.active;
  let at = combat.time;
  let resumeAt = combat.specialResumeAt;
  let skillAt = combat.inputReadyAt();
  let attackAt = combat.inputReadyAt({ category: "通常攻撃" });
  let resonanceAt = combat.inputReadyAt({ category: "星響スキル" });
  const use = combat.plannedActionInputs();

  const register = (actor: Actor, action: Action) => {
    if (!use(actor, action, at)) return false;
    const hits = actionHits(combat, actor, action, at);
    const events = combat.actionMarkEvents(actor, action, at, hits);
    inputs.push({ actor, action, at, events });
    if (actor !== active?.character.actor) return true;
    const delay = combat.motionInputs(actor, action, hits);
    skillAt = at + delay.skill;
    attackAt = at + delay.attack;
    resonanceAt = skillAt;
    return true;
  };

  for (const { member, rotation, special } of visits) {
    const { actor, onEntry } = member.character;
    if (member !== active) {
      at = Math.max(at, resumeAt, skillAt);
      const previous = active;
      active = member;
      skillAt = attackAt = resonanceAt = at;
      const exit = previous?.character.onExit;
      if (previous && exit) register(previous.character.actor, exit);
      if (onEntry) register(actor, onEntry);
    }
    if (
      special &&
      !member.disabledKibo &&
      register(member.kibo.actor, special)
    ) {
      const timing = kiboSpecialInput(
        member,
        rotation[0],
        at,
        skillAt,
        attackAt,
        combat.timingOverride(member.kibo.actor, special),
      );
      skillAt = timing.skill;
      attackAt = timing.attack;
      resonanceAt = timing.resonance ?? skillAt;
      resumeAt = timing.resumeAt;
    }
    for (const step of rotation) {
      const nextInputAt = (action: Action | undefined) =>
        Math.max(
          at,
          resumeAt,
          resonanceAt,
          action?.category === "星響スキル"
            ? resonanceAt
            : usesSkillInput(action)
              ? skillAt
              : attackAt,
        );
      const resolved =
        requirements && typeof step === "function"
          ? combat.collectMarkRequests(() => resolveActions(combat, step))
          : { plan: resolveActions(combat, step), requests: [] };
      for (const request of resolved.requests) {
        const earliest = Math.max(
          combat.time,
          combat.specialResumeAt,
          combat.inputReadyAt({ category: "星響スキル" }),
          combat.inputReadyAt(request.attack),
        );
        requirements?.push({
          ...request,
          at:
            request.pendingOrder === undefined
              ? request.at + Math.max(0, nextInputAt(request.attack) - earliest)
              : request.at,
        });
      }
      for (const action of resolved.plan) {
        at = nextInputAt(action);
        register(actor, action);
      }
    }
  }
  return inputs;
}

export function markRequestsForInputs(
  combat: Combat,
  inputs: readonly MarkInput[],
  omitReservedGrants = false,
): MarkRequest[] {
  const candidates = inputs.flatMap((input) =>
    input.events.flatMap((event) =>
      event.hit?.consumes ||
      (event.phase === "start" && input.action.heldMarkAlternatives)
        ? [{ input, event }]
        : [],
    ),
  );
  if (!candidates.length) return [];
  const stocks = combat.markStocksAt(
    candidates.map(({ event }) => ({ at: event.at, before: event })),
    inputs.flatMap(({ events }) => events),
    omitReservedGrants,
  );
  return candidates.flatMap(({ input, event }, index) => {
    const { actor, action } = input;
    const before = stocks[index];
    let request = event.hit && markRequestForHit(event.hit, before);
    if (event.phase === "start" && action.heldMarkAlternatives) {
      const needed = action.heldMarkAlternatives;
      const holds = holdsAnyMarks(needed, (element) => before[element]);
      const missing: Marks = {};
      if (!holds)
        for (const element of elements) {
          const count = needed[element];
          if (count) missing[element] = count - before[element];
        }
      request = { missing, consumed: Number(holds) };
    }
    if (!request) return [];
    const occurrence = candidates
      .slice(0, index)
      .filter(
        (previous) =>
          previous.input.actor === actor &&
          previous.input.action.id === action.id &&
          previous.event.phase === event.phase,
      ).length;
    return [
      {
        ...request,
        at: event.at,
        attack: action,
        actorId: actor.id,
        occurrence,
        phase: event.phase,
      },
    ];
  });
}
