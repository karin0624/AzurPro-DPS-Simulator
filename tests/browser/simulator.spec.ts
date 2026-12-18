import { expect, type Page, test } from "@playwright/test";
import {
  anaisName,
  cathbelleName,
  faridahName,
  hanYouyouId,
  hanYouyouName,
  lanXiangziName,
  lurukaName,
  mapleId,
  mapleName,
  metsaName,
  mittyId,
  mittyName,
  rubinaId,
  rubinaName,
  shalleName,
  starbornName,
  tushanXiaoyuName,
} from "../characters/identities.ts";
import { calculate, waitForResult } from "./calculation.ts";

async function expandTimeline(page: Page) {
  const ranges = page.getByRole("button", { name: /秒 ～ .*秒の行動$/ });
  for (const range of await ranges.all()) await range.click();
}

test("計算ボタンで総ダメージ・グラフ・タイムラインを表示する", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("./");

  await expect(
    page.getByRole("heading", { name: "ダメージシミュレーター" }),
  ).toBeVisible();
  await expect(page.getByText(/体勢ゲージ 20,000/)).toBeVisible();
  const jsonButtons = page.getByRole("button", { name: /JSON/i });
  await expect(jsonButtons).toHaveCount(0);
  await expect(
    page.getByRole("table", { name: "行動タイムライン" }),
  ).toBeHidden();
  const line = page.getByRole("img", { name: "累積ダメージ" });
  await expect(line).toBeHidden();

  await calculate(page);

  const table = page.getByRole("table", { name: "行動タイムライン" });
  await expandTimeline(page);
  await expect(table.first()).toBeVisible();
  await expect(jsonButtons).toHaveCount(0);
  await expect(table.locator("tbody tr").first()).toContainText(
    `0.00秒${metsaName}出場`,
  );
  for (const name of [
    "通常攻撃 通常攻撃（縁結び・3段）",
    "チャージ攻撃",
    "星響スキル キラキラ旋風 2段目 · 刻印 光+1",
    "特殊スキル 幻惑の風 · 刻印 風+1",
    "スターリンク攻撃 フログレーミ",
    "スターリンク攻撃 フログレーミの跳躍",
  ]) {
    await expect(
      table.getByRole("cell", { name, exact: true }).first(),
    ).toBeVisible();
  }
  await expect(page.locator("#total")).toHaveText(/^[1-9][\d,]+$/);
  await expect(page.locator("#dps")).toHaveText(/^[1-9][\d,]+$/);
  await expect(line).toBeVisible();
  await expect(page.getByText("1秒ごとの数値", { exact: true })).toHaveCount(0);
  const partyDamage = page.getByRole("region", { name: "編成のダメージ割合" });
  await expect(partyDamage.getByRole("listitem")).toHaveCount(6);
  const partyPie = partyDamage.getByRole("img");
  const pieSize = await partyPie.evaluate((canvas) => {
    const { width, height } = canvas.getBoundingClientRect();
    return { width, height };
  });
  expect(pieSize.width).toBeCloseTo(pieSize.height);
  await partyPie.hover({
    position: { x: pieSize.width * 0.65, y: pieSize.height / 2 },
  });
  await expect(
    partyDamage.getByRole("button", {
      name: new RegExp(`${tushanXiaoyuName}.*%`),
    }),
  ).toHaveCSS("background-color", "rgb(240, 237, 249)");
  const kiboDamage = partyDamage.getByRole("button", {
    name: /モルフォーレ.*%/,
  });
  await kiboDamage.hover();
  await expect(kiboDamage).toHaveCSS("background-color", "rgb(240, 237, 249)");

  const characterDamage = page.getByRole("region", {
    name: "キャラクター別ダメージ割合",
  });
  const lineBottom = await line.evaluate(
    (chart) => chart.getBoundingClientRect().bottom,
  );
  const partyTop = await partyDamage.evaluate(
    (chart) => chart.getBoundingClientRect().top,
  );
  expect(lineBottom).toBeLessThan(partyTop);
  await expect(
    characterDamage.getByText("風属性EXダメージ", { exact: true }),
  ).toBeVisible();
  await expect(
    characterDamage.getByText("チャージ攻撃（強化特殊チャージ攻撃）", {
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    characterDamage.getByText("星響スキル", { exact: true }),
  ).toBeVisible();
  const character = characterDamage.getByRole("combobox");
  await character.selectOption({ label: metsaName });
  await expect(
    characterDamage.getByText("スターリンク攻撃（フログレーミ）", {
      exact: true,
    }),
  ).toBeVisible();
  await character.selectOption({ label: mapleName });
  await expect(
    characterDamage.getByText("ニャンニャンラッシュ", { exact: true }),
  ).toBeVisible();
  await expect(
    characterDamage.getByText("風属性EXダメージ", { exact: true }),
  ).toHaveCount(0);

  const firstTotal = await page.locator("#total").textContent();
  const firstRowCount = await table.locator("tbody tr").count();
  const damageMetric = partyDamage.getByRole("radio", { name: "ダメージ" });
  await damageMetric.focus();
  await damageMetric.press("ArrowRight");
  const stance = page.getByRole("region", { name: "編成の体勢削り割合" });
  await expect(stance.getByRole("radio", { name: "体勢削り" })).toBeChecked();
  await expect(stance.getByRole("img")).toBeVisible();
  await expect(
    stance.getByRole("button", { name: /^モルフォーレ.*%/ }),
  ).toBeVisible();
  await expect(
    stance.getByRole("button", { name: /スターリンク攻撃（フログレーミ）.*%/ }),
  ).toBeVisible();
  await expect(
    stance.getByText(/消えた残りの体勢ゲージも含みます/),
  ).toBeVisible();
  await expect(page.locator("#total")).toHaveText(firstTotal ?? "");
  await calculate(page);
  await expect(stance.getByRole("radio", { name: "体勢削り" })).toBeChecked();
  await expect(page.locator("#total")).toHaveText(firstTotal ?? "");
  await expandTimeline(page);
  await expect(table.locator("tbody tr")).toHaveCount(firstRowCount);
  await expect(character).toHaveValue(mapleId);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    390,
  );
});

