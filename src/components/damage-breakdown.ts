import { calculateDamage, type DamageFactor } from "../simulation/damage.ts";
import type { DamageEvent, TimelineEntry } from "../simulation/types.ts";

const { format } = new Intl.NumberFormat("ja", {
  maximumSignificantDigits: 15,
});

type HitGroup = {
  event: DamageEvent;
  factors: DamageFactor[];
  count: number;
};

function groupHits(events: readonly DamageEvent[]): HitGroup[] {
  const groups: HitGroup[] = [];
  let previousKey: string | undefined;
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
    const key = JSON.stringify([factors, operands]);
    const last = groups.at(-1);
    if (
      last &&
      last.event.actor === event.actor &&
      last.event.category === event.category &&
      last.event.damage === event.damage &&
      previousKey === key
    ) {
      last.count++;
    } else {
      groups.push({ event, factors, count: 1 });
      previousKey = key;
    }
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
    return `${event.actor.name} ${event.category}`;
  return event.calculation.kind === "normal" ? "" : event.category;
}

export function renderDamageBreakdown(
  entry: TimelineEntry,
  cell: HTMLTableCellElement,
): void {
  const groups = groupHits(entry.damageEvents);
  const total = document.createElement("p");
  total.className = "damage-row-total";
  total.textContent = `合計（丸め前） ${entry.damage.toLocaleString("ja", { maximumFractionDigits: 20 })}`;
  cell.append(total);

  if (entry.damageEvents.length > 1) {
    const sum = document.createElement("p");
    sum.className = "damage-substitution";
    sum.textContent = groups
      .map(({ event, count }) => {
        const amount = format(event.damage);
        return count > 1 ? `${amount} × ${count}` : amount;
      })
      .join(" + ");
    cell.append(sum);
  }

  const card = document.createElement("div");
  card.className = "damage-formula-card";
  const heading = document.createElement("div");
  heading.className = "damage-formula-heading";
  heading.textContent = "計算式";
  const content = document.createElement("div");
  content.append(groupFormula(groups[0]));
  if (groups.length > 1) {
    const select = document.createElement("select");
    select.setAttribute("aria-label", "計算式を表示するヒット");
    let firstHit = 1;
    for (const { event, count } of groups) {
      const source = damageSource(event, entry);
      const hitNumber =
        count === 1 ? firstHit : `${firstHit}〜${firstHit + count - 1}`;
      select.add(
        new Option(`${hitNumber}ヒット目${source ? ` · ${source}` : ""}`),
      );
      firstHit += count;
    }
    select.addEventListener("change", () => {
      content.replaceChildren(groupFormula(groups[select.selectedIndex]));
    });
    heading.append(select);
  } else {
    const source = damageSource(groups[0].event, entry);
    if (source) heading.append(` · ${source}`);
  }
  card.append(heading, content);
  cell.append(card);
}
