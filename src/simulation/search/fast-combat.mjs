import { Combat } from "../combat.ts";
import { calculateDamage } from "../damage.ts";
import { Branches } from "../verified/Branches.js";
import { BonusCache } from "./buffs.mjs";

// Only a pending callback or the current cast can read a flag again.
function pendingFlags(combat) {
  if (!combat.castFlags.size) return new Set();
  const live = new Set(combat.events.map((event) => event.cast));
  live.add(combat.entryIndex);
  const flags = new Set();
  for (const flag of combat.castFlags) {
    const cast = flag.slice(0, flag.indexOf("/"));
    if (cast === "undefined" || live.has(Number(cast))) flags.add(flag);
  }
  return flags;
}

/** @see [Replay](../../../docs/specs/simulation.md#集計) */
const ignoredMarks = new Proxy(Object.create(null), { set: () => true });
const noDamageEvents = Object.freeze([]);

class FastCombat extends Combat {
  constructor(scenario, options) {
    super(scenario, { ...options, trace: false });
    this.searching = true;
    this.bonusCache = new BonusCache();
    this.directDamage = new WeakMap();
    this.damageTotal ??= 0;
  }

  log(actor, memberId, action, category) {
    const entry = Object.freeze({
      index: this.timeline.length,
      at: this.time,
      actor,
      memberId,
      action,
      category,
      marks: ignoredMarks,
      damage: 0,
      damageEvents: noDamageEvents,
    });
    this.timeline.push(entry);
    return entry;
  }

  get totalDamage() {
    return this.damageTotal ?? 0;
  }

  recordDamage(entry, _category, input, actionCategory) {
    // Earlier casts still apply their effects, but were scored when selected.
    if (entry.index < this.firstCast) return;
    if (this.reservedOrders) {
      const order = this.currentEventOrder;
      if (!this.reservedOrders.has(order)) return;
      if (
        input.kind === "normal" &&
        (actionCategory !== undefined || this.directOrder !== order)
      )
        this.directOrder = order;
      else if (input.kind !== "ex") return;
    }
    this.applyDamageModifiers(input);
    this.damageTotal = this.totalDamage + this.damageFor(input);
  }

  damageFor(input) {
    if (input.kind !== "normal" || input.defense || !this.directDamage)
      return calculateDamage(input);

    const {
      bonuses,
      actor,
      element,
      multiplier,
      breakMultiplier,
      pursuitStacks,
    } = input;
    const known = this.directDamage.get(bonuses);
    if (
      known &&
      known.actor === actor &&
      known.element === element &&
      known.multiplier === multiplier &&
      known.breakMultiplier === breakMultiplier &&
      known.pursuitStacks === pursuitStacks
    )
      return known.damage;

    const damage = calculateDamage(input);
    this.directDamage.set(bonuses, {
      actor,
      element,
      multiplier,
      breakMultiplier,
      pursuitStacks,
      damage,
    });
    return damage;
  }

  buff(effect, count = 1) {
    if (effect.bonuses?.chargeRecovery !== undefined)
      this.hasRecoveryBuff = true;
    if (count) this.bonusCache?.update(this, effect, count);
    return super.buff(effect, count);
  }

  removeBuff(id, target) {
    const before = this.buffs.get(`${target}:${id}`);
    if (before) this.bonusCache?.invalidate(before);
    return super.removeBuff(id, target);
  }

  bonuses(actor, options = {}, keys) {
    if (!this.bonusCache) return super.bonuses(actor, options, keys);
    if (
      !this.hasRecoveryBuff &&
      !actor.combatBonuses &&
      keys?.length === 1 &&
      keys[0] === "chargeRecovery"
    )
      return { chargeRecovery: actor.bonuses?.chargeRecovery ?? 0 };
    return this.bonusCache.get(this, actor, options, keys);
  }

  forkTimeline() {
    return this.timeline.slice();
  }

  forkCastFlags() {
    return pendingFlags(this);
  }

  fork() {
    const branch = super.fork();
    branch.bonusCache = this.bonusCache.fork();
    return branch;
  }
}

export function createFastCombat(scenario, options) {
  return new FastCombat(scenario, options);
}

/** @see [Scoring](../../../docs/specs/simulation.md#ダメージの比較と確定) */
export function queuedDamage(combat, exclusive) {
  const deadline = combat.actionDeadline;
  let orders;
  let last;
  for (const event of combat.events) {
    if (event.at > deadline) break;
    if (!event.pendingHit || event.cast < combat.firstCast) continue;
    orders ??= new Set();
    orders.add(event.order);
    last = event;
  }
  if (!orders) return 0;
  const prior = combat.totalDamage;
  const branch = Branches.NeedsCopy(exclusive, true) ? combat.fork() : combat;
  branch.reservedOrders = orders;
  branch.lastReservedOrder = last.order;
  branch.advanceUntil(last.at);
  return branch.totalDamage - prior;
}
