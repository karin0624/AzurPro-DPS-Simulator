import { Combat } from "./combat.ts";
import {
  type MarkDemand,
  onlyGrantsMarks,
  plannedActions,
  projectMarks,
  resolveActions,
  suppliesMissingMarks,
} from "./marks.ts";
import {
  type Action,
  elements,
  type Member,
  type PlannedAction,
  type Result,
  type Scenario,
} from "./types.ts";

type Visit = {
  member: Member;
  priority: number;
  special?: Action;
  rotation?: readonly PlannedAction[];
  visitsForMarks: boolean;
  wantsSkill: boolean;
};

function mainMarkDemand(
  combat: Combat,
  reenter = false,
): MarkDemand | undefined {
  const main = combat.main;
  const { actor, onEntry, rotation, rotationForMarkDemand } = main.character;
  const entering =
    !!onEntry &&
    (reenter || combat.active !== main) &&
    combat.ready(actor, onEntry);
  const planned =
    rotationForMarkDemand?.(combat, main, entering) ?? rotation(combat, main);
  const actions = plannedActions(combat, actor, planned);
  actions.unshift([main.kibo.actor, main.kibo.special, 0]);
  if (entering) actions.unshift([actor, onEntry, 0]);
  if (combat.active && combat.active !== main) {
    const { actor, onExit } = combat.active.character;
    if (onExit) actions.unshift([actor, onExit, 0]);
  }
  const { missing } = projectMarks(combat, actions);
  if (Object.keys(missing).length) return { actions, missing };
}

function supportVisit(
  combat: Combat,
  member: Member,
  demand: MarkDemand | undefined,
): Visit | undefined {
  const { character, kibo } = member;
  const { actor } = character;
  const wantsFieldTime = character.wantsFieldTime?.(combat, member);
  const rotation =
    wantsFieldTime || demand
      ? character.rotation(combat, member, demand?.missing)
      : [];
  const requestsFieldTime = wantsFieldTime && rotation.length > 0;
  const kiboPlan = kibo.planSupport?.(combat, member);
  const kiboRequestsFieldTime = kiboPlan?.special === "requestFieldTime";
  const availableSpecial =
    kiboPlan?.special && combat.ready(kibo.actor, kibo.special)
      ? kibo.special
      : undefined;
  let visitsForMarks = false;
  if (!requestsFieldTime && demand) {
    const actions = plannedActions(combat, actor, rotation);
    if (availableSpecial) actions.unshift([kibo.actor, availableSpecial, 0]);
    if (combat.active !== member) {
      if (character.onEntry) actions.unshift([actor, character.onEntry, 0]);
      if (character.onExit) actions.push([actor, character.onExit]);
    }
    visitsForMarks =
      actions.length > 0 && suppliesMissingMarks(combat, actions, demand);
  }
  const hasRotation = requestsFieldTime || visitsForMarks;
  const special =
    hasRotation || combat.active === member || kiboRequestsFieldTime
      ? availableSpecial
      : undefined;
  const wantsSkill =
    !!kiboPlan?.triggerSkill && combat.canTriggerKiboSkill(member);
  const plannedRotation =
    hasRotation && rotation.length
      ? rotation
      : visitsForMarks && !special
        ? [character.normalAttack]
        : undefined;

  if (!special && !wantsSkill && !hasRotation) return;
  return {
    member,
    priority:
      wantsSkill || requestsFieldTime || (special && kiboRequestsFieldTime)
        ? 0
        : 1,
    special,
    rotation: plannedRotation,
    visitsForMarks,
    wantsSkill,
  };
}

function nextSupport(
  combat: Combat,
  allowMarkSupply = true,
): Visit | undefined {
  if (
    combat.active === combat.main &&
    combat.main.character.blocksSwitch?.(combat)
  )
    return;
  const main = combat.main;
  const { character } = main;
  const reenter = Boolean(
    allowMarkSupply &&
      combat.active === main &&
      character.onEntry &&
      combat.ready(character.actor, character.onEntry) &&
      character.wantsReentry?.(combat, main),
  );
  const demand = allowMarkSupply ? mainMarkDemand(combat, reenter) : undefined;
  const supports = combat.members.filter((member) => member !== main);
  const visit = supports
    .map((member) => supportVisit(combat, member, demand))
    .filter((visit) => visit !== undefined)
    .sort((a, b) => a.priority - b.priority)[0];
  const [member] = supports;
  if (visit || !reenter || demand || !member) return visit;
  return {
    member,
    priority: 2,
    rotation: [member.character.kiboTrigger ?? member.character.normalAttack],
    visitsForMarks: false,
    wantsSkill: false,
  };
}

function useSupportAction(
  combat: Combat,
  member: Member,
  action: Action,
  visitsForMarks: boolean,
): boolean {
  const { actor } = member.character;
  if (!onlyGrantsMarks(actor, action)) return true;
  const actions = [[actor, action]] as const;
  if (visitsForMarks) {
    const demand = mainMarkDemand(combat);
    return !!demand && suppliesMissingMarks(combat, actions, demand);
  }
  const { stock } = projectMarks(combat, actions);
  return elements.some(
    (element) => stock[element] > combat.countMarks(element),
  );
}

function performRotation(
  combat: Combat,
  member: Member,
  rotation: () => readonly PlannedAction[],
  visitsForMarks = false,
): void {
  const { actor } = member.character;
  let remaining: readonly PlannedAction[] | undefined;
  while (combat.time < combat.duration && remaining?.length !== 0) {
    if (!combat.inputReady()) {
      combat.wait();
      continue;
    }
    if (member === combat.main && nextSupport(combat, remaining === undefined))
      return;
    const [planned, ...rest] = remaining ?? rotation();
    if (!planned) return;
    const [action, ...followUps] = resolveActions(combat, planned);
    if (
      action &&
      combat.ready(actor, action) &&
      (member === combat.main ||
        useSupportAction(combat, member, action, visitsForMarks))
    ) {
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
        special && !support.rotation
          ? supportVisit(combat, member, mainMarkDemand(combat))
          : support;
      const rotation =
        visit?.rotation ??
        (visit?.wantsSkill
          ? [member.character.kiboTrigger ?? member.character.normalAttack]
          : []);
      performRotation(combat, member, () => rotation, visit?.visitsForMarks);
    } else {
      const main = combat.main;
      combat.switchTo(main, { waitForEffects: false });
      if (combat.ready(main.kibo.actor, main.kibo.special)) {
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