test("タイムラインの1行を開き、その行動のダメージ計算を照合できる", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("?duration=60&result=1");
  await waitForResult(page, 60);

  const timeline = page.getByRole("table", { name: "行動タイムライン" });
  const range = page.getByRole("button", { name: "0.00秒 ～ 30.00秒の行動" });
  await expect(page.locator("#timeline table")).toHaveCount(0);
  await range.press("Enter");
  await expect(range).toHaveAttribute("aria-expanded", "true");
  await expect(timeline).toHaveCount(1);
  const toggle = timeline
    .getByRole("button", { name: new RegExp(`${metsaName} 疾る若葉`) })
    .first();
  const row = toggle.locator("xpath=ancestor::tr");
  const total = timeline.getByText("合計（丸め前） 50,095.22735125318", {
    exact: true,
  });
  await expect(toggle).toHaveAccessibleName(
    /50,095のダメージ計算式と行動の詳細$/,
  );
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(total).toBeHidden();

  await row.getByText("疾る若葉", { exact: false }).last().click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await expect(total).toBeVisible();
  const normal = timeline.getByRole("region", { name: "通常ダメージ" });
  const trueDamage = timeline.getByRole("region", { name: "真ダメージ" });
  await expect(
    normal.getByRole("heading", { name: "通常ダメージ（18ヒット）" }),
  ).toBeVisible();
  await expect(
    trueDamage.getByRole("heading", { name: "真ダメージ（18ヒット）" }),
  ).toBeVisible();
  await expect(normal.getByRole("button")).toHaveCount(2);
  await expect(trueDamage.getByRole("button")).toHaveCount(2);
  await expect(
    trueDamage.getByText(/149\.56025954706 × 10 .*ニャンニャンラッシュ/),
  ).toBeVisible();
  await expect(
    trueDamage.getByText(/168\.57215694711 × 8 .*ニャンニャンラッシュ/),
  ).toBeVisible();
  const firstFormula = normal.getByText("2,494.14682294645 × 10", {
    exact: true,
  });
  const firstSubstitution = normal.getByText(
    /3,884\.7011 × 0\.42 × 0\.558659217877095 × 1 × 1 × 2\.35 × 1\.05/,
  );
  await firstFormula.press("Enter");
  await expect(
    normal
      .getByText(/基礎攻撃力 1,907 × \(1 \+ 攻撃力増加 0\.175\)/)
      .filter({ visible: true }),
  ).toBeVisible();
  await expect(firstSubstitution).toBeVisible();

  await firstFormula.press("Space");
  await expect(firstSubstitution).toHaveCount(0);
  await normal.getByText("2,788.69740884264 × 8", { exact: true }).click();
  await expect(
    normal
      .getByText(/属性ダメージ増加 1\.2 \+ 属性被ダメージ増加 0\.15/)
      .filter({ visible: true }),
  ).toBeVisible();
  await expect(
    normal.getByText(
      /4,343\.4716 × 0\.42 × 0\.558659217877095 × 1 × 1 × 2\.35 × 1\.05/,
    ),
  ).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    390,
  );

  await toggle.press("Enter");
  await expect(total).toBeHidden();
  await toggle.press("Space");
  await expect(total).toBeVisible();

  await range.press("Space");
  await expect(range).toHaveAttribute("aria-expanded", "false");
  await expect(page.locator("#timeline table")).toHaveCount(0);
  await calculate(page);
  await range.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(total).toBeHidden();
});

test("行動に適用された効果、状態変化、連携の選択理由を必要なときだけ開ける", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("?duration=60&result=1");
  await waitForResult(page, 60);
  await page.getByRole("button", { name: "0.00秒 ～ 30.00秒の行動" }).click();
  const actions = page.getByRole("table", { name: "行動タイムライン" });
  const toggle = actions.getByRole("button", {
    name: new RegExp(`^0.00秒 ${metsaName} チャージ攻撃`),
  });
  await toggle.press("Enter");
  for (const [name, detail] of [
    ["適用された効果", /適用されたヒット番号と時刻/],
    ["行動前後の状態", /体勢ゲージ.*→/],
    ["連携の発動条件", /DPSの比較対象から外れた候補と理由/],
    ["この行動が選ばれた理由", /選択時刻/],
  ] as const) {
    const button = actions.getByRole("button", { name, exact: true });
    const text = actions.getByText(detail);
    await expect(text).toHaveCount(0);
    await button.press("Space");
    await expect(text.first()).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(390);
    await button.press("Enter");
    await expect(text).toHaveCount(0);
  }
  await toggle.press("Enter");
  await actions
    .getByRole("button", { name: /^0.00秒 フログレーミ 暴風の音域/ })
    .click();
  await expect(
    actions.getByText(/発動のきっかけ.*キボの特殊スキル/),
  ).toBeVisible();
});

test("同じ行の通常ダメージとEXダメージの計算式を比較できる", async ({
  page,
}) => {
  await page.goto("?duration=240&result=1");
  await waitForResult(page, 240);

  const timeline = page.getByRole("table", { name: "行動タイムライン" });
  const normal = timeline.getByRole("region", { name: "通常ダメージ" });
  const ex = timeline.getByRole("region", { name: "EXダメージ" });
  await expandTimeline(page);
  const chargedAttack = timeline.getByRole("button", {
    name: new RegExp(`${tushanXiaoyuName} 強化特殊チャージ攻撃`),
  });
  const singleEx = chargedAttack.first();
  await singleEx.click();
  await expect(
    normal.getByText("6,665.74194962528 × 5", { exact: true }),
  ).toBeVisible();
  await expect(
    normal.getByText("6,400.87944850374 × 7", { exact: true }),
  ).toBeVisible();
  await expect(
    ex.getByText("212,570.54622112 × 1 風属性EXダメージ", { exact: true }),
  ).toBeVisible();
  await singleEx.click();

  await chargedAttack.nth(10).click();
  await expect(
    normal.getByRole("heading", { name: "通常ダメージ（12ヒット）" }),
  ).toBeVisible();
  await expect(
    ex.getByRole("heading", { name: "EXダメージ（2ヒット）" }),
  ).toBeVisible();
  await expect(normal.getByRole("button")).toHaveCount(3);
  await expect(ex.getByRole("button")).toHaveCount(2);
  await expect(
    ex.getByText("12,997.2231934166 × 1 光属性EXダメージ", { exact: true }),
  ).toBeVisible();

  await normal.getByText("7,007.72005211192 × 9", { exact: true }).click();
  await ex
    .getByText("258,473.113238669 × 1 風属性EXダメージ", { exact: true })
    .click();
  await expect(
    normal.getByText(/÷ 4,000$/).filter({ visible: true }),
  ).toBeVisible();
  await expect(
    ex.getByText(/÷ 100\)$/).filter({ visible: true }),
  ).toBeVisible();
});

