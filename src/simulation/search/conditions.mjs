import { actorKey } from "../characters/identity.ts";
import facts from "../characters/input-facts.json" with { type: "json" };
import { actionCooldowns, rechargeInterval } from "../combat.ts";
import { Pruning } from "../verified/Pruning.js";
import { beforeDeadline, chargeBlocked, prepareCharge } from "./charge.mjs";

function validInterval(seconds) {
  const interval = seconds * 1000;
  return Number.isSafeInteger(interval) && interval > 0;
}

function reductions(rule, stage, ids, i, elapsed, party) {
  const allowance = ({ seconds, interval }) =>
    seconds * 1000 * Pruning.MaxTriggers(elapsed, interval * 1000);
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
  group.canReorderMarks = info.canReorderMarks;
  const reduction = member.character.combos.inputBounds.cooldownReduction;
  if (
    (party && !validInterval(party.interval)) ||
    (reduction?.interval !== undefined && !validInterval(reduction.interval))
  )
    return;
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
          if (!Number.isSafeInteger(cut) || cut < 0) return;
          rules.push({
            latest,
            step: i + 1,
            cooldown,
            span: rechargeInterval(cooldown),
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

export function blocked(c, group, row, detail) {
  const check = row.inputCheck;
  if (!check || beforeDeadline(c, c.time + check.impossible)) return false;
  for (const rule of check.rules) {
    const { cooldown, latest, earlier, cut, pending, cost } = rule;
    if (!cooldown) {
      const charge = c.charges.get(group.id) ?? 0;
      if (charge < cost && chargeBlocked(c, group, row, charge)) {
        const kibo = group.member.kibo;
        const unavailable =
          group.member.disabledKibo ||
          actionCooldowns(kibo.actor, kibo.special).some(
            (cd) =>
              c.cooldownAvailableAt("action", cd) >
              c.time + row.chargeLimit.delay,
          );
        if (unavailable && detail)
          detail.reason = `星極スキルまでにチャージが不足（現在 ${charge}、必要量 ${row.chargeLimit.cost}）`;
        return unavailable;
      }
      continue;
    }
    const ready = c.cooldownAvailableAt("action", cooldown);
    if (!earlier && ready <= c.time) continue;
    const full =
      cooldown.maxCharges && earlier
        ? c.startedCooldownFullAt(cooldown)
        : undefined;
    const at = c.time + latest;
    const first = Math.ceil(ready);
    const last = Math.ceil(full ?? c.time);
    if (
      !Number.isSafeInteger(first) ||
      !Number.isSafeInteger(at + cut) ||
      !Number.isSafeInteger(Math.max(c.time, last) + earlier * rule.span)
    )
      continue;
    // The comparison limit and recharge intervals are whole milliseconds.
    if (
      !Pruning.CooldownBlocked(
        c.time,
        first,
        last,
        rule.span,
        cooldown.maxCharges ?? 1,
        earlier,
        at,
        cut,
      ) ||
      !beforeDeadline(c, at)
    )
      continue;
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
    if (detail)
      detail.reason = `${rule.step}番目の技が${latest / 1000}秒以内に使用できない（クールタイム残り${Math.max(0, first - c.time) / 1000}秒、同じクールタイムを使う先行入力${earlier}回、最大短縮${cut / 1000}秒）`;
    return true;
  }
  return false;
}
