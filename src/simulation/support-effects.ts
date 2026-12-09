import { animaSupportEffects } from "./anima.ts";
import {
  actionCooldowns,
  type Combat,
  lightOverlimitCooldown,
  second,
} from "./combat.ts";
import {
  equipmentEntrySupportEffects,
  equipmentSupportEffects,
} from "./equipment.ts";
import { actionHits, actionHitsAfterEnd } from "./hits.ts";
import { holdsAnyMarks, type MarkObservation, projectMarks } from "./marks.ts";
import {
  type Action,
  type Actor,
  type DamageElement,
  type Element,
  elements,
  type Hit,
  jointAttackCategory,
  type Member,
  partyTarget,
  type SupportEffect,
  type SupportEffects,
  type TimedAction,
} from "./types.ts";

export type ActionEffect = SupportEffect & { delay: number };
export const supportEntry: Action = { id: "", name: "" };

function effects(
  source: SupportEffects | undefined,
  combat: Combat,
  actor: Actor,
): readonly SupportEffect[] {
  return (typeof source === "function" ? source(combat, actor) : source) ?? [];
}

export function actionSupportEffects(
  combat: Combat,
  actor: Actor,
  action: Action,
  starflash?: "entry" | "exit",
  hits = actionHits(combat, actor, action),
  afterEnd = actionHitsAfterEnd(combat, actor, action),
): ActionEffect[] {
  const end = combat.motionDuration(actor, action, hits);
  const timed = [
    ...effects(action.supportEffects, combat, actor),
    ...(action.partyBuffsOnStart?.(combat, actor) ?? []).map((buff) => ({
      buff,
    })),
    ...(action.partyBuffOnEnd
      ? [{ buff: action.partyBuffOnEnd, at: "end" as const }]
      : []),
    ...equipmentSupportEffects(
      combat,
      actor,
      action,
      starflash,
      hits,
      afterEnd,
    ),
    ...animaSupportEffects(combat, actor, action, starflash, hits, afterEnd),
  ];
  const result: ActionEffect[] = [];
  const append = (effect: SupportEffect, hit?: Hit, offset = 0) => {
    const at = effect.at ?? (hit ? "hit" : "start");
    const matchedHit =
      hit ??
      effect.hit ??
      (at === "hit"
        ? hits[0]
        : typeof at === "number"
          ? hits.find((h) => h.at === at)
          : undefined);
    if (at === "hit" && !matchedHit) return;
    const delay =
      at === "end"
        ? end
        : at === "hit"
          ? (Math.round(offset * second) +
              Math.round((matchedHit?.at ?? 0) * second)) /
            second
          : typeof at === "number"
            ? at + offset
            : 0;
    result.push({ ...effect, at, hit: matchedHit, delay });
  };
  for (const effect of timed) append(effect);
  const hitEffects = effects(actor.damageSupportEffects, combat, actor);
  for (const [offset, group] of [
    [0, hits],
    [end, afterEnd],
  ] as const) {
    for (const hit of group) {
      if (hit.partyBuff) append({ buff: hit.partyBuff }, hit, offset);
      for (const effect of effects(hit.supportEffects, combat, actor))
        append(effect, hit, offset);
      for (const effect of hitEffects) append(effect, hit, offset);
    }
  }
  return result;
}

export function markConsumptionBuff(
  combat: Combat,
  actor: Actor,
  element: Element,
  count: number,
) {
  if (element === "water" || element === "dark") {
    const effect = element === "water" ? "浸没" : "崩壊";
    return {
      id: `${effect}/${combat.resource(effect)}`,
      target: partyTarget,
      duration: 15,
      bonuses:
        element === "water"
          ? { defenseReduction: 0.005 * count }
          : { elementDamageTaken: 0.004 * count },
    };
  }
  if (element === "lightning")
    return {
      id: "雷嵐",
      target: actor.id,
      duration: 15,
      bonuses: { defensePenetration: 0.003 * count },
    };
  if (element === "wood")
    return {
      id: "木のEX",
      target: partyTarget,
      duration: 15,
      bonuses: { exStrengthRate: 0.03 * count },
    };
}

