import { actorKey, actorLabel } from "../simulation/characters/identity.ts";
import { calculateDamage, type DamageFactor } from "../simulation/damage.ts";
import type { DamageEvent, TimelineEntry } from "../simulation/types.ts";

import { bindDisclosure } from "./disclosure.ts";

const { format } = new Intl.NumberFormat("ja", {
  maximumSignificantDigits: 15,
});

type HitGroup = {
  event: DamageEvent;
  factors: DamageFactor[];
  count: number;
};

type DamageKind = DamageEvent["calculation"]["kind"];

const damageKinds: Record<DamageKind, string> = {
  normal: "通常ダメージ",
  ex: "EXダメージ",
  true: "真ダメージ",
};

function groupHits(events: readonly DamageEvent[]) {
  const groups = new Map<DamageKind, Map<string, HitGroup>>();
  for (const event of events) {
    const { calculation } = event;
    const factors: DamageFactor[] = [];
    const operands: number[] = [];
    calculateDamage(calculation, {
      factors,
      format: (value) => {
        operands.push(value);
        return format(value);
      },
    });
    let kindGroups = groups.get(calculation.kind);
    if (!kindGroups) {
      kindGroups = new Map();
      groups.set(calculation.kind, kindGroups);
    }
    const key = JSON.stringify([
      actorKey(event.actor),
      event.category,
      event.damage,
      factors,
      operands,
    ]);
    const group = kindGroups.get(key);
    if (group) group.count++;
    else kindGroups.set(key, { event, factors, count: 1 });
  }
  return groups;
}

function groupFormula({ event, factors }: HitGroup): HTMLDivElement {
  const content = document.createElement("div");
  content.className = "damage-formula";
  const formula = document.createElement("p");
  formula.textContent = factors.map(({ label }) => label).join(" × ");
  const substitution = document.createElement("p");
  substitution.className = "damage-substitution";
  substitution.textContent = `${factors.map(({ value }) => format(value)).join(" × ")} = ${format(event.damage)}`;

  const variables = document.createElement("dl");
  for (const { label, value, expression } of factors) {
    const variable = document.createElement("div");
    const term = document.createElement("dt");
    term.textContent = label;
    const amount = document.createElement("dd");
    amount.textContent = format(value);
    variable.append(term, amount);
    if (expression) {
      const calculation = document.createElement("dd");
      calculation.className = "damage-variable-formula";
      calculation.textContent = expression;
      variable.append(calculation);
    }
    variables.append(variable);
  }
  content.append(formula, substitution, variables);
  return content;
}

function damageSource(event: DamageEvent, entry: TimelineEntry): string {
  if (event.actor !== entry.actor)
    return `${actorLabel(event.actor)} ${event.category}`;
  return event.calculation.kind === "normal" ? "" : event.category;
}

export function renderDamageBreakdown(
  entry: TimelineEntry,
  cell: HTMLTableCellElement,
  index: number,
): void {
  const groups = groupHits(entry.damageEvents);
  const total = document.createElement("p");
  total.className = "damage-row-total";
  total.textContent = `合計（丸め前） ${entry.damage.toLocaleString("ja", { maximumFractionDigits: 20 })}`;
  cell.append(total);

  const cards = document.createElement("div");
  cards.className = "damage-kind-cards";
  for (const [kind, kindGroups] of groups) {
    const label = damageKinds[kind];
    const card = document.createElement("section");
    card.className = "damage-kind-card";
    card.setAttribute("aria-label", label);

    const heading = document.createElement("h4");
    let hits = 0;
    let subtotal = 0;
    for (const { event, count } of kindGroups.values()) {
      hits += count;
      subtotal += event.damage * count;
    }
    heading.textContent = `${label}（${hits}ヒット）`;
    const amount = document.createElement("strong");
    amount.textContent = format(subtotal);
    const header = document.createElement("div");
    header.className = "damage-kind-heading";
    header.append(heading, amount);
    card.append(header);

    for (const group of kindGroups.values()) {
      const { event, count } = group;
      const summary = document.createElement("button");
      summary.type = "button";
      summary.className = "damage-hit-summary";
      summary.textContent = `${format(event.damage)} × ${count}`;
      const source = damageSource(event, entry);
      if (source) {
        const sourceLabel = document.createElement("span");
        sourceLabel.className = "damage-hit-source";
        sourceLabel.textContent = source;
        summary.append(" ", sourceLabel);
      }
      card.append(summary);
      bindDisclosure(
        summary,
        `formula-${index}-${kind}-${card.childElementCount}`,
        () => groupFormula(group),
        { initiallyOpen: groups.size === 1 && kindGroups.size === 1 },
      );
    }
    cards.append(card);
  }
  cell.append(cards);
}
