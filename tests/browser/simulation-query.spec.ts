import { expect, test } from "@playwright/test";
import {
  mapleId,
  mapleName,
  metsaId,
  metsaName,
  shalleId,
  shalleName,
  tushanXiaoyuName,
} from "../characters/identities.ts";
import { calculate, waitForResult } from "./calculation.ts";

test("戦闘時間・編成・結果をURLから復元できる", async ({ page, context }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("./?ref=test#party-heading");
  const cards = page
    .getByRole("region", { name: "編成" })
    .getByRole("listitem");
  const main = cards.first();
  const character = page.getByRole("dialog", { name: "キャラクターを選択" });
  const anima = page.getByRole("dialog", { name: "アニマを選択" });
  const kibo = page.getByRole("dialog", { name: "キボを選択" });
  const equipment = page.getByRole("dialog", { name: "装備セットを選択" });
  const total = page.locator("#total");

  const beforeCharacter = page.url();
  await main.getByRole("button", { name: tushanXiaoyuName }).click();
  await expect(page).toHaveURL(beforeCharacter);
  await character.getByText("1凸", { exact: true }).click();
  await expect(page).toHaveURL(beforeCharacter);
  await character.getByRole("button", { name: shalleName }).click();
  await expect(main.getByRole("button", { name: shalleName })).toBeFocused();
  const optimizedSupports = (await cards.allInnerTexts()).slice(1);
  const afterCharacter = page.url();
  await page.goBack();
  await expect(page).toHaveURL(beforeCharacter);
  await expect(page.getByRole("radio", { name: "4分" })).toBeChecked();
  await expect(
    main.getByRole("button", { name: tushanXiaoyuName }),
  ).toBeVisible();
  await expect(
    cards.nth(1).getByRole("button", { name: metsaName }),
  ).toBeVisible();
  await expect(
    cards.nth(2).getByRole("button", { name: mapleName }),
  ).toBeVisible();
  await page.goForward();
  await expect(page).toHaveURL(afterCharacter);

  await main.getByRole("button", { name: shalleName }).click();
  await character.getByText("3凸", { exact: true }).click();
  await character.getByRole("button", { name: shalleName }).click();
  const afterStage = page.url();
  await page.goBack();
  await expect(page).toHaveURL(afterCharacter);
  await expect(main.getByRole("button", { name: shalleName })).toContainText(
    "(1凸)",
  );
  await page.goForward();
  await expect(page).toHaveURL(afterStage);
  await expect(main.getByRole("button", { name: shalleName })).toContainText(
    "(3凸)",
  );

  await main.getByTitle("キボを変更").click();
  await kibo.getByRole("searchbox").fill("ギガンシャウラ");
  await kibo
    .getByRole("button", { name: "ギガンシャウラ", exact: true })
    .click();

  await main.getByRole("button", { name: "夜に羽ばたく想い" }).click();
  await anima.getByText("2凸", { exact: true }).click();
  await anima.getByRole("button", { name: "修行中" }).click();
  await expect(main.getByRole("button", { name: "修行中" })).toHaveText(
    "修行中 (2凸)",
  );

  const beforeEquipment = page.url();
  await main.getByRole("button", { name: "秘刃の破勢" }).click();
  await equipment.getByRole("button", { name: "星月の和音" }).click();
  await calculate(page);
  await expect(total).toHaveText(/^[1-9][\d,]+$/);
  const calculatedTotal = (await total.textContent()) ?? "";
  const calculatedUrl = page.url();
  const url = new URL(calculatedUrl);
  expect(url.searchParams.get("ref")).toBe("test");
  expect(url.searchParams.get("main.anima")).toBe("in-training");
  expect(url.searchParams.get("main.equipment")).toBe("seigetsu-no-waon");
  expect(url.searchParams.get("main.kiboShiny")).toBe("533815");
  expect(url.hash).toBe("#party-heading");

  await page.goBack();
  await expect(page).toHaveURL(beforeEquipment);
  await expect(main.getByRole("button", { name: "秘刃の破勢" })).toBeVisible();
  await expect(total).toHaveText("—");
  await page.goForward();
  await expect(page).toHaveURL(calculatedUrl);
  await waitForResult(page, 240);
  await expect(total).toHaveText(calculatedTotal);

  await page.getByText("1分", { exact: true }).click();
  const uncalculatedUrl = page.url();
  await expect(total).toHaveText("—");
  await page.goBack();
  await expect(page).toHaveURL(calculatedUrl);
  await waitForResult(page, 240);
  await expect(page.getByRole("radio", { name: "4分" })).toBeChecked();
  await expect(total).toHaveText(calculatedTotal);
  await page.goForward();
  await expect(page).toHaveURL(uncalculatedUrl);
  await expect(page.getByRole("radio", { name: "1分" })).toBeChecked();
  await expect(total).toHaveText("—");

  await page.reload();
  await expect(page.getByRole("radio", { name: "1分" })).toBeChecked();
  await expect(main.getByRole("button", { name: shalleName })).toContainText(
    "(3凸)",
  );
  await expect(
    main.getByRole("button", { name: "ギガンシャウラ" }),
  ).toBeVisible();
  await expect(main.getByRole("button", { name: "修行中" })).toContainText(
    "(2凸)",
  );
  await expect(main.getByRole("button", { name: "星月の和音" })).toBeVisible();
  await expect(cards).toHaveText(
    [new RegExp(shalleName), ...optimizedSupports],
    {
      useInnerText: true,
    },
  );
  await expect(total).toHaveText("—");

  const shared = await context.newPage();
  await shared.goto(calculatedUrl);
  await waitForResult(shared, 240);
  await expect(shared.locator("#total")).toHaveText(calculatedTotal);
  await shared.getByRole("button", { name: "0.00秒 ～ 30.00秒の行動" }).click();
  await expect(
    shared.getByRole("table", { name: "行動タイムライン" }),
  ).toBeVisible();
});