test("戦闘時間を1分と4分で切り替えて計算する", async ({ page }) => {
  await page.goto("./");
  const settings = page.getByRole("group", { name: "戦闘時間" });
  const oneMinute = settings.getByRole("radio", { name: "1分" });
  const fourMinutes = settings.getByRole("radio", { name: "4分" });
  const total = page.locator("#total");
  const dps = page.locator("#dps");
  const chart = page.getByRole("img", { name: "累積ダメージ" });
  const timeline = page.getByRole("table", { name: "行動タイムライン" });
  const lastActionTime = timeline
    .locator("tbody tr")
    .last()
    .locator("td")
    .first();

  await expect(fourMinutes).toBeChecked();
  await calculate(page, 240);

  await fourMinutes.focus();
  await fourMinutes.press("ArrowLeft");
  await expect(oneMinute).toBeChecked();
  await calculate(page, 60);
  await expandTimeline(page);
  expect(
    Number.parseFloat((await lastActionTime.textContent()) ?? ""),
  ).toBeLessThanOrEqual(60);
  const oneMinuteTotal = (await total.textContent()) ?? "";

  await oneMinute.focus();
  await oneMinute.press("ArrowRight");
  await expect(fourMinutes).toBeChecked();
  await expect(total).toHaveText("—");
  await expect(dps).toHaveText("—");
  await expect(timeline).toBeHidden();
  await expect(chart).toBeHidden();

  await calculate(page, 240);
  await expect(chart).toBeVisible();
  await expandTimeline(page);
  const breakRows = timeline.getByRole("cell", {
    name: "ブレイク",
    exact: true,
  });
  const breakCount = await breakRows.count();
  expect(breakCount).toBeGreaterThan(0);
  const breakDetails = page.locator("#break-windows");
  const breakToggle = breakDetails.locator("summary");
  await expect(breakToggle).toHaveText(`ダウン区間 ${breakCount}回`);
  await breakToggle.focus();
  await breakToggle.press("Enter");
  const breakTimes = breakDetails.getByRole("listitem");
  await expect(breakTimes).toHaveCount(breakCount);
  await expect(breakTimes.first()).toBeVisible();
  for (const [index, cell] of (await breakRows.all()).entries()) {
    const start = (
      await cell.locator("..").locator("td").first().textContent()
    )?.replace(/秒$/, "");
    expect(start).toBeTruthy();
    const window = breakTimes.nth(index);
    await expect(window).toContainText(`${start}〜`);
    const end = Number.parseFloat(
      ((await window.textContent()) ?? "").split("〜")[1],
    );
    expect(end).toBeGreaterThanOrEqual(Number(start));
    expect(end).toBeLessThanOrEqual(Math.min(Number(start) + 11.001, 240));
  }
  const lastTime = Number.parseFloat(
    (await lastActionTime.textContent()) ?? "",
  );
  expect(lastTime).toBeGreaterThan(60);
  expect(lastTime).toBeLessThanOrEqual(240);
  const fourMinuteTotal = Number(
    ((await total.textContent()) ?? "").replaceAll(",", ""),
  );
  const fourMinuteDps = Number(
    ((await dps.textContent()) ?? "").replaceAll(",", ""),
  );
  const damagePhases = page.getByRole("region", { name: "状態別ダメージ" });
  await expect(damagePhases.getByText("通常時", { exact: true })).toBeVisible();
  await expect(
    damagePhases.getByText("ブレイク補正中", { exact: true }),
  ).toBeVisible();
  const phaseAmounts = (
    await damagePhases.locator("dd small").allTextContents()
  ).map((amount) => Number(amount.replaceAll(",", "")));
  expect(phaseAmounts.every((amount) => amount > 0)).toBe(true);
  expect(
    Math.abs(
      phaseAmounts.reduce((before, amount) => before + amount, 0) -
        fourMinuteTotal,
    ),
  ).toBeLessThanOrEqual(1);
  expect(fourMinuteTotal).toBeGreaterThan(
    Number(oneMinuteTotal.replaceAll(",", "")),
  );
  expect(Math.abs(fourMinuteDps - fourMinuteTotal / 240)).toBeLessThan(1);

  await settings.getByText("1分", { exact: true }).click();
  await calculate(page, 60);
  await expect(total).toHaveText(oneMinuteTotal);
});

test("どちらのサポート枠も重複を避けて変更でき、変更後の編成で再計算する", async ({
  page,
}) => {
  await page.goto("./");
  const metsa = page.getByRole("button", { name: metsaName, exact: true });
  const maple = page.getByRole("button", { name: mapleName, exact: true });
  const lan = page.getByRole("button", { name: lanXiangziName, exact: true });
  const picker = page.getByRole("dialog", { name: "キャラクターを選択" });
  const choice = (name: string) =>
    picker.getByRole("button", { name, exact: true });
  const table = page.getByRole("table", { name: "行動タイムライン" });
  const total = page.locator("#total");

  const main = page.getByRole("heading", {
    name: new RegExp(tushanXiaoyuName),
  });
  await expect(main).toBeVisible();
  await expect(
    main.getByRole("button", { name: tushanXiaoyuName }),
  ).toBeVisible();
  await expect(metsa).toHaveAccessibleDescription("木属性 風属性 支援 (0凸)");
  await calculate(page);
  const initialDamage = await total.textContent();

  await metsa.click({ position: { x: 8, y: 20 } });
  await expect(
    picker.getByRole("checkbox", { name: "編成の最適化" }),
  ).toHaveCount(0);
  await expect(picker.getByRole("heading", { name: "増幅" })).toBeVisible();
  await expect(picker.getByRole("heading", { name: "支援" })).toBeVisible();
  await expect(choice(lanXiangziName)).toHaveAccessibleDescription(
    "氷属性 闇属性",
  );
  await expect(choice(lanXiangziName)).toContainText(/氷\s*\/\s*闇/);
  await expect(choice(metsaName)).toHaveAttribute("aria-pressed", "true");
  await expect(choice(mapleName)).toBeDisabled();
  await picker.getByRole("button", { name: "閉じる" }).click();
  await expect(picker).toBeHidden();
  await expect(metsa).toBeFocused();
  await expect(total).toHaveText(initialDamage ?? "");

  await maple.click();
  await expect(choice(metsaName)).toBeDisabled();
  await page.mouse.click(5, 5);
  await expect(picker).toBeHidden();
  await expect(maple).toBeFocused();
  await expect(total).toHaveText(initialDamage ?? "");

  await metsa.click();
  await choice(lanXiangziName).click();
  await expect(picker).toBeHidden();
  await expect(lan).toBeFocused();
  await expect(
    page.getByRole("button", { name: "千朔の夢", exact: true }),
  ).toBeVisible();
  await expect(total).toHaveText("—");
  await expect(table).toBeHidden();
  const partyDamage = page.getByRole("region", { name: "編成のダメージ割合" });
  await expect(partyDamage).toBeHidden();

  await maple.click();
  await expect(choice(lanXiangziName)).toBeDisabled();
  await expect(choice(metsaName)).toBeEnabled();
  await page.keyboard.press("Escape");
  await calculate(page);
  await expandTimeline(page);

  await expect(table.getByText("幽寒柩").first()).toBeVisible();
  await expect(maple).toBeVisible();
  await expect(table.getByText(metsaName, { exact: true })).toHaveCount(0);
  await expect(total).not.toHaveText(initialDamage ?? "");

  await lan.click();
  await choice(metsaName).click();
  await maple.click();
  await choice(lanXiangziName).click();
  const kiboPicker = page.getByRole("dialog", { name: "キボを選択" });
  const lanCard = page.getByRole("listitem").filter({ has: lan });
  await lanCard.getByRole("button", { name: "黒白無安", exact: true }).click();
  await kiboPicker
    .getByRole("searchbox", { name: "キボの名前を検索" })
    .fill("フログ");
  await kiboPicker
    .getByRole("button", { name: "フログレーミ", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "フログレーミ", exact: true }),
  ).toHaveCount(2);
  await calculate(page);
  await expandTimeline(page);

  await expect(table.getByText("疾る若葉").first()).toBeVisible();
  await expect(table.getByText("幽寒柩").first()).toBeVisible();
  await expect(table.getByText(mapleName, { exact: true })).toHaveCount(0);
  await expect(
    partyDamage.getByText(`フログレーミ（${metsaName}）`, { exact: true }),
  ).toBeVisible();
  await expect(
    partyDamage.getByText(`フログレーミ（${lanXiangziName}）`, { exact: true }),
  ).toBeVisible();
});