export function supportTargets(
  effect: SupportEffect,
  actor: Actor,
  member: Member,
) {
  if (effect.targets) return effect.targets;
  switch (effect.target) {
    case "self":
      return [actor.id];
    case "field":
      return ["field"];
    case "partner":
      return [member.character.actor.id];
    default:
      return [partyTarget];
  }
}

type Damage = {
  actor: Actor;
  hit: Hit;
  category?: Action["category"];
  element: DamageElement;
  ex?: boolean;
};

type KiboTrigger = { at: number; cast: number; member: Member };

function* automaticKiboActions(
  combat: Combat,
  triggers: KiboTrigger[],
  activeAt: (at: number, cast: number) => Member | undefined,
  deadline: number,
) {
  const cooldownEnds = new Map<string, number>();
  for (const { at, cast, member } of triggers.sort(
    (a, b) => a.at - b.at || a.cast - b.cast,
  )) {
    if (at > deadline || activeAt(at, cast) !== member) continue;
    const { actor, skills } = member.kibo;
    for (const action of skills) {
      const cooldowns = actionCooldowns(actor, action);
      if (
        !combat.ready(actor, action, at) ||
        cooldowns.some(({ id }) => (cooldownEnds.get(id) ?? 0) > at)
      )
        continue;
      for (const { id, duration } of cooldowns)
        cooldownEnds.set(id, at + Math.round(duration * second));
      yield { action, actor, at, cast: cast + 0.5, member, triggerCast: cast };
    }
  }
}

function canProjectEffect(effect: SupportEffect) {
  return (
    effect.at !== "break" &&
    !effect.requiresOwnBreak &&
    effect.cooldown !== lightOverlimitCooldown &&
    !effect.criticalHit
  );
}

function affectsHit(
  { buff }: SupportEffect,
  { actor, category, hit, element, ex }: Damage,
  canDamageStance: boolean,
  broken: boolean,
) {
  if (buff.category && buff.category !== category) return false;
  if (buff.elements && !buff.elements.includes(element)) return false;
  if (buff.duringBreak && !broken) return false;
  if (!ex && hit.multiplier <= 0)
    return (
      canDamageStance &&
      ((buff.bonuses?.breakEfficiency ?? 0) > 0 ||
        (buff.bonuses?.breakTaken ?? 0) > 0)
    );
  if (buff.onDamage && !ex) return true;
  const {
    attackRate = 0,
    flatAttack = 0,
    defenseRate = 0,
    criticalRate = 0,
    criticalDamageBonus = 0,
    exCriticalRate = 0,
    exDamageBonus = 0,
    breakEfficiency = 0,
    breakTaken = 0,
    chargeRecovery: _chargeRecovery,
    cooldownReduction: _cooldownReduction,
    resonanceCooldownReduction: _resonanceCooldownReduction,
    ...damage
  } = buff.bonuses ?? {};
  if (Object.values(damage).some((bonus) => bonus > 0)) return true;
  if (ex)
    return (
      exCriticalRate > 0 ||
      exDamageBonus > 0 ||
      attackRate > 0 ||
      flatAttack > 0
    );
  return (
    (hit.scalesWithDefense
      ? defenseRate > 0
      : attackRate > 0 || flatAttack > 0) ||
    criticalRate > 0 ||
    (criticalDamageBonus > 0 && (actor.bonuses?.criticalRate ?? 0) > 0) ||
    (canDamageStance && (breakEfficiency > 0 || breakTaken > 0))
  );
}

function satisfiesMarks(effect: SupportEffect, marks?: MarkObservation) {
  const required = effect.marks ?? effect.markAlternatives;
  if (effect.grants || effect.consumes) {
    const changed = effect.grants ? marks?.granted : marks?.consumed;
    if (!changed) return false;
    return required
      ? holdsAnyMarks(required, (element) => changed[element] ?? 0)
      : elements.some((element) => (changed[element] ?? 0) > 0);
  }
  if (!required) return true;
  const stock = effect.appliesToHit ? marks?.before : marks?.after;
  return stock && holdsAnyMarks(required, (element) => stock[element]);
}

