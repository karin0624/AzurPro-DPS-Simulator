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
