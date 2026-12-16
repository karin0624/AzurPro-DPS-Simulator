import { Combat } from "../combat.ts";
import { BonusCache } from "./buffs.mjs";

// Only a pending callback or the current cast can read a flag again.
function pendingFlags(combat) {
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
    super(scenario, options);
    this.bonusCache = new BonusCache();
    this.damageTotal ??= 0;
  }

  log(actor, memberId, action, category) {
    const entry = Object.freeze({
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

  recordDamage(_entry, _category, input) {
    if (this.reservedOrders) {
      const order = this.currentEventOrder;
      if (!this.reservedOrders.has(order)) return;
      if (input.kind === "normal" && this.directOrder !== order)
        this.directOrder = order;
      else if (input.kind !== "ex") return;
    }
    this.damageTotal = this.totalDamage + this.damageCalculation(input).damage;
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
export function queuedDamage(combat) {
  const deadline = combat.actionDeadline;
  let orders;
  let last;
  for (const event of combat.events) {
    if (event.at > deadline) break;
    if (!event.pendingHit) continue;
    orders ??= new Set();
    orders.add(event.order);
    last = event.at;
  }
  if (!orders) return 0;
  const branch = combat.fork();
  branch.reservedOrders = orders;
  branch.advanceUntil(last);
  return branch.totalDamage - combat.totalDamage;
}