export function supportEffectsBeforeHit(
  combat: Combat,
  actions: readonly TimedAction[],
  recipients: readonly Actor[],
  deadline = combat.actionDeadline,
  providers?: readonly Actor[],
): number {
  if (!recipients.length) return 0;
  return projectSupportEffects(combat, actions, recipients, deadline).score(
    providers,
  );
}

export type SupportEffectCoverage = (
  hit: string,
  effect: SupportEffect,
  targets: readonly string[],
) => boolean;

type SupportEffectStacks = (
  hit: string,
  effect: SupportEffect,
  targets: readonly string[],
) => number;

export function preservesSupportCoverage(
  combat: Combat,
  baselineActions: readonly TimedAction[],
  delayedActions: readonly TimedAction[],
  recipients: readonly Actor[],
  baselineDeadline: number,
  delayedDeadline: number,
): boolean {
  const baseline = projectSupportEffects(
    combat,
    baselineActions,
    recipients,
    baselineDeadline,
  );
  let delayed: ReturnType<typeof projectSupportEffects> | undefined;
  return baseline.isPreservedBy((hit, effect, targets) => {
    delayed ??= projectSupportEffects(
      combat,
      delayedActions,
      recipients,
      delayedDeadline,
    );
    return delayed.stacksAtHit(hit, effect, targets);
  });
}