test(`主力を${rubinaName}に変更し、${hanYouyouName}と${mittyName}の刻印で計算する`, async ({
  page,
}) => {
  await page.goto("./");
  const picker = page.getByRole("dialog", { name: "キャラクターを選択" });
  const choose = (name: string) =>
    picker.getByRole("button", { name, exact: true });
  const table = page.getByRole("table", { name: "行動タイムライン" });
  const total = page.locator("#total");

  await calculate(page);
  await page
    .getByRole("button", { name: tushanXiaoyuName, exact: true })
    .click();
  await expect(choose(tushanXiaoyuName)).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(choose(hanYouyouName)).toHaveCount(0);
  const optimization = picker.getByRole("checkbox", {
    name: "編成の最適化",
  });
  await expect(optimization).toBeChecked();
  await optimization.press("Enter");
  await expect(choose(tushanXiaoyuName)).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await optimization.press("Space");
  await expect(optimization).not.toBeChecked();
  await choose(rubinaName).click();
  const rubina = page.getByRole("button", { name: rubinaName, exact: true });
  await expect(rubina).toBeFocused();
  await expect(page.getByRole("button", { name: "月下の秘儀" })).toBeVisible();
  await expect(page.getByRole("button", { name: "秘刃の破勢" })).toBeVisible();
  await expect(total).toHaveText("—");
  await expect(table).toBeHidden();

  await page.getByRole("button", { name: metsaName, exact: true }).click();
  await expect(choose(rubinaName)).toHaveCount(0);
  await picker.getByText("6凸", { exact: true }).click();
  await choose(hanYouyouName).click();
  await page.getByRole("button", { name: mapleName, exact: true }).click();
  await expect(choose(hanYouyouName)).toBeDisabled();
  await choose(mittyName).click();
  for (const [label, summary] of [
    ["主力", "チャージ攻撃で1発補給できる"],
    ["バフ維持", "星響スキルからチャージ攻撃を2段"],
    ["刻印供給", "雷の刻印を補う"],
  ]) {
    await page.getByRole("button", { name: `${label}の説明` }).click();
    await expect(page.getByRole("tooltip")).toContainText(summary);
    await page.keyboard.press("Escape");
  }
  const kiboPicker = page.getByRole("dialog", { name: "キボを選択" });
  const animaPicker = page.getByRole("dialog", { name: "アニマを選択" });
  const members = [
    [rubinaName, rubinaId, "ドラグブレイズ", 0, "月下の秘儀", "gekka-no-higi"],
    [
      hanYouyouName,
      hanYouyouId,
      "夢華の九尾",
      6,
      "暴走機関鳶",
      "bousou-kikanchou",
    ],
    [mittyName, mittyId, "ルルネフィ", 6, "飛行訓練", "hikou-kunren"],
  ] as const;
  for (const [name, id, kibo, stage, anima, animaImage] of members) {
    const character = page.getByRole("button", { name, exact: true });
    await expect(character).toHaveAccessibleDescription(
      new RegExp(`\\(${stage}凸\\)`),
    );
    const portrait = character.locator(".character-portrait");
    await expect(portrait).toHaveAttribute("src", new RegExp(`/${id}\\.webp$`));
    await expect
      .poll(() =>
        portrait.evaluate((img: HTMLImageElement) => img.naturalWidth),
      )
      .toBeGreaterThan(0);
    const card = page.getByRole("listitem").filter({ has: character });
    await card.getByRole("button", { name: kibo, exact: true }).click();
    await expect(
      kiboPicker.getByRole("button", {
        name: kibo,
        exact: true,
        pressed: true,
      }),
    ).toBeVisible();
    await kiboPicker.getByRole("button", { name: "閉じる" }).click();

    const animaCard = card.getByRole("button", { name: anima, exact: true });
    const animaIcon = animaCard.locator("img");
    await expect(animaIcon).toHaveAttribute(
      "src",
      new RegExp(`/${animaImage}\\.webp$`),
    );
    const iconPath = await animaIcon.getAttribute("src");
    const isSquareImage = (img: HTMLImageElement) =>
      img.naturalWidth > 0 && img.naturalWidth === img.naturalHeight;
    await expect.poll(() => animaIcon.evaluate(isSquareImage)).toBe(true);
    await animaCard.click();
    const animaChoiceIcon = animaPicker
      .getByRole("button", { name: anima, exact: true })
      .locator("img");
    await expect(animaChoiceIcon).toHaveAttribute("src", iconPath ?? "");
    await expect.poll(() => animaChoiceIcon.evaluate(isSquareImage)).toBe(true);
    await animaPicker.getByRole("button", { name: "閉じる" }).click();
  }
  await page.getByRole("button", { name: hanYouyouName, exact: true }).click();
  await expect(picker.getByRole("radio", { name: "6凸" })).toBeChecked();
  await picker.getByRole("button", { name: "閉じる" }).click();
  await page.getByText("4分", { exact: true }).click();
  await calculate(page);
  await expandTimeline(page);

  await expect(
    table
      .getByRole("row")
      .filter({ hasText: new RegExp(`${hanYouyouName}.*花照る夜.*火\\+1`) })
      .first(),
  ).toBeVisible();
  await expect(
    table
      .getByRole("row")
      .filter({ hasText: new RegExp(`${mittyName}.*迅風の矢.*雷\\+1`) })
      .first(),
  ).toBeVisible();
  await expect(
    table
      .getByRole("row")
      .filter({ hasText: new RegExp(`${rubinaName}.*封印解除！.*火−1・雷−1`) })
      .first(),
  ).toBeVisible();
  const firstUltimate = table
    .getByRole("row")
    .filter({ hasText: "封印解除！" })
    .first();
  const breakWindows = page.locator("#break-windows");
  await breakWindows.locator("summary").click();
  const [start, end] = (
    (await breakWindows.getByRole("listitem").first().textContent()) ?? ""
  )
    .split("〜")
    .map(Number.parseFloat);
  const castTime = Number.parseFloat(
    (await firstUltimate.locator("td").first().textContent()) ?? "",
  );
  expect(castTime).toBeGreaterThanOrEqual(start);
  expect(castTime).toBeLessThan(end);
  const rubinaActions = table.getByRole("row").filter({
    has: page.getByRole("cell", { name: rubinaName, exact: true }),
  });
  const actionNames = await rubinaActions
    .getByRole("cell")
    .and(page.locator("td:nth-child(3)"))
    .allInnerTexts();
  const combatActions = actionNames.filter(
    (action) => action.trim() !== "交代",
  );
  expect(
    combatActions.some(
      (action, index) =>
        action.includes("芸術の舞曲") &&
        /^通常攻撃\s+強化通常攻撃/.test(combatActions[index + 1] ?? ""),
    ),
  ).toBe(true);
  await expect(total).toHaveText(/[\d,]+/);

  await rubina.click();
  await expect(optimization).toBeChecked();
  await optimization.press("Space");
  await choose(tushanXiaoyuName).click();
  await expect(page.getByRole("button", { name: "花ノ舞" })).toBeVisible();
  await expect(
    page.getByRole("button", { name: hanYouyouName, exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: mittyName, exact: true }),
  ).toBeVisible();
});

