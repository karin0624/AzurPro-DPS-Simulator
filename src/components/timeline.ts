import { actorKey, actorLabel } from "../simulation/characters/identity.ts";
import type { Decision } from "../simulation/search/decisions.ts";
import { second } from "../simulation/timing.ts";
import type { ActionRecord, EffectRecord } from "../simulation/trace.ts";
import {
  type Bonuses,
  type Element,
  elementNames,
  jointAttackCategory,
  type TimelineEntry,
} from "../simulation/types.ts";
import type { AnalysisDetails } from "./analysis.ts";
import { renderDamageBreakdown } from "./damage-breakdown.ts";
import { bindDisclosure } from "./disclosure.ts";
import type { SimulationResponse } from "./simulation-worker.ts";

type LoadDetails = () => Promise<AnalysisDetails>;
const number = new Intl.NumberFormat("ja", { maximumFractionDigits: 0 });
const time = new Intl.NumberFormat("ja", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const stateValue = new Intl.NumberFormat("ja", { maximumFractionDigits: 6 });
const formatValue = (value: number | string) =>
  typeof value === "number" ? stateValue.format(value) : value;
const formatTime = (at: number) => `${time.format(at / second)}秒`;
const chevron = document.querySelector<HTMLTemplateElement>(
  "#timeline-chevron-template",
);

function disclosure(
  label: string,
  id: string,
  build: () => HTMLElement,
  row?: HTMLTableRowElement,
) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = row ? "timeline-toggle" : "timeline-section";
  if (row) button.setAttribute("aria-label", label);
  else button.textContent = label;
  if (chevron) button.append(chevron.content.cloneNode(true));
  bindDisclosure(button, id, build, { row });
  return button;
}

const bonusNames: Record<keyof Bonuses, string> = {
  attackRate: "攻撃力増加",
  flatAttack: "攻撃力加算",
  criticalRate: "会心率",
  criticalDamageBonus: "会心ダメージ増加",
  defenseRate: "防御力増加",
  exStrength: "EX強度加算",
  exStrengthRate: "EX強度増加",
  exCriticalRate: "EX会心率",
  damageBonus: "与ダメージ増加",
  elementDamageBonus: "属性ダメージ増加",
  exDamageBonus: "EXダメージ増加",
  breakEfficiency: "体勢削り増加",
  breakTaken: "受ける体勢削り増加",
  defensePenetration: "防御貫通",
  defenseReduction: "防御力低下",
  damageTaken: "被ダメージ増加",
  elementDamageTaken: "属性被ダメージ増加",
  chargeRecovery: "星極チャージ回復量",
  cooldownReduction: "クールタイム短縮",
  resonanceCooldownReduction: "星響スキルのクールタイム短縮",
};

function lines(text: string[]) {
  const panel = document.createElement("div");
  panel.className = "timeline-info";
  for (const value of text) {
    const p = document.createElement("p");
    p.textContent = value;
    panel.append(p);
  }
  return panel;
}

function showEffects(
  effects: EffectRecord[],
  action: ActionRecord,
  entry: TimelineEntry,
) {
  const panel = document.createElement("div");
  for (const effect of effects) {
    const hits = entry.damageEvents.flatMap((event, i) =>
      action.damageEffectIds[i]?.includes(effect.id)
        ? [`${i + 1}（${event.at / second}秒）`]
        : [],
    );
    const bonuses = Object.entries(effect.bonuses ?? {}).map(([key, value]) => {
      const amount = value * effect.stacks;
      const display =
        key === "flatAttack" || key === "exStrength"
          ? amount.toLocaleString("ja")
          : amount.toLocaleString("ja", {
              style: "percent",
              maximumFractionDigits: 4,
            });
      return `${bonusNames[key as keyof Bonuses]} ${display}`;
    });
    panel.append(
      lines([
        `${effect.name}（${effect.source} → ${effect.target}）`,
        `${effect.startSeconds}秒 ～ ${effect.endSeconds}秒`,
        ...bonuses,
        ...(effect.conditions.length
          ? [`適用条件　${effect.conditions.join("・")}`]
          : []),
        ...(action.grantedEffectIds.includes(effect.id)
          ? ["この行動で付与"]
          : []),
        ...(action.effectIds.includes(effect.id)
          ? [
              effect.scheduledEndSeconds === null
                ? "行動開始時に有効（無期限）"
                : `行動開始時に有効（残り${time.format(effect.scheduledEndSeconds - entry.at / second)}秒）`,
            ]
          : []),
        ...(hits.length
          ? [`適用されたヒット番号と時刻　${hits.join("、")}`]
          : []),
      ]),
    );
  }
  return panel;
}

