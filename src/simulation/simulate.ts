import { Combat } from "./combat.ts";
import type {
  Action,
  Member,
  PlannedAction,
  Result,
  Scenario,
} from "./types.ts";

type Visit = {
  member: Member;
  priority: number;
  special?: Action;
  rotation?: readonly PlannedAction[];
  wantsSkill: boolean;
};

function supportVisit(combat: Combat, member: Member): Visit | undefined {
  const { character, policy, kibo, kiboPolicy } = member;
  const { actor } = character;
  const missing = (effects: readonly string[]) =>
    effects.some(
      (effect) =>
        !combat.hasBuff(effect) &&
        !combat.hasBuff(effect, actor.id) &&
        !combat.hasBuff(effect, kibo.actor.id),
    );
  const wantsBuff = policy.kind === "maintainBuff" && missing(policy.effects);
  const wantsMarks =
    policy.kind === "supplyMarks" &&
    policy.supplies.some((element) => {
      const demand = combat.main.character.wantedMarks?.(combat)[element] ?? 0;
      return combat.countMarks(element) < demand;
    });

  const rotation =
    wantsBuff || wantsMarks ? character.rotation(combat, member) : [];

  const onField = combat.active === member || rotation.length > 0;
  const wantsSpecial =
    combat.ready(kibo.actor, kibo.special) &&
    ((kiboPolicy.kind === "whileActive" && onField) ||
      (kiboPolicy.kind === "maintainBuff" &&
        (!kiboPolicy.specialWhileActive || onField) &&
        missing(kiboPolicy.specialEffects ?? [])));
  const wantsSkill =
    kiboPolicy.kind === "maintainBuff" &&
    missing(kiboPolicy.skillEffects ?? []) &&
    combat.canTriggerKiboSkill(member);

  if (!wantsSpecial && !wantsSkill && rotation.length === 0) return;
  return {
    member,
    priority:
      wantsSkill ||
      (wantsBuff && rotation.length > 0) ||
      (wantsSpecial &&
        kiboPolicy.kind === "maintainBuff" &&
        !kiboPolicy.specialWhileActive)
        ? 0
        : 1,
    special: wantsSpecial ? kibo.special : undefined,
    rotation: rotation.length ? rotation : undefined,
    wantsSkill,
  };
}

export function simulate(scenario: Scenario): Result {
  const combat = new Combat(scenario);
  while (combat.time < scenario.duration) {
    const before = combat.time;
    const beforeActions = combat.timeline.length;
    const support = combat.members
      .filter((member) => member !== combat.main)
      .map((member) => supportVisit(combat, member))
      .filter((visit) => visit !== undefined)
      .sort((a, b) => a.priority - b.priority)[0];

    if (support) {
      const { member, special } = support;
      combat.switchTo(member);
      if (special) combat.perform(member, member.kibo.actor, special);
      const visit =
        special && !support.rotation ? supportVisit(combat, member) : support;
      const rotation =
        visit?.rotation ??
        (visit?.wantsSkill ? [member.character.normalAttack] : []);
      for (const action of rotation)
        combat.perform(member, member.character.actor, action);
    } else {
      const main = combat.main;
      combat.switchTo(main);
      if (
        main.kiboPolicy.kind === "main" &&
        combat.ready(main.kibo.actor, main.kibo.special)
      ) {
        combat.perform(main, main.kibo.actor, main.kibo.special);
      }
      for (const action of main.character.rotation(combat, main)) {
        combat.perform(main, main.character.actor, action);
      }
    }
    if (combat.time === before && combat.timeline.length === beforeActions)
      combat.wait();
  }
  return combat.result();
}