test("行動指針の説明と画像付きカードを使える", async ({ page }) => {
  await page.goto("./");

  await expect(page.getByText("行動指針", { exact: true })).toHaveCount(3);
  await expect(page.getByText("破竹の勢い", { exact: true })).toBeHidden();
  await page.getByRole("button", { name: "主力の説明" }).focus();
  const tooltip = page.getByRole("tooltip");
  await expect(tooltip).toContainText("風の刻印を補うなら通常攻撃を5段目まで");
  await expect(tooltip).toContainText(
    "縁結び中は通常攻撃から強化特殊チャージ攻撃",
  );
  await page.keyboard.press("Escape");
  const info = page.getByRole("button", { name: "バフ維持の説明" });
  await info.hover();
  await expect(page.getByRole("tooltip")).toContainText(
    "星響スキルと星極スキル",
  );
  await page.keyboard.press("Escape");
  await expect(page.getByRole("tooltip")).toBeHidden();
  await info.focus();
  await expect(page.getByRole("tooltip")).toBeVisible();
  await page.getByRole("button", { name: "刻印供給の説明" }).click();
  await expect(page.getByRole("tooltip")).toContainText(
    "星響スキルの2段目まで",
  );

  const kibo = page.getByRole("button", { name: "モルフォーレ", exact: true });
  const anima = page.getByRole("button", { name: "花ノ舞", exact: true });
  const equipment = page.getByRole("button", {
    name: "大空の調べ",
    exact: true,
  });
  for (const card of [kibo, anima, equipment]) {
    await expect(card).toBeEnabled();
    await expect(card.locator("img")).toHaveJSProperty("complete", true);
    expect(
      await card
        .locator("img")
        .evaluate((image: HTMLImageElement) => image.naturalWidth),
    ).toBeGreaterThan(0);
  }
  expect((await kibo.boundingBox())?.y).toBe((await anima.boundingBox())?.y);

  await page.setViewportSize({ width: 390, height: 844 });
  expect((await anima.boundingBox())?.y ?? 0).toBeGreaterThan(
    (await kibo.boundingBox())?.y ?? Infinity,
  );
});

test("行動指針の文字と説明アイコンの中心が揃う", async ({ page }) => {
  await page.goto("./");
  await page.evaluate(() => document.fonts.ready);
  const triggers = page.getByRole("button", {
    name: /^(主力|バフ維持|刻印供給)の説明$/,
  });
  await expect(triggers).toHaveCount(3);

  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    const offsets = await triggers.evaluateAll((buttons) => {
      const context = document.createElement("canvas").getContext("2d");
      if (!context) throw new Error("文字の計測に失敗しました。");

      return buttons.map((button) => {
        const text = [...button.childNodes].find(
          (node): node is Text =>
            node instanceof Text && node.data.trim() !== "",
        );
        const icon = button.querySelector("svg");
        if (!text || !icon) throw new Error("指針名とアイコンが必要です。");

        const range = document.createRange();
        range.setStart(text, text.data.search(/\S/));
        range.setEnd(text, text.data.trimEnd().length);
        context.font = getComputedStyle(button).font;
        const metrics = context.measureText(text.data.trim());
        const baseline =
          range.getBoundingClientRect().top + metrics.fontBoundingBoxAscent;
        const textCenter =
          baseline +
          (metrics.actualBoundingBoxDescent - metrics.actualBoundingBoxAscent) /
            2;
        const { top, height } = icon.getBoundingClientRect();
        return {
          label: text.data.trim(),
          distance: Math.abs(top + height / 2 - textCenter),
        };
      });
    });

    for (const { label, distance } of offsets) {
      expect(distance, `${width}pxの${label}`).toBeLessThan(1);
    }
  }
});