export function projectSupportEffects(
  combat: Combat,
  actions: readonly TimedAction[],
  recipients: readonly Actor[],
  deadline: number,
) {
  const pending = [...combat.pendingHits(deadline)];
  const observed = new Map<
    number,
    Map<number | "start" | "end", MarkObservation>
  >();
  const pendingMarks = new Map<number, MarkObservation>();
  projectMarks(combat, actions, {
    deadline,
    pursuitThrough: 0,
    recipient: combat.main,
    observe: ({ cast, phase, pendingOrder }, marks) => {
      if (pendingOrder !== undefined) pendingMarks.set(pendingOrder, marks);
      if (cast === undefined || phase === undefined) return;
      if (!observed.has(cast)) observed.set(cast, new Map());
      observed.get(cast)?.set(phase, marks);
    },
  });

  const affected = new Set(recipients);
  const hits: {
    id: string;
    cast: number;
    at: number;
    damage: Damage;
    marks?: MarkObservation;
  }[] = [];
  const effects: {
    cast: number;
    at: number;
    source: Actor;
    effect: SupportEffect;
    targets: readonly string[];
    pendingOrder?: number;
    triggerCast?: number;
  }[] = [];
  const occurrences = new Map<string, number>();
  const nextActionKey = (actor: Actor, action: Action) => {
    const id = JSON.stringify([actor.id, action.id]);
    const occurrence = occurrences.get(id) ?? 0;
    occurrences.set(id, occurrence + 1);
    return `${id}/${occurrence}`;
  };
  const triggers: KiboTrigger[] = [];
  for (const [index, event] of pending.entries()) {
    const { actor, action, at, hit, member, pendingOrder } = event;
    const cast = index - pending.length;
    const marks = pendingMarks.get(pendingOrder);
    if (event.triggersKibo && member.kibo.skills.length)
      triggers.push({ at, cast, member });
    if (affected.has(actor) && hit.multiplier > 0)
      hits.push({
        id: `pending/${pendingOrder}`,
        cast,
        at,
        marks,
        damage: { actor, category: action.category, hit, element: hit.element },
      });
    if (marks) {
      for (const element of elements) {
        const count = marks.consumed[element];
        const buff =
          count && markConsumptionBuff(combat, actor, element, count);
        if (buff)
          effects.push({
            cast,
            at,
            source: actor,
            effect: { buff, at: "hit" },
            targets: [buff.target],
            pendingOrder,
          });
      }
    }
    for (const effect of event.conditionalEffects ?? []) {
      if (
        effect.requiresOwnBreak ||
        effect.criticalHit ||
        effect.cooldown === lightOverlimitCooldown ||
        !satisfiesMarks(effect, marks)
      )
        continue;
      effects.push({
        cast,
        at,
        source: actor,
        effect,
        targets: supportTargets(effect, actor, member),
        pendingOrder,
      });
    }
  }
  const swaps: { cast: number; at: number; member: Member }[] = [];
  const activeAt = (at: number, cast: number) =>
    swaps.findLast(
      (swap) => swap.at < at || (swap.at === at && swap.cast <= cast),
    )?.member ?? combat.active;
  const clock = combat.projectBattleClock();
  let nextStart = combat.time;
  for (const [cast, [actor, action, offset, , , active]] of actions.entries()) {
    const member = combat.members.find(
      ({ character, kibo }) =>
        actor === character.actor || actor === kibo.actor,
    );
    if (!member || !combat.ready(actor, action)) continue;
    const start =
      offset === undefined
        ? nextStart
        : combat.time + Math.round(offset * second);
    if (start >= deadline) continue;
    clock.applyAction(start, combat.clockAction(actor, action));
    const actionHitList = actionHits(combat, actor, action);
    const duration = Math.round(
      combat.motionDuration(actor, action, actionHitList) * second,
    );
    const afterEnd = actionHitsAfterEnd(combat, actor, action);
    const allHits = [...actionHitList, ...afterEnd];
    const actionKey = affected.has(actor) ? nextActionKey(actor, action) : "";
    const mark = (phase: number | "start" | "end") =>
      observed.get(cast)?.get(phase);
    const starflash =
      action === member.character.onEntry
        ? "entry"
        : action === member.character.onExit
          ? "exit"
          : undefined;
    swaps.push({ cast, at: start, member: active ?? member });
    const firstHit = actionHitList[0];
    if (
      actor === member.character.actor &&
      action.category !== jointAttackCategory &&
      starflash !== "exit" &&
      firstHit &&
      !member.disabledKibo &&
      member.kibo.skills.length
    )
      triggers.push({
        at: start + Math.round(firstHit.at * second),
        cast,
        member,
      });
    const add = (effect: SupportEffect, at: number) => {
      effects.push({
        cast,
        at,
        source: actor,
        effect,
        targets: supportTargets(effect, actor, member),
      });
    };
    for (const [index, hit] of allHits.entries()) {
      const at =
        start +
        (index >= actionHitList.length ? duration : 0) +
        Math.round(hit.at * second);
      const marks = mark(index);
      if (
        actionKey &&
        (hit.multiplier > 0 || (hit.breakMultiplier ?? 0) > 0 || hit.consumes)
      )
        hits.push({
          id: `${actionKey}/${index}`,
          cast,
          at,
          marks,
          damage: {
            actor,
            category: action.category,
            hit,
            element: hit.element,
          },
        });
      for (const element of elements) {
        const count = marks?.consumed[element];
        const buff =
          count && markConsumptionBuff(combat, actor, element, count);
        if (buff) add({ buff, targets: [buff.target], at: "hit" }, at);
      }
    }
    const descriptors =
      action === supportEntry
        ? equipmentEntrySupportEffects(combat, actor).map((effect) => ({
            ...effect,
            at: "start" as const,
            delay: 0,
          }))
        : actionSupportEffects(
            combat,
            actor,
            action,
            starflash,
            actionHitList,
            afterEnd,
          );
    for (const effect of descriptors) {
      if (!canProjectEffect(effect)) continue;
      const index = effect.hit ? allHits.indexOf(effect.hit) : -1;
      const phase =
        index >= 0
          ? index
          : effect.at === "start" || effect.at === "end"
            ? effect.at
            : undefined;
      if (satisfiesMarks(effect, phase === undefined ? undefined : mark(phase)))
        add(effect, start + Math.round(effect.delay * second));
    }
    nextStart = Math.max(nextStart, start + duration);
  }

  for (const {
    action,
    actor,
    at,
    cast,
    member,
    triggerCast,
  } of automaticKiboActions(combat, triggers, activeAt, deadline)) {
    const actionHitList = actionHits(combat, actor, action);
    const afterEnd = actionHitsAfterEnd(combat, actor, action);
    const lastIssued = swaps.findLast(
      (swap) => swap.at < at || (swap.at === at && swap.cast < cast),
    )?.cast;
    const hitCast = Math.max(cast, (lastIssued ?? -1) + 0.5);
    if (affected.has(actor)) {
      const actionKey = nextActionKey(actor, action);
      let index = 0;
      for (const [offset, group] of [
        [0, actionHitList],
        [combat.motionDuration(actor, action, actionHitList), afterEnd],
      ] as const) {
        for (const hit of group) {
          if (hit.multiplier > 0 || hit.breakMultiplier)
            hits.push({
              id: `${actionKey}/${index}`,
              cast: hitCast,
              at:
                at + Math.round(offset * second) + Math.round(hit.at * second),
              damage: {
                actor,
                category: action.category,
                hit,
                element: hit.element,
              },
            });
          index++;
        }
      }
    }
    for (const effect of actionSupportEffects(
      combat,
      actor,
      action,
      undefined,
      actionHitList,
      afterEnd,
    )) {
      if (!canProjectEffect(effect) || !satisfiesMarks(effect)) continue;
      effects.push({
        cast: effect.at === "start" ? cast : hitCast,
        at: at + Math.round(effect.delay * second),
        source: actor,
        effect,
        targets: supportTargets(effect, actor, member),
        triggerCast,
      });
    }
  }

  const qualified: typeof effects = [];
  const qualifiedByBuff = new Map<string, typeof effects>();
  const brokenAt = (at: number) => combat.isBrokenAt(at, clock);
  const priorStacks = (id: string, target: string, at: number) =>
    combat.supportBuffStacksAt(id, target, at, false, clock);
  for (const current of effects.sort(
    (a, b) => a.at - b.at || a.cast - b.cast,
  )) {
    const { at, cast, source, effect } = current;
    const { buff, cooldown, requiresBuff } = effect;
    const active = activeAt(at, cast)?.character.actor;
    if (
      at > deadline ||
      (effect.requiresField && active !== source) ||
      (effect.requiresBreak && !brokenAt(at)) ||
      (cooldown && !combat.effectReady(cooldown, at))
    )
      continue;
    if (requiresBuff) {
      const target = requiresBuff.target === "self" ? source.id : partyTarget;
      const required = requiresBuff.stacks ?? 1;
      const belongs = (id: string) =>
        id === target || (id === "field" && active?.id === target);
      let stacks = 0;
      let expiresAt = 0;
      for (const known of qualifiedByBuff.get(requiresBuff.id) ?? []) {
        if (known.effect.appliesToHit || !known.targets.some(belongs)) continue;
        const elapsed = clock.elapsedAt(known.at);
        const prior = Math.max(
          elapsed < expiresAt ? stacks : 0,
          priorStacks(requiresBuff.id, target, known.at),
        );
        stacks = Math.min(
          prior + (known.effect.stacks ?? 1),
          known.effect.buff.maxStacks ?? 1,
        );
        expiresAt = elapsed + known.effect.buff.duration * second;
      }
      if (
        Math.max(
          clock.elapsedAt(at) < expiresAt ? stacks : 0,
          priorStacks(requiresBuff.id, target, at),
        ) < required
      )
        continue;
    }
    qualified.push(current);
    const sameBuff = qualifiedByBuff.get(buff.id);
    if (sameBuff) sameBuff.push(current);
    else qualifiedByBuff.set(buff.id, [current]);
  }

  type ProjectedHit = (typeof hits)[number];
  const targetsHit = (target: string, { at, cast, damage }: ProjectedHit) =>
    target === partyTarget ||
    target === damage.actor.id ||
    (target === "field" &&
      activeAt(at, cast)?.character.actor === damage.actor);
  const affectsDamage = (effect: SupportEffect, hit: ProjectedHit) => {
    const { at, damage, marks } = hit;
    const broken = brokenAt(at);
    const canDamageStance =
      combat.hasBreakBonus &&
      !broken &&
      (damage.actor.breakValue ?? 0) > 0 &&
      ((damage.hit.breakMultiplier ?? 0) > 0 ||
        (((damage.hit.breakMultiplierPerMark ?? 0) > 0 ||
          (damage.hit.breakMultiplierOnConsume ?? 0) > 0) &&
          elements.some((element) => marks?.consumed[element])));
    return (
      affectsHit(effect, damage, canDamageStance, broken) ||
      elements.some(
        (element) =>
          marks?.consumed[element] &&
          affectsHit(
            effect,
            { ...damage, element, category: undefined, ex: true },
            false,
            broken,
          ),
      )
    );
  };
  const reachesHit = (
    { at, cast, effect, targets }: (typeof effects)[number],
    hit: ProjectedHit,
  ) => {
    if (hit.at > deadline || hit.at < at) return false;
    const { buff } = effect;
    if (effect.appliesToHit) {
      if (cast !== hit.cast || effect.hit !== hit.damage.hit) return false;
    } else if (
      clock.elapsedAt(hit.at) >= clock.elapsedAt(at) + buff.duration * second ||
      (hit.at === at &&
        (hit.cast < cast || (hit.cast === cast && effect.at !== "start")))
    ) {
      return false;
    }
    return (
      targets.some((target) => targetsHit(target, hit)) &&
      affectsDamage(effect, hit)
    );
  };

  const hitsById = new Map(hits.map((hit) => [hit.id, hit]));
  const isRelevant = (
    hit: ProjectedHit,
    effect: SupportEffect,
    targets: readonly string[],
  ) =>
    targets.some((target) => targetsHit(target, hit)) &&
    affectsDamage(effect, hit);
  const appliedStacks = (
    hit: ProjectedHit,
    effect: SupportEffect,
    targets: readonly string[],
  ) => {
    const { buff } = effect;
    let stacks = Math.max(
      0,
      ...targets
        .filter((target) => targetsHit(target, hit))
        .map((target) => priorStacks(buff.id, target, hit.at)),
    );
    const maxStacks = buff.maxStacks ?? 1;
    for (const other of qualifiedByBuff.get(buff.id) ?? []) {
      if (stacks >= maxStacks) break;
      if (!reachesHit(other, hit)) continue;
      stacks += other.effect.stacks ?? 1;
    }
    return Math.min(stacks, maxStacks);
  };
  const stacksAtHit: SupportEffectStacks = (id, effect, targets) => {
    const hit = hitsById.get(id);
    return hit && hit.at <= deadline && isRelevant(hit, effect, targets)
      ? appliedStacks(hit, effect, targets)
      : 0;
  };
  const covers: SupportEffectCoverage = (id, effect, targets) => {
    const hit = hitsById.get(id);
    return (
      !!hit &&
      (!isRelevant(hit, effect, targets) ||
        (hit.at <= deadline ? appliedStacks(hit, effect, targets) : 0) >=
          (effect.buff.maxStacks ?? 1))
    );
  };
  const isPreservedBy = (delayed: SupportEffectStacks) => {
    const buffs = [
      ...Array.from(combat.supportBuffs(), (buff) => ({
        effect: { buff },
        targets: [buff.target],
      })),
      ...qualified,
    ];
    return hits.every(({ id }) =>
      buffs.every(({ effect, targets }) => {
        const stacks = stacksAtHit(id, effect, targets);
        return !stacks || delayed(id, effect, targets) >= stacks;
      }),
    );
  };
  function score(
    providers?: readonly Actor[],
    reference?: SupportEffectCoverage,
    kiboTrigger?: {
      casts: readonly number[];
      withoutTrigger: SupportEffectCoverage;
    },
  ): number {
    const applied = new Set<string>();
    for (const current of qualified) {
      const { effect, source, targets, pendingOrder, triggerCast } = current;
      if (
        (providers &&
          (pendingOrder !== undefined || !providers.includes(source))) ||
        (kiboTrigger &&
          (triggerCast === undefined ||
            !kiboTrigger.casts.includes(triggerCast)))
      )
        continue;
      const { buff } = effect;
      for (const hit of hits) {
        if (
          reachesHit(current, hit) &&
          targets.some(
            (target) =>
              targetsHit(target, hit) &&
              priorStacks(buff.id, target, hit.at) < (buff.maxStacks ?? 1),
          ) &&
          !reference?.(hit.id, effect, targets) &&
          !kiboTrigger?.withoutTrigger(hit.id, effect, targets)
        )
          applied.add(JSON.stringify([hit.cast, buff.id]));
      }
    }
    return applied.size;
  }
  return { score, covers, stacksAtHit, isPreservedBy };
}
