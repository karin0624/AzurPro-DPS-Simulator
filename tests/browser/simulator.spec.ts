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
  await expect(
    page.getByRole("button", { name: "千朔の夢", exact: true }),
  ).toBeVisible();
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
  await expect(page.getByText("破竹の勢い", { exact: true })).toBeHidden();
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

test("キボを比較し、固定因子を確認してから編成に反映する", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("./");
  const main = page.getByRole("listitem").filter({ hasText: "塗山小玉" });
  const picker = page.getByRole("dialog", { name: "キボを選択" });
  const calculate = page.getByRole("button", { name: "計算する" });
  const total = page.locator("#total");
  const original = main.getByRole("button", { name: "モルフォーレ" });

  await calculate.click();
  const initial = await total.textContent();
  await original.click();
  await expect(
    picker.getByRole("radio", { name: "モルフォーレ" }),
  ).toBeChecked();
  await expect(picker.getByRole("radio")).toHaveCount(3);
  await expect(picker.getByText(/計算対応のキボ|キボごとに固定/)).toHaveCount(
    0,
  );
  await page.keyboard.press("Tab");
  await page.keyboard.press("ArrowRight");
  await expect(
    picker.getByRole("radio", { name: "フログレーミ" }),
  ).toBeChecked();
  await expect(picker.getByRole("heading", { name: "先天因子" })).toBeVisible();
  await expect(picker.getByRole("heading", { name: "輝く因子" })).toBeVisible();
  await picker.getByText("頭脳明晰", { exact: true }).click();
  await expect(picker.getByText(/全属性ダメージが15%増加/)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(original).toBeFocused();
  await expect(total).toHaveText(initial ?? "");

  await original.click();
  await expect(
    picker.getByRole("radio", { name: "モルフォーレ" }),
  ).toBeChecked();
  await picker.getByText("モフリーネ", { exact: true }).click();
  await expect(picker.getByText("焦燥", { exact: true })).toBeVisible();
  await expect(
    picker.getByRole("button", { name: "このキボを選択" }),
  ).toBeVisible();
  await picker.getByRole("radio", { name: "モフリーネ" }).focus();
  await page.keyboard.press("Enter");
  await expect(main.getByRole("button", { name: "モフリーネ" })).toBeFocused();
  await expect(total).toHaveText("—");
  await calculate.click();
  const table = page.getByRole("table", { name: "行動タイムライン" });
  await expect(table.getByText("幻惑の風")).toHaveCount(0);
  await expect(table.getByText("もふもふ爆弾").first()).toBeVisible();
  await expect(total).not.toHaveText(initial ?? "");
});

test("同じロールのアニマだけを選べ、装備セットも変更できる", async ({
  page,
}) => {
  await page.goto("./");
  const main = page.getByRole("listitem").filter({ hasText: "塗山小玉" });
  const calculate = page.getByRole("button", { name: "計算する" });
  const total = page.locator("#total");
  await calculate.click();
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
  await expect(main.getByRole("button", { name: "桃花の御札" })).toBeVisible();
  await expect(total).toHaveText("—");
  await calculate.click();
  await expect(total).not.toHaveText(initial ?? "");
  const afterAnima = await total.textContent();

  await main.getByRole("button", { name: "大空の調べ" }).click();
  const equipment = page.getByRole("dialog", { name: "装備セットを選択" });
  await expect(equipment.getByText(/伝説品質・強化\+15・重ね\+6/)).toHaveCount(
    0,
  );
  await equipment.getByRole("button", { name: "星月の和音" }).click();
  await expect(main.getByRole("button", { name: "星月の和音" })).toBeVisible();
  await expect(total).toHaveText("—");
  await calculate.click();
  await expect(total).not.toHaveText(afterAnima ?? "");
  await expect(main.getByRole("button", { name: "桃花の御札" })).toBeVisible();

  const supports = [
    { member: "メーツァ", equipped: "新生", alternative: "痛くな～い♪" },
    { member: "メイプル", equipped: "未来のスター", alternative: "千朔の夢" },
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
    await expect(anima.getByRole("button")).toHaveCount(3);
    await page.keyboard.press("Escape");
  }
});

test("調律とアニマランクを選んでダメージを再計算できる", async ({ page }) => {
  await page.goto("./");
  const card = (name: string) =>
    page.getByRole("listitem").filter({ hasText: name });
  const maple = card("メイプル");
  const tuning = maple.getByRole("combobox", { name: "調律" });
  const rank = maple.getByRole("combobox", { name: "アニマランク" });
  const calculate = page.getByRole("button", { name: "計算する" });
  const total = page.locator("#total");

  for (const name of ["塗山小玉", "メーツァ"])
    await expect(
      card(name).getByRole("combobox", { name: "調律" }),
    ).toBeDisabled();

  await expect(tuning).toHaveValue("6");
  await expect(tuning.getByRole("option")).toHaveCount(7);
  await expect(rank).toHaveValue("4");
  await expect(rank.getByRole("option")).toHaveText([
    "Lv.1",
    "Lv.2",
    "Lv.3",
    "Lv.4",
    "Lv.5",
  ]);
  await calculate.click();
  const initial = await total.textContent();

  await tuning.selectOption("0");
  await expect(total).toHaveText("—");
  await calculate.click();
  const untuned = await total.textContent();
  expect(untuned).not.toBe(initial);

  await rank.selectOption("0");
  await expect(total).toHaveText("—");
  await calculate.click();
  await expect(total).not.toHaveText(untuned ?? "");

  const picker = page.getByRole("dialog", { name: "アニマを選択" });
  await maple.getByRole("button", { name: "未来のスター" }).click();
  await picker.getByRole("button", { name: "千朔の夢" }).click();
  await expect(rank).toHaveValue("0");
  await maple.getByRole("button", { name: "千朔の夢" }).click();
  await picker.getByRole("button", { name: "未来のスター" }).click();
  await expect(rank).toHaveValue("4");
  await expect(tuning).toHaveValue("0");
});
