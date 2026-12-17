import { add, less } from "../arithmetic.ts";
import { lightMarkCharge, markLimit } from "../combat.ts";
import { hanpukuChargeRecovery } from "../equipment.ts";
import { energyBodyChargeRecovery } from "../kibo-traits.ts";
import { Pruning } from "../verified/Pruning.js";

function groupSettings(c, group) {
  const { actor, member } = group;
  const effects = member.character.combos?.inputBounds?.charge;
  if (
    !effects ||
    actor.combatBonuses ||
    c.animaFor(actor)?.id === "will-of-the-stars" ||
    member.kibo.skills.some((skill) => skill.name === "種まきの季節")
  )
    return null;

  let bonuses = 0;
  for (const buff of c.buffs.values())
    bonuses +=
      Math.max(0, buff.bonuses?.chargeRecovery ?? 0) *
      Math.max(1, buff.maxStacks ?? 1, buff.stacks);
  // Potential recovery buffs must not be omitted from an upper bound.
  const rate =
    1 +
    Math.max(0, actor.bonuses?.chargeRecovery ?? 0) +
    bonuses +
    energyBodyChargeRecovery +
    hanpukuChargeRecovery +
    markLimit * Math.max(0, c.scenario.windCharge.held);
  const wind = Math.max(0, c.scenario.windCharge.consumed);
  const recurring = new Set();
  // The 1 s tick is counted separately. The 5 s recipient opts out of this bound,
  // and the 20 s tick grants only a Kibo resource. Recheck new events at these offsets.
  if (c.time === 0 && !c.timeline.length)
    for (const event of c.events)
      if (event.cast === undefined && [1000, 5000, 20000].includes(event.at))
        recurring.add(event.run);
  return { rate, wind, recurring, effects };
}

export function prepareCharge(c, group, row, actions, delay) {
  const ultimate = row.ids.indexOf("ultimate");
  const cost = actions[ultimate].minCost;
  if (!(cost > 0)) return;
  if (group.chargeSettings === undefined)
    group.chargeSettings = groupSettings(c, group);
  const settings = group.chargeSettings;
  if (!settings) return;
  const { rate, wind, effects } = settings;
  let gain =
    Math.max(0, group.actor.chargePerSecond?.active ?? 0) *
    Pruning.MaxTriggers(delay, 1000) *
    rate;
  for (let i = 0; i < ultimate; i++) {
    const { hitCharge } = actions[i];
    if (!Number.isFinite(hitCharge)) return;
    const extra =
      effects.fixed?.[row.ids[i]] ?? (effects.markLimit ?? 0) * wind * rate;
    gain += hitCharge * rate + extra;
  }
  row.chargeLimit = { delay, gain, cost };
}

function queuedCharge(c, group, until) {
  const { recurring, wind, rate, effects } = group.chargeSettings;
  let gain = 0;
  for (const event of c.events) {
    if (event.at > until) break;
    if (recurring.has(event.run)) continue;
    const pending = event.pendingHit;
    if (!pending || c.timeline[event.cast]?.actor !== pending.actor)
      return Infinity;
    const { actor, hit } = pending;
    if (actor !== group.actor) {
      if (c.characterMembers.has(actor) && (hit.onHit || hit.onConsumeMarks))
        return Infinity;
      continue;
    }
    const markCharge = hit.consumes ? markLimit * wind + lightMarkCharge : 0;
    gain += (Math.max(0, hit.charge ?? 0) + markCharge) * rate;
    if (hit.onConsumeMarks) gain += effects.pending?.onConsumeMarks ?? 0;
    if (hit.onHit) gain += effects.pending?.onHit ?? 0;
  }
  return gain;
}

const elapsedAt = (combat, at) => combat.battleTimeAt(at);

/** @see [Combo inputs](../../../docs/specs/simulation.md#連携の試行) */
export function beforeDeadline(c, at) {
  return (
    Number.isSafeInteger(at) &&
    Pruning.BeforeDeadline(
      c,
      at,
      c.actionDeadline,
      c.scenario.duration,
      elapsedAt,
    )
  );
}

// Keep borderline inputs when rounding could underestimate recovery.
function insufficient(charge, bound, pending) {
  return Pruning.ChargeBlocked(
    charge,
    bound.gain,
    pending,
    1e-7,
    bound.cost,
    add,
    less,
  );
}

export function chargeBlocked(c, group, row, charge) {
  const bound = row.chargeLimit;
  if (!bound || c.active !== group.member) return false;
  if (!insufficient(charge, bound, 0)) return false;
  const until = c.time + bound.delay;
  if (!beforeDeadline(c, until)) return false;
  const pending = queuedCharge(c, group, until);
  return Number.isFinite(pending) && insufficient(charge, bound, pending);
}
