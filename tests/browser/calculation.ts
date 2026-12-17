import type { Page } from "@playwright/test";

export async function waitForResult(page: Page, seconds?: 60 | 240) {
  const name = seconds ? `${seconds}秒の結果` : /^\d+秒の結果$/;
  await page.getByRole("heading", { name, exact: true }).waitFor();
}

export async function calculate(page: Page, seconds?: 60 | 240) {
  await page.getByRole("button", { name: "計算する" }).click();
  await waitForResult(page, seconds);
}
