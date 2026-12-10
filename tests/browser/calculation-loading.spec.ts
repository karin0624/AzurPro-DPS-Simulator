import { expect, test } from "@playwright/test";

const workerScript = "**/simulation-worker-*.js";

test("計算中の表示から結果に切り替わり、入力変更で前の計算を破棄できる", async ({
  page,
}) => {
  const resume = Promise.withResolvers<void>();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route(workerScript, async (route) => {
    await resume.promise;
    await route.continue();
  });
  await page.goto("./");
  const calculate = page.locator("#calculate");
  const loading = page.getByText("ダメージを計算中…", { exact: true });

  try {
    await calculate.focus();
    await page.keyboard.press("Enter");
    await expect(calculate).toHaveAccessibleName("計算中…");
    await expect(calculate).toBeFocused();
    await expect(calculate).toBeDisabled();
    await expect(loading).toBeVisible();
    await expect(page.getByRole("status")).toHaveText("ダメージを計算中です。");
    await expect(page.locator("#total")).toBeHidden();

    await page.getByText("1分", { exact: true }).click();
    await expect(loading).toBeHidden();
    await expect(calculate).toBeEnabled();
    await expect(page.locator("#total")).toHaveText("—");
    await calculate.click();
    await expect(loading).toBeVisible();
  } finally {
    resume.resolve();
  }

  await expect(page.getByRole("heading", { name: "60秒の結果" })).toBeVisible();
  await expect(loading).toBeHidden();
  await expect(calculate).toHaveAccessibleName("計算する");
  await expect(page.locator("#total")).toHaveText(/^[1-9][\d,]+$/);
  await expect(page).toHaveURL(/duration=60.*result=1/);
});

test("計算に失敗した場合にエラーを表示し、同じ条件で再計算できる", async ({
  page,
}) => {
  await page.route(workerScript, (route) => route.abort(), { times: 1 });
  await page.goto("./?duration=60");
  const calculate = page.getByRole("button", { name: "計算する" });
  await calculate.click();

  await expect(page.getByText(/計算に失敗しました/)).toBeVisible();
  await expect(page.locator("#total")).toHaveText("—");
  await expect(page).not.toHaveURL(/result=1/);
  await calculate.click();
  await expect(page.getByRole("heading", { name: "60秒の結果" })).toBeVisible();
  await expect(page.getByText(/計算に失敗しました/)).toBeHidden();
});
