import { addBattleBonuses, buffApplies } from "../combat.ts";
import { second } from "../timing.ts";

function sameList(a, b) {
  return (
    a === b ||
    (a &&
      b &&
      a.length === b.length &&
      a.every((value, index) => value === b[index]))
  );
}

function sameBonuses(a, b) {
  if (a === b) return true;
  if (!a || !b) return false;
  const keys = Object.keys(a);
  return (
    sameList(keys, Object.keys(b)) &&
    keys.every((key) => Object.is(a[key], b[key]))
  );
}

function isRefresh(before, effect, count, elapsed) {
  return (
    before &&
    before.expiresAt > elapsed &&
    elapsed + effect.duration * second >= before.expiresAt &&
    Math.min(before.stacks + count, effect.maxStacks ?? 1) === before.stacks &&
    before.category === effect.category &&
    before.duringBreak === effect.duringBreak &&
    before.duringDamageOverTime === effect.duringDamageOverTime &&
    before.directOnly === effect.directOnly &&
    sameList(before.elements, effect.elements) &&
    sameBonuses(before.bonuses, effect.bonuses)
  );
}

function bonusKey(bonuses) {
  return Object.keys(bonuses)
    .map((key) => {
      const value = bonuses[key];
      return `${key}:${Object.is(value, -0) ? "-0" : value}`;
    })
    .join(",");
}

function markKey(marks, keys) {
  const { fire, water, dark, ice, lightning, wood } = marks;
  if (keys) {
    const critical = keys.includes("criticalRate") ? lightning : 0;
    const exCritical = keys.includes("exCriticalRate") ? wood : 0;
    return `${critical},${exCritical}`;
  }
  return `${fire},${water},${dark},${ice},${lightning},${wood}`;
}

class SharedBonuses {
  byBuff = new WeakMap();
  contributions = new Map();
  byActor = new WeakMap();
  groups = 0;
  values = 0;

  contribution(buff, selection, keys) {
    let variants = this.byBuff.get(buff);
    if (!variants) {
      variants = new Map();
      this.byBuff.set(buff, variants);
    }
    const known = variants.get(selection);
    if (known) return known;
    const bonuses = {};
    addBattleBonuses(bonuses, buff.bonuses ?? {}, buff.stacks, keys);
    const key = bonusKey(bonuses);
    let result = this.contributions.get(key);
    if (!result) {
      result = { id: this.contributions.size, terms: Object.entries(bonuses) };
      this.contributions.set(key, result);
    }
    variants.set(selection, result);
    return result;
  }

  group(actor, selection, element, contributions) {
    let groups = this.byActor.get(actor);
    if (!groups) {
      groups = new Map();
      this.byActor.set(actor, groups);
    }
    const ids = contributions.map((item) => item.id).join(",");
    const key = `${selection}/${element ?? ""}/${ids}`;
    let group = groups.get(key);
    if (!group) {
      // Preserve addition order within each stat, including rounding at charge thresholds.
      const terms = contributions.flatMap((item) => item.terms);
      group = { terms, values: new Map() };
      // Both cache caps limit retained memory. A miss must still compute the full bonus.
      if (this.groups < 100_000) {
        groups.set(key, group);
        this.groups++;
      }
    }
    return group;
  }
}

export class BonusCache {
  constructor(shared = new SharedBonuses(), contexts = new Map()) {
    this.shared = shared;
    this.contexts = contexts;
  }

  fork() {
    return new BonusCache(this.shared, new Map(this.contexts));
  }

  update(combat, effect, count) {
    const before = combat.buffs.get(`${effect.target}:${effect.id}`);
    if (!isRefresh(before, effect, count, combat.battleTime))
      this.invalidate(before, effect);
  }

  invalidate(before, after) {
    for (const [key, { query }] of this.contexts) {
      if (
        (before && buffApplies(before, query)) ||
        (after && buffApplies(after, query))
      )
        this.contexts.delete(key);
    }
  }

  context(combat, actor, query, keys, selection, elapsed) {
    const contributions = [];
    let until = Infinity;
    for (const buff of combat.buffs.values()) {
      if (buff.expiresAt <= elapsed || !buffApplies(buff, query)) continue;
      until = Math.min(until, buff.expiresAt);
      contributions.push(this.shared.contribution(buff, selection, keys));
    }
    const elementBase =
      query.element && !keys
        ? (actor.elementBonuses?.[query.element] ?? 0)
        : undefined;
    const group = this.shared.group(
      actor,
      selection,
      elementBase,
      contributions,
    );
    return { actor, query, group, from: elapsed, until };
  }

  get(combat, actor, options, keys) {
    const elapsed = combat.battleTime;
    const query = combat.bonusQuery(actor, options);
    const {
      actorId,
      element,
      category,
      excludeBuff,
      broken,
      damageOverTime,
      periodic,
    } = query;
    const selection = keys ? keys.join(",") : "*";
    const flags =
      (broken ? 1 : 0) | (damageOverTime ? 2 : 0) | (periodic ? 4 : 0);
    const key = [
      actorId,
      element,
      category,
      excludeBuff === undefined ? "-" : `+${excludeBuff}`,
      selection,
      flags,
    ].join("\0");
    let context = this.contexts.get(key);
    if (
      !context ||
      context.actor !== actor ||
      elapsed < context.from ||
      elapsed >= context.until
    ) {
      context = this.context(combat, actor, query, keys, selection, elapsed);
      this.contexts.set(key, context);
    }
    const { group } = context;
    const marks = markKey(combat.marks, keys);
    const intrinsic = actor.combatBonuses?.(combat, actor);
    const index = intrinsic ? `${marks}/${bonusKey(intrinsic)}` : marks;
    const cached = group.values.get(index);
    if (cached) return { ...cached };
    const bonuses = combat.baseBonuses(actor, element, keys);
    if (intrinsic) addBattleBonuses(bonuses, intrinsic, 1, keys);
    for (const [stat, amount] of group.terms)
      bonuses[stat] = (bonuses[stat] ?? 0) + amount;
    if (this.shared.values < 200_000) {
      group.values.set(index, { ...bonuses });
      this.shared.values++;
    }
    return bonuses;
  }
}