test("日本語名を使う旧URLを固定IDに更新して編成と結果を復元する", async ({
  page,
}) => {
  const query = new URLSearchParams({
    main: shalleId,
    "main.anima": "修行中",
    "main.animaStage": "2",
    "main.equipment": "星月の和音",
    "support1.anima": "痛くな～い♪",
    "support2.equipment": "旅路の錬磨",
    result: "1",
    ref: "shared",
  });
  await page.goto(`./?${query}#party-heading`);
  const cards = page
    .getByRole("region", { name: "編成" })
    .getByRole("listitem");
  const main = cards.first();
  await expect(main.getByRole("button", { name: "修行中" })).toContainText(
    "(2凸)",
  );
  await expect(main.getByRole("button", { name: "星月の和音" })).toBeVisible();
  await expect(
    cards.nth(1).getByRole("button", { name: "痛くな～い♪" }),
  ).toBeVisible();
  await expect(
    cards.nth(2).getByRole("button", { name: "旅路の錬磨" }),
  ).toBeVisible();
  await waitForResult(page);
  await expect(page.locator("#total")).toHaveText(/^[1-9][\d,]+$/);

  query.set("main.anima", "in-training");
  query.set("main.equipment", "seigetsu-no-waon");
  query.set("support1.anima", "itakunai");
  query.set("support2.equipment", "tabiji-no-renma");
  await expect(page).toHaveURL(
    (url) =>
      url.searchParams.toString() === query.toString() &&
      url.hash === "#party-heading",
  );
});

test("無効なURL条件には選択可能な既定値を使う", async ({ page }) => {
  const query = new URLSearchParams({
    duration: "0",
    main: metsaId,
    support1: mapleId,
    support2: mapleId,
    "main.characterStage": "7",
    "main.kibo": "constructor",
    "main.kiboShiny": "533818",
    "main.anima": "rebirth",
    "main.animaStage": "5",
    "main.equipment": "unknown",
    result: "1",
  });
  await page.goto(`./?${query}`);
  const cards = page
    .getByRole("region", { name: "編成" })
    .getByRole("listitem");
  const main = cards.first();
  await expect(page.getByRole("radio", { name: "4分" })).toBeChecked();
  await expect(
    main.getByRole("button", { name: tushanXiaoyuName }),
  ).toContainText("(0凸)");
  await expect(
    main.getByRole("button", { name: "モルフォーレ" }),
  ).toHaveAccessibleDescription("抜け目ない");
  await expect(main.getByRole("button", { name: "花ノ舞" })).toContainText(
    "(0凸)",
  );
  await expect(main.getByRole("button", { name: "大空の調べ" })).toBeVisible();
  await expect(
    cards.nth(1).getByRole("button", { name: mapleName }),
  ).toBeVisible();
  await expect(
    cards.nth(2).getByRole("button", { name: metsaName }),
  ).toBeVisible();
  await waitForResult(page, 240);
});