test("最終進化のキボを探し、同じキボの因子だけを変更して計算できる", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("./?duration=60");
  const main = page.getByRole("listitem").filter({ hasText: tushanXiaoyuName });
  const picker = page.getByRole("dialog", { name: "キボを選択" });
  const total = page.locator("#total");
  const original = main.getByRole("button", {
    name: "モルフォーレ",
    exact: true,
  });
  const search = picker.getByRole("searchbox", { name: "キボの名前を検索" });
  const frog = picker.getByRole("button", {
    name: "フログレーミ",
    exact: true,
  });
  const morphoreFactors = picker.getByLabel("モルフォーレの因子", {
    exact: true,
  });
  const shiny = picker.getByRole("combobox", { name: "輝く因子", exact: true });

  await calculate(page);
  await expect(total).toHaveText(/^[1-9][\d,]+$/);
  const initial = (await total.textContent()) ?? "";
  const initialUrl = page.url();
  await original.click();
  await expect(
    picker.getByRole("button", { name: "モルフォーレ", pressed: true }),
  ).toBeVisible();
  for (const label of ["火", "風", "地", "木", "氷", "水", "雷", "光", "闇"])
    await expect(
      picker
        .getByText(`${label}の刻印付与`, { exact: true })
        .filter({ visible: true })
        .first(),
    ).toBeVisible();
  await expect(picker.getByRole("heading", { name: /その他/ })).toBeVisible();
  await expect(frog).toBeHidden();
  await search.fill("フログ");
  await expect(frog).toBeVisible();
  const filter = picker.getByRole("button", { name: "戦闘効果で絞り込む" });
  const waterMark = picker.getByRole("button", {
    name: "水の刻印付与",
    exact: true,
  });
  await filter.click();
  await waterMark.click();
  await expect(frog).toBeHidden();
  await search.fill("");
  await expect(
    picker.getByRole("button", { name: "メイルジャーク", exact: true }),
  ).toBeVisible();
  await filter.click();
  await expect(waterMark).toHaveAttribute("aria-pressed", "true");
  await expect(waterMark).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(original).toBeFocused();
  await expect(total).toHaveText(initial);

  await original.click();
  await picker.getByRole("button", { name: "すべてのキボを見る" }).click();
  await expect(frog).toBeVisible();
  await picker.getByRole("button", { name: "代表キボに戻る" }).click();
  await expect(frog).toBeHidden();
  await morphoreFactors.press("Enter");
  await expect(
    picker.getByText("破竹の勢い", { exact: true }).filter({ visible: true }),
  ).toBeVisible();
  await expect(shiny).toHaveValue("533815");
  await shiny.selectOption({ label: "力持ち" });
  await expect(
    picker.getByText(/EX強度が170/).filter({ visible: true }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(original).toBeFocused();
  await expect(original).toHaveAccessibleDescription("抜け目ない");
  await expect(page).toHaveURL(initialUrl);
  await expect(total).toHaveText(initial);

  await original.click();
  await morphoreFactors.press("Enter");
  await expect(shiny).toHaveValue("533815");
  await shiny.selectOption({ label: "力持ち" });
  await picker.getByRole("button", { name: "この設定で選択" }).click();
  await expect(original).toBeFocused();
  await expect(original).toHaveAccessibleDescription("力持ち");
  await expect(page).toHaveURL(
    (url) => url.searchParams.get("main.kiboShiny") === "533818",
  );
  await expect(total).toHaveText("—");
  await calculate(page);
  await expect(total).toHaveText(/^[1-9][\d,]+$/);
  await expect(total).not.toHaveText(initial);
  const changed = (await total.textContent()) ?? "";
  await page.reload();
  await waitForResult(page);
  await expect(original).toHaveAccessibleDescription("力持ち");
  await expect(total).toHaveText(changed);

  await original.click();
  await picker
    .getByRole("button", { name: "メイルジャーク", exact: true })
    .click();
  await expect(
    main.getByRole("button", { name: "メイルジャーク", exact: true }),
  ).toHaveAccessibleDescription("抜け目ない");
  await calculate(page);
  await expandTimeline(page);
  await expect(
    page.getByRole("row", { name: /メイルジャークの潜行.*水\+1/ }).first(),
  ).toBeVisible();
});

test("同じロールのアニマだけを選べ、装備セットも変更できる", async ({
  page,
}) => {
  await page.goto("./");
  const main = page.getByRole("listitem").filter({ hasText: tushanXiaoyuName });
  const total = page.locator("#total");
  await calculate(page);
  const initial = await total.textContent();

  await main.getByRole("button", { name: "花ノ舞" }).click();
  const anima = page.getByRole("dialog", { name: "アニマを選択" });
  await expect(anima.getByRole("button", { name: "新生" })).toHaveCount(0);
  await expect(anima.getByRole("button", { name: "未来のスター" })).toHaveCount(
    0,
  );
  await expect(anima.getByText(/Lv\.100|ロール効果/)).toHaveCount(0);
  await expect(
    anima.getByRole("button", { name: "花ノ舞" }),
  ).toHaveAccessibleDescription(/星5/);
  const seal = anima.getByRole("button", { name: "桃花の御札" });
  await expect(seal).toHaveAccessibleDescription(/星4/);
  await seal.click();
  await expect(anima).toBeHidden();
  await expect(main.getByRole("button", { name: "桃花の御札" })).toBeVisible();
  await expect(total).toHaveText("—");
  await calculate(page);
  await expect(total).not.toHaveText(initial ?? "");
  const afterAnima = await total.textContent();

  await main.getByRole("button", { name: "大空の調べ" }).click();
  const equipment = page.getByRole("dialog", { name: "装備セットを選択" });
  await expect(equipment.getByText(/伝説品質・強化\+15・重ね\+6/)).toHaveCount(
    0,
  );
  const optionImages = equipment.getByRole("button").locator("img");
  await expect(optionImages).not.toHaveCount(0);
  await expect
    .poll(() =>
      optionImages.evaluateAll((images) =>
        images.every(
          (img) =>
            img instanceof HTMLImageElement &&
            img.naturalWidth > 0 &&
            img.naturalWidth === img.naturalHeight,
        ),
      ),
    )
    .toBe(true);
  const harmony = equipment.getByRole("button", { name: "星月の和音" });
  const harmonyImage = await harmony
    .locator("img")
    .evaluate((img: HTMLImageElement) => img.src);
  await harmony.focus();
  await page.keyboard.press("Enter");
  await expect(equipment).toBeHidden();
  const equippedHarmony = main.getByRole("button", { name: "星月の和音" });
  await expect(equippedHarmony).toBeVisible();
  await expect(equippedHarmony.locator("img")).toHaveAttribute(
    "src",
    harmonyImage,
  );
  await expect(total).toHaveText("—");
  await calculate(page);
  await expect(total).not.toHaveText(afterAnima ?? "");
  await expect(main.getByRole("button", { name: "桃花の御札" })).toBeVisible();

  const supports = [
    { member: metsaName, equipped: "新生", alternative: "痛くな～い♪" },
    { member: mapleName, equipped: "未来のスター", alternative: "千朔の夢" },
  ];
  for (const { member, equipped, alternative } of supports) {
    const card = page.getByRole("listitem").filter({ hasText: member });
    await card.getByRole("button", { name: equipped }).click();
    await expect(anima.getByRole("button", { name: equipped })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(
      anima.getByRole("button", { name: alternative }),
    ).toBeVisible();
    await expect(anima.getByRole("button", { name: "花ノ舞" })).toHaveCount(0);
    await expect(anima.getByRole("button")).toHaveCount(
      member === mapleName ? 8 : 6,
    );
    await page.keyboard.press("Escape");
  }
});

test(`主力を${shalleName}に変更しても横並びの編成カードの罫線がそろう`, async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("./");
  const party = page.getByRole("region", { name: "編成", exact: true });
  await party
    .getByRole("button", { name: tushanXiaoyuName, exact: true })
    .click();
  await page
    .getByRole("dialog", { name: "キャラクターを選択" })
    .getByRole("button", { name: shalleName, exact: true })
    .click();
  await expect(party.getByRole("button", { name: shalleName })).toBeVisible();
  await page.evaluate(() => document.fonts.ready);

  const cards = party.getByRole("listitem");
  for (const row of [
    cards.locator(".action-guide"),
    cards.getByTitle("キボを変更"),
  ]) {
    const edges = await row.evaluateAll((elements) =>
      elements.map((element) => {
        const { top, bottom } = element.getBoundingClientRect();
        return { top, bottom };
      }),
    );
    expect(edges).toEqual([edges[0], edges[0], edges[0]]);
  }
});

test("主力変更と編成ボタンから選択中の戦闘時間に合う編成を適用する", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 600 });
  await page.goto("./?duration=60");
  const party = page.getByRole("region", { name: "編成", exact: true });
  const cards = party.getByRole("listitem");
  const currentCards = async () =>
    Promise.all(
      (await cards.all()).map((card) =>
        card.getByRole("button").allTextContents(),
      ),
    );
  const picker = page.getByRole("dialog", { name: "キャラクターを選択" });
  const toggle = picker.getByRole("checkbox", { name: "編成の最適化" });
  const optimize = party.getByRole("button", {
    name: "編成を最適化",
  });
  const total = page.locator("#total");
  const selectShalle = async (optimizeOnSelection: boolean) => {
    const main = page.getByRole("button", {
      name: tushanXiaoyuName,
      exact: true,
    });
    await expect(main).toHaveAccessibleDescription(/^主力 /);
    await expect(main.getByText("主力", { exact: true })).toBeVisible();
    await main.press("Enter");
    await expect(toggle).toBeChecked();
    if (!optimizeOnSelection) await toggle.press("Space");
    await expect(
      picker.getByRole("button", { name: metsaName, exact: true }),
    ).toHaveCount(0);
    await picker
      .getByRole("button", { name: shalleName, exact: true })
      .press("Enter");
    await expect(picker).toBeHidden();
    await expect(
      page.getByRole("button", { name: shalleName, exact: true }),
    ).toBeFocused();
  };

  const initialSupports = (await currentCards()).slice(1);
  await selectShalle(false);
  expect((await currentCards()).slice(1)).toEqual(initialSupports);
  await calculate(page);
  const mainCard = cards.first();
  const mainKibo = mainCard.getByTitle("キボを変更");
  await expect(mainKibo).toHaveAccessibleName("アマルテイア");

  await optimize.press("Enter");
  await expect(
    mainCard.getByRole("button", { name: shalleName, exact: true }),
  ).toBeVisible();
  await expect(mainKibo).toHaveAccessibleName("イエローアルビ");
  await expect(
    cards.nth(1).getByRole("button", { name: faridahName, exact: true }),
  ).toBeVisible();
  await expect(
    cards.nth(1).getByRole("button", { name: "フレイムラーガ", exact: true }),
  ).toBeVisible();
  await expect(
    cards.nth(2).getByRole("button", { name: lurukaName, exact: true }),
  ).toBeVisible();
  await expect(
    cards.nth(2).getByRole("button", { name: "ラディーバ", exact: true }),
  ).toBeVisible();
  await expect(total).toHaveText("—");
  await calculate(page);
  const optimizedTotal = (await total.textContent()) ?? "";
  await optimize.press("Enter");
  await expect(total).toHaveText(optimizedTotal);
  const optimizedParty = await currentCards();

  await page.goto("./");
  await selectShalle(true);
  await expect(mainKibo).toHaveAccessibleName("フレイムラーガ");
  await expect(
    cards.nth(1).getByRole("button", { name: lurukaName, exact: true }),
  ).toBeVisible();
  await expect(
    cards.nth(1).getByRole("button", { name: "黒白無安", exact: true }),
  ).toBeVisible();
  await expect(
    cards.nth(2).getByRole("button", { name: faridahName, exact: true }),
  ).toBeVisible();
  await expect(
    cards.nth(2).getByRole("button", { name: "ラディーバ", exact: true }),
  ).toBeVisible();
  const fourMinuteParty = await currentCards();

  await page.getByText("1分", { exact: true }).click();
  expect(await currentCards()).toEqual(fourMinuteParty);
  await optimize.press("Enter");
  expect(await currentCards()).toEqual(optimizedParty);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    320,
  );

  const kiboPicker = page.getByRole("dialog", { name: "キボを選択" });
  await mainKibo.click();
  await kiboPicker.getByRole("searchbox").fill("ギガンシャウラ");
  await kiboPicker
    .getByRole("button", { name: "ギガンシャウラ", exact: true })
    .click();
  await expect(mainKibo).toHaveAccessibleName("ギガンシャウラ");
  expect((await currentCards()).slice(1)).toEqual(optimizedParty.slice(1));
  await optimize.press("Enter");
  expect(await currentCards()).toEqual(optimizedParty);

  await page.getByText("4分", { exact: true }).click();
  expect(await currentCards()).toEqual(optimizedParty);
  await optimize.press("Enter");
  expect(await currentCards()).toEqual(fourMinuteParty);

  const faridah = party.getByRole("button", {
    name: faridahName,
    exact: true,
  });
  await faridah.click();
  await picker.getByText("1凸", { exact: true }).click();
  await picker.getByRole("button", { name: faridahName, exact: true }).click();
  await page.getByText("1分", { exact: true }).click();
  await optimize.press("Enter");
  await expect(faridah).toHaveAccessibleDescription(/\(1凸\)/);
});

