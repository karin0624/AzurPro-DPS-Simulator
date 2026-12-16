import {
  ArcElement,
  Chart,
  Filler,
  LinearScale,
  LineController,
  LineElement,
  PieController,
  PointElement,
  Tooltip,
} from "chart.js";
import { actorKey, actorLabel } from "../simulation/characters/identity.ts";
import { second } from "../simulation/combat.ts";
import {
  type Actor,
  type DamageEvent,
  jointAttackCategory,
  type Result,
} from "../simulation/types.ts";
import { jointAttackLabel } from "./party.ts";
import type { ResultScenario } from "./simulation-worker.ts";

Chart.register(
  ArcElement,
  Filler,
  LineController,
  LineElement,
  LinearScale,
  PieController,
  PointElement,
  Tooltip,
);

const colors = [
  "#654bb2",
  "#3b7d70",
  "#b3613a",
  "#4565a5",
  "#a34d7b",
  "#887142",
  "#277c9c",
  "#667839",
  "#9d5353",
  "#7c639e",
  "#5c6c79",
];
const number = new Intl.NumberFormat("ja", { maximumFractionDigits: 0 });
const compact = new Intl.NumberFormat("ja", { notation: "compact" });
const percent = new Intl.NumberFormat("ja", {
  style: "percent",
  maximumFractionDigits: 1,
});
const time = new Intl.NumberFormat("ja", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

type Slice = { name: string; amount: number };

function renderLine(
  canvas: HTMLCanvasElement,
  duration: number,
  events: readonly DamageEvent[],
  breakWindows: Result["breakWindows"],
): void {
  const seconds = duration / second;
  let total = 0;
  let nextHit = 0;
  const points = Array.from({ length: Math.ceil(seconds) + 1 }, (_, index) => {
    const at = Math.min(index * second, duration);
    while (nextHit < events.length && events[nextHit].at <= at) {
      total += events[nextHit].damage;
      nextHit += 1;
    }
    return { x: at / second, y: total };
  });
  const style = getComputedStyle(canvas);
  const band = style.getPropertyValue("--break-band");
  const edge = style.getPropertyValue("--break-color");

  new Chart(canvas, {
    type: "line",
    data: {
      datasets: [
        {
          data: points,
          borderColor: colors[0],
          backgroundColor: "#654bb21c",
          borderWidth: 2,
          fill: true,
          pointRadius: 0,
          pointHoverRadius: 4,
        },
      ],
    },
    plugins: [
      {
        id: "break-windows",
        beforeDatasetsDraw({
          ctx,
          chartArea: { top, bottom, right },
          scales: { x },
        }) {
          ctx.save();
          for (const { start, end } of breakWindows) {
            const from = Math.min(
              right - 1,
              x.getPixelForValue(start / second),
            );
            const to = x.getPixelForValue(end / second);
            const width = Math.max(1, to - from);
            ctx.fillStyle = band;
            ctx.fillRect(from, top, width, bottom - top);
            ctx.fillStyle = edge;
            ctx.fillRect(from, top, width, 3);
          }
          ctx.restore();
        },
      },
    ],
    options: {
      animation: false,
      maintainAspectRatio: false,
      interaction: { mode: "nearest", axis: "x", intersect: false },
      scales: {
        x: {
          type: "linear",
          min: 0,
          max: seconds,
          grid: { display: false },
          ticks: { maxTicksLimit: 7 },
          title: { display: true, text: "時刻（秒）" },
        },
        y: {
          beginAtZero: true,
          grid: { color: "#eeeaf5" },
          ticks: {
            maxTicksLimit: 5,
            callback: (value) => compact.format(Number(value)),
          },
        },
      },
      plugins: {
        tooltip: {
          displayColors: false,
          callbacks: {
            title: ([point]) => `${point.parsed.x}秒`,
            label: ({ parsed }) =>
              `累積ダメージ ${number.format(parsed.y ?? 0)}`,
          },
        },
      },
    },
  });
}

function renderLegend(
  legend: Element,
  slices: readonly Slice[],
  sliceColors: readonly string[],
  total: number,
) {
  const entries = slices.map(({ name, amount }, index) => {
    const button = document.createElement("button");
    button.type = "button";
    button.disabled = amount === 0;

    const swatch = document.createElement("span");
    swatch.className = "damage-swatch";
    swatch.style.backgroundColor = sliceColors[index];
    const label = document.createElement("span");
    label.textContent = name;
    const value = document.createElement("small");
    value.textContent = number.format(amount);
    const share = document.createElement("strong");
    share.textContent = percent.format(total ? amount / total : 0);
    button.append(swatch, label, value, share);

    const item = document.createElement("li");
    item.append(button);
    return { item, button };
  });
  legend.replaceChildren(...entries.map(({ item }) => item));
  return entries;
}

function renderPie(panel: HTMLElement, slices: readonly Slice[]): void {
  const canvas = panel.querySelector("canvas");
  const legend = panel.querySelector(".damage-legend");
  const empty = panel.querySelector<HTMLElement>(".damage-empty");
  if (!canvas || !legend || !empty) return;

  Chart.getChart(canvas)?.destroy();
  const total = slices.reduce((sum, { amount }) => sum + amount, 0);
  const sliceColors = slices.map((_, index) => colors[index % colors.length]);
  canvas.hidden = total === 0;
  empty.hidden = total !== 0;

  const entries = renderLegend(legend, slices, sliceColors, total);
  if (total === 0) return;

  function highlightLegend(index?: number): void {
    for (const [itemIndex, { item }] of entries.entries()) {
      item.toggleAttribute("data-active", itemIndex === index);
    }
  }

  const chart = new Chart(canvas, {
    type: "pie",
    data: {
      labels: slices.map(({ name }) => name),
      datasets: [
        {
          data: slices.map(({ amount }) => amount),
          backgroundColor: sliceColors,
          borderColor: "#fff",
          borderWidth: 2,
          hoverOffset: 7,
        },
      ],
    },
    options: {
      animation: false,
      maintainAspectRatio: false,
      layout: { padding: 6 },
      onHover: (_, [slice]) => highlightLegend(slice?.index),
      plugins: {
        tooltip: {
          displayColors: false,
          callbacks: {
            title: ([item]) => item.label.split(/(?=（)/),
            label: ({ parsed }) =>
              `${number.format(parsed)}（${percent.format(parsed / total)}）`,
          },
        },
      },
    },
  });

  function highlightSlice(index?: number): void {
    const active = index === undefined ? [] : [{ datasetIndex: 0, index }];
    chart.setActiveElements(active);
    chart.tooltip?.setActiveElements(active, {
      x: chart.width / 2,
      y: chart.height / 2,
    });
    chart.update("none");
    highlightLegend(index);
  }

  canvas.onpointerleave = () => highlightLegend();
  for (const [index, { button }] of entries.entries()) {
    if (button.disabled) continue;
    const highlight = () => highlightSlice(index);
    const clear = () => highlightSlice();
    for (const type of ["pointerenter", "focus", "click"])
      button.addEventListener(type, highlight);
    button.addEventListener("pointerleave", () => {
      if (!button.matches(":focus-visible")) clear();
    });
    button.addEventListener("blur", clear);
  }
}

function partySlices(
  scenario: ResultScenario,
  totals: ReadonlyMap<Actor, number>,
  jointTotals?: ReadonlyMap<Actor, number>,
): Slice[] {
  const slices: Slice[] = [];
  const jointSlices: Slice[] = [];
  for (const { character, kibo } of scenario.members) {
    const characterName = actorLabel(character.actor);
    const kiboName = actorLabel(kibo.actor);
    const duplicate = scenario.members.some(
      (member) =>
        member.character !== character &&
        actorLabel(member.kibo.actor) === kiboName,
    );
    const jointAmount = jointTotals?.get(kibo.actor) ?? 0;
    if (jointAmount > 0) {
      const name = duplicate ? `${kiboName}・${characterName}` : kiboName;
      jointSlices.push({
        name: jointAttackLabel(name),
        amount: jointAmount,
      });
    }
    slices.push(
      {
        name: characterName,
        amount: totals.get(character.actor) ?? 0,
      },
      {
        name: duplicate ? `${kiboName}（${characterName}）` : kiboName,
        amount: totals.get(kibo.actor) ?? 0,
      },
    );
  }
  return [...slices, ...jointSlices];
}

function renderBreakSummary(
  panel: HTMLElement,
  { breakWindows, damageEvents }: Result,
): void {
  const details = panel.querySelector<HTMLDetailsElement>("#break-windows");
  const count = panel.querySelector("#break-count");
  const times = panel.querySelector("#break-times");
  const empty = panel.querySelector<HTMLElement>("#no-break-windows");
  const bar = panel.querySelector<HTMLElement>(".damage-phase-bar");
  if (!details || !count || !times || !empty || !bar) return;
  details.open = false;
  details.hidden = breakWindows.length === 0;
  empty.hidden = !details.hidden;
  count.textContent = `${breakWindows.length}回`;
  times.replaceChildren(
    ...breakWindows.map(({ start, end }) => {
      const item = document.createElement("li");
      const from = time.format(start / second);
      const to = time.format(end / second);
      item.textContent = start === end ? `${from}秒` : `${from}〜${to}秒`;
      return item;
    }),
  );

  let unbroken = 0;
  let broken = 0;
  for (const { damage, duringBreak } of damageEvents) {
    if (duringBreak) broken += damage;
    else unbroken += damage;
  }
  const total = unbroken + broken;
  for (const [id, amount] of [
    ["damage-unbroken", unbroken],
    ["damage-broken", broken],
  ] as const) {
    const share = panel.querySelector(`#${id} strong`);
    const value = panel.querySelector(`#${id} small`);
    if (share) share.textContent = percent.format(total ? amount / total : 0);
    if (value) value.textContent = number.format(amount);
  }
  bar.toggleAttribute("data-empty", total === 0);
  bar.style.setProperty(
    "--break-share",
    `${total ? (broken / total) * 100 : 0}%`,
  );
}

function renderCharacterPie(
  characterPie: HTMLElement,
  select: HTMLSelectElement,
  scenario: ResultScenario,
  damageEvents: readonly DamageEvent[],
) {
  const previous = select.value;
  const characters = scenario.members.map(({ character }) => character.actor);
  select.replaceChildren(
    ...characters.map(
      (actor) => new Option(actorLabel(actor), actorKey(actor)),
    ),
  );
  if (characters.some((actor) => actorKey(actor) === previous))
    select.value = previous;
  const renderCharacter = () => {
    const member = scenario.members[select.selectedIndex];
    const categories = new Map<string, number>();
    for (const event of damageEvents) {
      if (event.actor !== member?.character.actor) continue;
      const { category, actionCategory, damage } = event;
      let label = category;
      if (category === jointAttackCategory) {
        label = jointAttackLabel(actorLabel(member.kibo.actor));
      } else if (actionCategory && !category.startsWith(actionCategory)) {
        label = `${actionCategory}（${category}）`;
      }
      categories.set(label, (categories.get(label) ?? 0) + damage);
    }
    const slices = [...categories]
      .sort(([, a], [, b]) => b - a)
      .map(([name, amount]) => ({ name, amount }));
    renderPie(characterPie, slices);
  };
  select.onchange = renderCharacter;
  renderCharacter();
}

export function createDamageCharts() {
  const panel = document.querySelector<HTMLElement>("#damage-charts");
  const line = panel?.querySelector<HTMLCanvasElement>(".damage-line canvas");
  const partyPie = panel?.querySelector<HTMLElement>(
    '[data-damage-pie="party"]',
  );
  const characterPie = panel?.querySelector<HTMLElement>(
    '[data-damage-pie="character"]',
  );
  const partyMetric =
    panel?.querySelector<HTMLFieldSetElement>("#party-metric");
  const partyHeading = partyPie?.querySelector("h3");
  const partyEmpty = partyPie?.querySelector(".damage-empty");
  const stanceNote = partyPie?.querySelector<HTMLElement>("#party-stance-note");
  const select = panel?.querySelector<HTMLSelectElement>("#damage-character");
  if (
    !panel ||
    !line ||
    !partyPie ||
    !characterPie ||
    !partyMetric ||
    !partyHeading ||
    !partyEmpty ||
    !stanceNote ||
    !select
  )
    return;

  const clear = (): void => {
    for (const canvas of panel.querySelectorAll("canvas")) {
      Chart.getChart(canvas)?.destroy();
      canvas.onpointerleave = null;
    }
    partyMetric.onchange = null;
    select.onchange = null;
    panel.hidden = true;
  };

  return {
    clear,
    render(scenario: ResultScenario, result: Result): void {
      clear();
      panel.hidden = false;

      const {
        damageEvents,
        breakWindows,
        stanceDamageByActor,
        jointAttackStanceDamageByKibo,
      } = result;
      const totals = new Map<Actor, number>();
      for (const { actor, damage } of damageEvents) {
        totals.set(actor, (totals.get(actor) ?? 0) + damage);
      }
      const damageSlices = partySlices(scenario, totals);
      const stanceSlices = partySlices(
        scenario,
        stanceDamageByActor,
        jointAttackStanceDamageByKibo,
      );
      const renderParty = () => {
        const showStance =
          partyMetric.querySelector<HTMLInputElement>("input:checked")
            ?.value === "stance";
        partyHeading.textContent = showStance
          ? "編成の体勢削り割合"
          : "編成のダメージ割合";
        partyEmpty.textContent = showStance ? "体勢削りなし" : "ダメージなし";
        stanceNote.hidden =
          !showStance || jointAttackStanceDamageByKibo.size === 0;
        renderPie(partyPie, showStance ? stanceSlices : damageSlices);
      };
      partyMetric.onchange = renderParty;
      renderParty();
      renderLine(line, scenario.duration, damageEvents, breakWindows);
      renderBreakSummary(panel, result);

      renderCharacterPie(characterPie, select, scenario, damageEvents);
    },
  };
}
