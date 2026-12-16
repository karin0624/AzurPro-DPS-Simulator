import { actorKey } from "../characters/identity.ts";
import facts from "../characters/input-facts.json" with { type: "json" };
import { actionCooldowns } from "../combat.ts";
import { chargeBlocked, prepareCharge } from "./charge.mjs";

function reductions(rule, stage, ids, i, elapsed, party) {
  const allowance = ({ seconds, interval }) =>
    seconds * 1000 * (1 + Math.floor(elapsed / (interval * 1000)));
  const partyAllowance = party ? allowance(party) : 0;
  if (!rule || stage < (rule.minimumStage ?? 0)) return partyAllowance;
  if (rule.interval) return partyAllowance + allowance(rule);
  return (
    partyAllowance +
    rule.seconds *
      1000 *
      ids.slice(0, i).filter((id) => rule.actions.includes(id)).length
  );
}

export function prepareInputs(c, group) {
  if (c.overrides?.size) return;
  let party;
  for (const { character } of c.members) {
    const bounds = character.combos?.inputBounds;
    if (!bounds) return;
    party ??= bounds.partyCooldownReduction;
  }
  const { actor, id, member } = group;
  const stage = member.characterStage ?? 0;
  const entry = facts[id];
  const info = entry?.variants[entry.stages[stage]];
  if (!info) return;
  const reduction = member.character.combos.inputBounds.cooldownReduction;
  for (const row of group.rows) {
    const { ids } = row;
    const actions = ids.map((id) => info.actions[id]);
    if (actions.some((action) => !action)) continue;
    const rules = [];
    const used = new Map();
    let latest = 0;
    let impossible = Infinity;
    let cost = 0;
    let chargeDelay;
    for (let i = 0; i < ids.length; i++) {
      const action = actions[i];
      cost += action.maxCost;
      if (i) {
        latest +=
          actions[i - 1][action.usesSkill ? "skill" : "attack"] ?? Infinity;
        if (!info.edges[ids[i - 1]]?.includes(ids[i]))
          impossible = Math.min(impossible, latest);
        if (ids[i] === "ultimate" && chargeDelay === undefined)
          chargeDelay = latest;
        if (action.maxCost > 0) rules.push({ latest, cost });
      }
      if (!action.cooldown) continue;
      for (const cooldown of actionCooldowns(actor, action.cooldown)) {
        const earlier = used.get(cooldown.id) ?? 0;
        if (i && Number.isFinite(latest)) {
          const cut = reductions(reduction, stage, ids, i, latest, party);
          rules.push({
            latest,
            cooldown,
            earlier,
            cut,
            pending: !!reduction?.pending,
          });
        }
        used.set(cooldown.id, earlier + 1);
      }
    }
    if (ids[0] !== "ultimate" && Number.isFinite(chargeDelay))
      prepareCharge(c, group, row, actions, chargeDelay);
    row.inputCheck = { rules, impossible };
  }
}

/** @see [Combo inputs](../../../docs/specs/simulation.md#連携の試行) */
function beforeDeadline(c, at) {
  return at < c.actionDeadline && c.battleTimeAt(at) < c.scenario.duration;
}

export function blocked(c, group, row) {
  const check = row.inputCheck;
  if (!check || beforeDeadline(c, c.time + check.impossible)) return false;
  for (const rule of check.rules) {
    const { cooldown, latest, earlier, cut, pending, cost } = rule;
    if (!cooldown) {
      if (
        (c.charges.get(group.id) ?? 0) < cost &&
        chargeBlocked(c, group, row)
      ) {
        if (group.member.disabledKibo) return true;
        const kibo = group.member.kibo;
        return actionCooldowns(kibo.actor, kibo.special).some(
          (cd) =>
            c.cooldownAvailableAt("action", cd) >
            c.time + row.chargeLimit.delay,
        );
      }
      continue;
    }
    const ready = c.cooldownAvailableAt("action", cooldown);
    if (!earlier && ready <= c.time) continue;
    const span = Math.round(cooldown.duration * 1000);
    const charges = cooldown.maxCharges ?? 1;
    const extra = Math.max(0, earlier + 1 - charges);
    let earliest = Math.max(ready, c.time + extra * span);
    if (cooldown.maxCharges && earlier) {
      const full = c.startedCooldownFullAt(cooldown);
      if (full != null)
        earliest = Math.max(
          earliest,
          Math.max(c.time, full) + (earlier + 1 - charges) * span,
        );
    }
    const at = c.time + latest;
    if (earliest <= at + cut || !beforeDeadline(c, at)) continue;
    if (
      pending &&
      c.events.some(
        (event) =>
          event.at <= at &&
          event.cast != null &&
          actorKey(c.timeline[event.cast]?.actor) === group.id,
      )
    )
      continue;
    return true;
  }
  return false;
}