function showCandidates(candidates: Decision["candidates"], id: string) {
  const panel = document.createElement("div");
  const groups = Map.groupBy(candidates, (c) => {
    const split = c.combo.indexOf(" / ");
    return split < 0 ? "" : c.combo.slice(0, split);
  });
  for (const [prefix, group] of groups) {
    const groupId = `${id}-${panel.childElementCount}`;
    const items = () =>
      prefix
        ? showCandidates(
            group.map((c) => ({
              ...c,
              combo: c.combo.slice(prefix.length + 3),
            })),
            groupId,
          )
        : lines(
            group.map((c) => {
              const combo = c.combo;
              return c.dps === undefined
                ? `${combo}　${c.reason}`
                : `${combo}　${c.reason}（ダメージ ${c.damage?.toLocaleString("ja")}、所要時間 ${c.durationSeconds}秒、比較用DPS ${c.dps.toLocaleString("ja")}）`;
            }),
          );
    panel.append(
      prefix ? disclosure(`${prefix} に続く連携`, groupId, items) : items(),
    );
  }
  return panel;
}

function appendDecision(panel: HTMLElement, decision: Decision, id: string) {
  const evaluated = decision.candidates.filter((c) => c.dps !== undefined);
  const unscored = decision.candidates.filter((c) => c.dps === undefined);
  if (unscored.length)
    panel.append(
      disclosure("連携の発動条件", `${id}-conditions`, () => {
        const result = lines([
          `成立した連携　${decision.selected}`,
          "DPSの比較対象から外れた候補と理由",
        ]);
        result.append(showCandidates(unscored, `${id}-conditions`));
        return result;
      }),
    );
  panel.append(
    disclosure("この行動が選ばれた理由", `${id}-decision`, () => {
      const result = lines([
        `選択時刻 ${decision.timeSeconds}秒`,
        `採用された連携　${decision.selected}`,
        decision.reason,
        ...(decision.markReview ? [decision.markReview] : []),
      ]);
      if (evaluated.length)
        result.append(showCandidates(evaluated, `${id}-evaluated`));
      return result;
    }),
  );
}

async function appendDetails(
  cell: HTMLTableCellElement,
  entry: TimelineEntry,
  index: number,
  load: LoadDetails,
) {
  const message = document.createElement("p");
  message.setAttribute("role", "status");
  message.textContent = "行動の詳細を計算中です。";
  cell.append(message);
  try {
    const { trace, decisions } = await load();
    if (!cell.isConnected) return;
    const action = trace.actions[index];
    const relevant = new Set([
      ...action.effectIds,
      ...action.grantedEffectIds,
      ...action.damageEffectIds.flat(),
    ]);
    const id = `action-${index}`;
    if (action.trigger)
      cell.append(lines([`発動のきっかけ　${action.trigger}`]));
    if (relevant.size)
      cell.append(
        disclosure("適用された効果", `${id}-effects`, () =>
          showEffects(
            trace.effects.filter((e) => relevant.has(e.id)),
            action,
            entry,
          ),
        ),
      );
    if (action.stateChanges.length)
      cell.append(
        disclosure("行動前後の状態", `${id}-state`, () =>
          lines(
            action.stateChanges.map(
              (c) =>
                `${c.timeSeconds}秒　${c.name}　${formatValue(c.before)} → ${formatValue(c.after)}`,
            ),
          ),
        ),
      );
    const decision = decisions.find((d) => d.timelineIndices.includes(index));
    if (decision) appendDecision(cell, decision, id);
    if (cell.childElementCount === 1)
      message.textContent = "この行動に追加の記録はありません。";
    else message.remove();
  } catch {
    message.textContent =
      "行動の詳細を取得できませんでした。閉じてからもう一度開いてください。";
  }
}

