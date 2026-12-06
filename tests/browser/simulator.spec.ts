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
  const metsa = page.getByRole("button", { name: "メーツァ", exact: true });
  const maple = page.getByRole("button", { name: "メイプル", exact: true });
  const lan = page.getByRole("button", { name: "蘭香子", exact: true });
  const picker = page.getByRole("dialog", { name: "キャラクターを選択" });
  const choice = (name: string) =>
    picker.getByRole("button", { name, exact: true });
  const calculate = page.getByRole("button", { name: "計算する" });
  const table = page.getByRole("table", { name: "行動タイムライン" });
  const total = page.locator("#total");

  const main = page.getByRole("heading", { name: /塗山小玉/ });
  await expect(main).toBeVisible();
  await expect(main.getByRole("button")).toHaveCount(0);
  await expect(metsa).toHaveAccessibleDescription("木属性 風属性 支援");
  await calculate.click();
  const initialDamage = await total.textContent();

  await metsa.click({ position: { x: 8, y: 20 } });
  await expect(picker.getByRole("heading", { name: "増幅" })).toBeVisible();
  await expect(picker.getByRole("heading", { name: "支援" })).toBeVisible();
  await expect(choice("蘭香子")).toHaveAccessibleDescription("氷属性 闇属性");
  await expect(choice("蘭香子")).toContainText(/氷\s*\/\s*闇/);
  await expect(choice("メーツァ")).toHaveAttribute("aria-pressed", "true");
  await expect(choice("メイプル")).toBeDisabled();
  await picker.getByRole("button", { name: "閉じる" }).click();
  await expect(picker).toBeHidden();
  await expect(metsa).toBeFocused();
  await expect(total).toHaveText(initialDamage ?? "");

  await maple.click();
  await expect(choice("メーツァ")).toBeDisabled();
  await page.mouse.click(5, 5);
  await expect(picker).toBeHidden();
  await expect(maple).toBeFocused();
  await expect(total).toHaveText(initialDamage ?? "");

  await metsa.click();
  await choice("蘭香子").click();
  await expect(picker).toBeHidden();
  await expect(lan).toBeFocused();
  await expect(page.getByText("千朔の夢")).toBeVisible();
  await expect(total).toHaveText("—");
  await expect(table).toBeHidden();

  await maple.click();
  await expect(choice("蘭香子")).toBeDisabled();
  await expect(choice("メーツァ")).toBeEnabled();
  await page.keyboard.press("Escape");
  await calculate.click();

  await expect(table.getByText("幽寒柩").first()).toBeVisible();
  await expect(table.getByText("キラキラ旋風 2段目").first()).toBeVisible();
  await expect(table.getByText("メーツァ", { exact: true })).toHaveCount(0);
  await expect(total).not.toHaveText(initialDamage ?? "");

  await lan.click();
  await choice("メーツァ").click();
  await maple.click();
  await choice("蘭香子").click();
  await expect(
    page.getByRole("button", { name: "フログレーミ", exact: true }),
  ).toHaveCount(2);
  await calculate.click();

  await expect(table.getByText("疾る若葉").first()).toBeVisible();
  await expect(table.getByText("幽寒柩").first()).toBeVisible();
  await expect(table.getByText("メイプル", { exact: true })).toHaveCount(0);
});

test("行動指針の説明と名前だけの画像付きカードを使える", async ({ page }) => {
  await page.goto("./");

  await expect(page.getByText("行動指針", { exact: true })).toHaveCount(3);
  await expect(page.getByText("破竹の勢い", { exact: true })).toHaveCount(0);
  const info = page.getByRole("button", { name: "バフ維持の説明" });
  await info.hover();
  await expect(page.getByRole("tooltip")).toContainText(
    "かけ直せるタイミングで出場します",
  );
  await page.keyboard.press("Escape");
  await expect(page.getByRole("tooltip")).toBeHidden();
  await info.focus();
  await expect(page.getByRole("tooltip")).toBeVisible();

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
  await kibo.click();
  await expect(page.getByRole("dialog")).toBeHidden();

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
