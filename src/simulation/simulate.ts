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

function nextSupport(combat: Combat): Visit | undefined {
  return combat.members
    .filter((member) => member !== combat.main)
    .map((member) => supportVisit(combat, member))
    .filter((visit) => visit !== undefined)
    .sort((a, b) => a.priority - b.priority)[0];
}

function performRotation(
  combat: Combat,
  member: Member,
  rotation: () => readonly PlannedAction[],
): void {
  const { actor } = member.character;
  let remaining: readonly PlannedAction[] | undefined;
  while (combat.time < combat.duration && remaining?.length !== 0) {
    if (!combat.inputReady()) {
      combat.wait();
      continue;
    }
    if (member === combat.main && nextSupport(combat)) return;
    const [planned, ...rest] = remaining ?? rotation();
    if (!planned) return;
    const resolved = typeof planned === "function" ? planned(combat) : planned;
    const [action, ...followUps] = Array.isArray(resolved)
      ? resolved
      : [resolved];
    if (action && combat.ready(actor, action)) {
      if (!combat.inputReady(action)) {
        combat.wait();
        continue;
      }
      combat.startAction(member, action);
    }
    remaining = [...followUps, ...rest];
  }
}

export function simulate(scenario: Scenario): Result {
  const combat = new Combat(scenario);
  while (combat.time < scenario.duration) {
    if (!combat.inputReady()) {
      combat.wait();
      continue;
    }
    const before = combat.time;
    const beforeActions = combat.timeline.length;
    const support = nextSupport(combat);

    if (support) {
      const { member, special } = support;
      combat.switchTo(member, { waitForEffects: false });
      if (special) combat.perform(member, member.kibo.actor, special);
      const visit =
        special && !support.rotation ? supportVisit(combat, member) : support;
      const rotation =
        visit?.rotation ??
        (visit?.wantsSkill ? [member.character.normalAttack] : []);
      performRotation(combat, member, () => rotation);
    } else {
      const main = combat.main;
      combat.switchTo(main, { waitForEffects: false });
      if (
        main.kiboPolicy.kind === "main" &&
        combat.ready(main.kibo.actor, main.kibo.special)
      ) {
        combat.perform(main, main.kibo.actor, main.kibo.special);
      }
      performRotation(combat, main, () =>
        main.character.rotation(combat, main),
      );
    }
    if (combat.time === before && combat.timeline.length === beforeActions)
      combat.wait();
  }
  return combat.result();
}