function timelineRow(
  entry: TimelineEntry,
  index: number,
  load: LoadDetails,
  kibo?: string,
) {
  const row = document.createElement("tr");
  row.insertCell().textContent = formatTime(entry.at);
  const source = row.insertCell();
  source.dataset.member = entry.memberId;
  source.textContent = actorLabel(entry.actor);
  const action = row.insertCell();
  const category = entry.category ?? entry.action;
  action.textContent = category;
  const details = [];
  if (entry.action !== category) details.push(entry.action);
  else if (category === jointAttackCategory && kibo) details.push(kibo);
  const marks = Object.entries(entry.marks)
    .filter(([, value]) => value !== 0)
    .map(
      ([element, value]) =>
        `${elementNames[element as Element]}${value > 0 ? "+" : "−"}${Math.abs(value)}`,
    );
  if (marks.length) details.push(`刻印 ${marks.join("・")}`);
  if (details.length) {
    const detail = document.createElement("small");
    detail.textContent = details.join(" · ");
    action.append(detail);
  }
  const damage = row.insertCell();
  const hasDamage = entry.damageEvents.length > 0;
  const amount = hasDamage ? number.format(entry.damage) : "—";
  row.className = "timeline-action-row";
  const label = `${formatTime(entry.at)} ${actorLabel(entry.actor)} ${entry.action}${hasDamage ? ` ${amount}のダメージ計算式と行動の詳細` : "の詳細"}`;
  damage.append(
    amount,
    disclosure(
      label,
      `timeline-detail-${index}`,
      () => {
        const detail = document.createElement("tr");
        const cell = detail.insertCell();
        cell.colSpan = 4;
        cell.className = "timeline-damage-details";
        if (hasDamage) renderDamageBreakdown(entry, cell, index);
        void appendDetails(cell, entry, index, load);
        return detail;
      },
      row,
    ),
  );
  return row;
}

export function renderTimeline(
  { scenario, result }: SimulationResponse,
  load: LoadDetails,
): void {
  const panel = document.querySelector<HTMLElement>("#timeline");
  const actions = document.querySelector("#actions");
  const tableTemplate = document
    .querySelector<HTMLTemplateElement>("#timeline-table-template")
    ?.content.querySelector("table");
  if (!actions || !panel || !tableTemplate) return;
  const kiboNames = new Map(
    scenario.members.map(({ character, kibo }) => [
      actorKey(character.actor),
      actorLabel(kibo.actor),
    ]),
  );
  const interval = 30 * second;
  actions.replaceChildren();
  for (let start = 0; start < scenario.duration; start += interval) {
    const end = Math.min(start + interval, scenario.duration);
    const range = `${formatTime(start)} ～ ${formatTime(end)}`;
    actions.append(
      disclosure(`${range}の行動`, `timeline-${start}`, () => {
        const table = tableTemplate.cloneNode(true) as HTMLTableElement;
        table.setAttribute("aria-label", `行動タイムライン ${range}`);
        const tbody = table.tBodies[0];
        result.timeline.forEach((entry, index) => {
          if (
            entry.at >= start &&
            (entry.at < end || end === scenario.duration)
          )
            tbody.append(
              timelineRow(entry, index, load, kiboNames.get(entry.memberId)),
            );
        });
        return table;
      }),
    );
  }
  panel.hidden = false;
}
