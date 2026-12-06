import { expect, test } from "@playwright/test";

test("計算ボタンで総ダメージとタイムラインを表示する", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("./");

  await expect(
    page.getByRole("heading", { name: "ダメージシミュレーター" }),
  ).toBeVisible();
  await expect(
    page.getByRole("table", { name: "行動タイムライン" }),
  ).toBeHidden();

  const calculate = page.getByRole("button", { name: "計算する" });
  await calculate.click();

  const table = page.getByRole("table", { name: "行動タイムライン" });
  await expect(table).toBeVisible();
  await expect(table.locator("tbody tr").first()).toContainText(
    "0.00秒メーツァ出場",
  );
  await expect(table.getByText("キラキラ旋風 2段目").first()).toBeVisible();
  await expect(table.getByText("幻惑の風").first()).toBeVisible();
  await expect(page.locator("#total")).toHaveText(/^[1-9][\d,]+$/);
  await expect(page.locator("#dps")).toHaveText(/^[1-9][\d,]+$/);

  const firstTotal = await page.locator("#total").textContent();
  const firstRowCount = await table.locator("tbody tr").count();
  await calculate.click();
  await expect(page.locator("#total")).toHaveText(firstTotal ?? "");
  await expect(table.locator("tbody tr")).toHaveCount(firstRowCount);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    390,
  );
});

test("どちらのサポート枠も重複を避けて変更でき、変更後の編成で再計算する", async ({
  page,
}) => {
  await page.goto("./");
  const first = page.getByRole("combobox", { name: "サポート 1" });
  const second = page.getByRole("combobox", { name: "サポート 2" });
  const calculate = page.getByRole("button", { name: "計算する" });
  const table = page.getByRole("table", { name: "行動タイムライン" });
  const total = page.locator("#total");

  await expect(page.getByRole("heading", { name: "塗山小玉" })).toBeVisible();
  await expect(first.getByRole("option", { name: "メイプル" })).toBeDisabled();
  await expect(second.getByRole("option", { name: "メーツァ" })).toBeDisabled();
  await calculate.click();
  const initialDamage = await total.textContent();

  await first.selectOption({ label: "蘭香子" });
  await expect(page.getByText("千朔の夢")).toBeVisible();
  await expect(second.getByRole("option", { name: "蘭香子" })).toBeDisabled();
  await expect(second.getByRole("option", { name: "メーツァ" })).toBeEnabled();
  await expect(total).toHaveText("—");
  await expect(table).toBeHidden();
  await calculate.click();

  await expect(table.getByText("幽寒柩").first()).toBeVisible();
  await expect(table.getByText("キラキラ旋風 2段目").first()).toBeVisible();
  await expect(table.getByText("メーツァ", { exact: true })).toHaveCount(0);
  await expect(total).not.toHaveText(initialDamage ?? "");

  await first.selectOption({ label: "メーツァ" });
  await second.selectOption({ label: "蘭香子" });
  await expect(first.getByRole("option", { name: "蘭香子" })).toBeDisabled();
  await expect(page.getByText("フログレーミ", { exact: true })).toHaveCount(2);
  await calculate.click();

  await expect(table.getByText("疾る若葉").first()).toBeVisible();
  await expect(table.getByText("幽寒柩").first()).toBeVisible();
  await expect(table.getByText("メイプル", { exact: true })).toHaveCount(0);
});