test("手動で装備やキャラクターを変更しても別の枠の装備を維持する", async ({
  page,
}) => {
  await page.goto("./");
  const characters = page.getByRole("dialog", { name: "キャラクターを選択" });
  for (const [before, after] of [
    [metsaName, lurukaName],
    [mapleName, anaisName],
  ]) {
    await page.getByRole("button", { name: before, exact: true }).click();
    await characters.getByRole("button", { name: after, exact: true }).click();
  }
  const cardFor = (name: string) =>
    page.getByRole("listitem").filter({
      has: page.getByRole("button", { name, exact: true }),
    });
  const sets = page.getByRole("dialog", { name: "装備セットを選択" });
  const luruka = cardFor(lurukaName);
  const anais = cardFor(anaisName);
  await expect(luruka.getByRole("button", { name: "慈悲の光" })).toBeVisible();
  await anais.getByRole("button", { name: "慈悲の光" }).click();
  await sets.getByRole("button", { name: "反復の奏で" }).click();
  await expect(luruka.getByRole("button", { name: "慈悲の光" })).toBeVisible();
  await anais.getByRole("button", { name: "反復の奏で" }).click();
  await sets.getByRole("button", { name: "慈悲の光" }).click();
  await expect(luruka.getByRole("button", { name: "慈悲の光" })).toBeVisible();
  await expect(anais.getByRole("button", { name: "慈悲の光" })).toBeVisible();
});

test(`${shalleName}のブレイク編成を選び、${starbornName}の凸段階を変えて計算できる`, async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 720 });
  await page.goto("./");
  const picker = page.getByRole("dialog", { name: "キャラクターを選択" });

  for (const [previous, next, stage] of [
    [tushanXiaoyuName, shalleName, "0"],
    [metsaName, cathbelleName, "0"],
    [mapleName, starbornName, "6"],
  ]) {
    await page.getByRole("button", { name: previous, exact: true }).click();
    if (next === shalleName) {
      await picker
        .getByRole("checkbox", { name: "編成の最適化" })
        .press("Space");
    }
    await picker.getByRole("button", { name: next, exact: true }).click();
    await expect(
      page.getByRole("button", { name: next, exact: true }),
    ).toContainText(`(${stage}凸)`);
  }
  await expect(
    page.getByRole("button", { name: "アマルテイア", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "徹底掃除！", exact: true }),
  ).toBeVisible();
  const starborn = page.getByRole("button", {
    name: starbornName,
    exact: true,
  });
  await expect(starborn).toHaveAccessibleDescription(/無属性/);
  const total = page.locator("#total");
  await calculate(page);
  await expect(total).toHaveText(/\d/);
  const maxTuningDamage = await total.textContent();
  await starborn.click();
  await picker.getByText("0凸", { exact: true }).click();
  await picker.getByRole("button", { name: starbornName, exact: true }).click();
  await expect(total).toHaveText("—");
  await calculate(page);
  await expect(total).toHaveText(/\d/);
  await expect(total).not.toHaveText(maxTuningDamage ?? "");
  await expandTimeline(page);
  const timeline = page.getByRole("table", { name: "行動タイムライン" });
  await expect(
    timeline.getByRole("cell", { name: "星響スキル 旋光" }).first(),
  ).toBeVisible();
  await expect(
    timeline.getByText("ブレイク", { exact: true }).first(),
  ).toBeVisible();
});

test("凸段階を選んでからキャラとアニマを確定し、再計算できる", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 400 });
  await page.goto("./");
  const cards = page
    .getByRole("region", { name: "編成" })
    .getByRole("listitem");
  const support = cards.filter({
    has: page.getByRole("button", { name: mapleName, exact: true }),
  });
  const maple = support.getByRole("button", { name: mapleName, exact: true });
  const character = page.getByRole("dialog", { name: "キャラクターを選択" });
  const anima = page.getByRole("dialog", { name: "アニマを選択" });
  const total = page.locator("#total");

  await calculate(page);
  const initial = await total.textContent();
  await maple.click();
  const characterStages = character.getByRole("group", {
    name: "凸段階",
    exact: true,
  });
  await expect(characterStages.getByRole("radio")).toHaveCount(7);
  const stageSix = characterStages.getByRole("radio", { name: "6凸" });
  await expect(stageSix).toBeChecked();
  await expect(stageSix).toBeFocused();
  await stageSix.press("ArrowLeft");
  await expect(
    characterStages.getByRole("radio", { name: "5凸" }),
  ).toBeChecked();
  await page.keyboard.press("Tab");
  await expect(
    character.getByRole("button", { name: cathbelleName }),
  ).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(maple).toBeFocused();
  await expect(maple).toContainText("(6凸)");
  await expect(total).toHaveText(initial ?? "");

  await maple.click();
  await expect(stageSix).toBeChecked();
  await character.getByText("4凸", { exact: true }).click();
  await character
    .getByRole("button", { name: lanXiangziName, exact: true })
    .click();
  const lan = page.getByRole("button", { name: lanXiangziName, exact: true });
  await expect(lan).toContainText("(4凸)");
  await expect(total).toHaveText("—");

  await lan.click();
  await expect(
    characterStages.getByRole("radio", { name: "4凸" }),
  ).toBeChecked();
  await character.getByRole("button", { name: mapleName, exact: true }).click();
  await expect(maple).toContainText("(4凸)");
  await calculate(page);
  const beforeAnima = await total.textContent();

  const futureStar = support.getByRole("button", { name: "未来のスター" });
  await futureStar.click();
  const animaStages = anima.getByRole("group", { name: "凸段階", exact: true });
  await expect(animaStages.getByRole("radio")).toHaveCount(5);
  await expect(animaStages.getByRole("radio", { name: "4凸" })).toBeChecked();
  await anima.getByText("3凸", { exact: true }).click();
  await anima.getByRole("button", { name: "千朔の夢" }).click();
  const dream = support.getByRole("button", { name: "千朔の夢" });
  await expect(dream).toHaveText("千朔の夢 (3凸)");
  await calculate(page);
  await expect(total).not.toHaveText(beforeAnima ?? "");

  await dream.click();
  await anima.getByText("0凸", { exact: true }).click();
  await anima.getByRole("button", { name: "千朔の夢" }).click();
  await expect(dream).toHaveText("千朔の夢 (0凸)");
  await expect(total).toHaveText("—");

  await dream.click();
  await expect(animaStages.getByRole("radio", { name: "0凸" })).toBeChecked();
  await anima.getByRole("button", { name: "未来のスター" }).click();
  await expect(futureStar).toHaveText("未来のスター (0凸)");
});
