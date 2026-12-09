import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import type { BattleTimeline } from "../../src/validation/timeline.ts";

const observation: BattleTimeline = {
  version: 1,
  id: "replay",
  source: { kind: "observation", label: "映像の記録" },
  clocks: [
    { id: "battle", unit: "ms" },
    { id: "video", unit: "frame", framesPerSecond: 60 },
  ],
  coverage: [{ clock: "video", range: [100, 160], phases: ["activation"] }],
  events: [
    {
      id: "start",
      phase: "activation",
      actorId: "maple",
      skillId: "skill-a",
      time: { video: [121, 123], battle: [1200, 1260] },
      status: "candidate",
      alternatives: [{ actorId: "metsa", skillId: "skill-b" }],
    },
    {
      id: "later",
      phase: "state",
      actorId: "maple",
      skillId: "state-a",
      time: {},
      after: ["start"],
    },
  ],
};

test("映像の時刻幅と候補を確認し、同じタイムラインを保存する", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 600 });
  await page.goto("./");
  const opener = page.getByRole("button", { name: "タイムラインJSONを開く" });
  const choose = page.waitForEvent("filechooser");
  await opener.press("Enter");
  await (await choose).setFiles({
    name: "replay.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(observation)),
  });

  const panel = page.getByRole("region", { name: "映像の記録" });
  await expect(panel.getByText("battle 1200–1260 ms")).toBeVisible();
  await expect(
    panel.getByText("video 121–123 フレーム（60 fps）"),
  ).toBeVisible();
  await expect(panel.getByText("別候補 metsa / skill-b")).toBeVisible();
  await expect(panel.getByText("時刻不明")).toBeVisible();
  await expect(panel.getByText("start の後", { exact: false })).toBeVisible();
  await panel.getByText("記録範囲").click();
  await expect(
    panel.getByText("video 100–160 フレーム（60 fps） · 発動"),
  ).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    320,
  );

  const download = page.waitForEvent("download");
  await panel.getByRole("button", { name: "タイムラインをJSONで保存" }).click();
  const path = await (await download).path();
  expect(JSON.parse(await readFile(path, "utf8"))).toEqual(observation);
  await panel.getByRole("button", { name: "閉じる" }).press("Enter");
  await expect(panel).toBeHidden();
  await expect(opener).toBeFocused();

  await page.locator('[data-file-input="timeline"]').setInputFiles({
    name: "broken.json",
    mimeType: "application/json",
    buffer: Buffer.from('{"version":2}'),
  });
  await expect(page.getByText(/broken\.json を読み込めません。/)).toBeVisible();
  await expect(panel).toBeHidden();
});

test("通常の計算結果をタイムラインJSONで保存して開き直せる", async ({
  page,
}) => {
  await page.goto("./?duration=60");
  const save = page.getByRole("button", { name: "計算結果をJSONで保存" });
  await expect(save).toBeDisabled();
  await page.getByRole("button", { name: "計算する" }).click();
  const url = page.url();
  const damage = await page.locator("#total").textContent();
  const download = page.waitForEvent("download");
  await save.click();
  const file = await download;
  const path = await file.path();
  const body = await readFile(path);
  const timeline: BattleTimeline = JSON.parse(body.toString());
  expect(timeline.source.kind).toBe("simulation");
  expect(timeline.events.some(({ phase }) => phase === "hit")).toBe(true);

  await page.locator('[data-file-input="timeline"]').setInputFiles({
    name: file.suggestedFilename(),
    mimeType: "application/json",
    buffer: body,
  });
  await expect(
    page.getByRole("table", { name: "読み込んだタイムライン" }),
  ).toBeVisible();
  await expect(page.locator("#total")).toHaveText(damage ?? "");
  expect(page.url()).toEqual(url);
});

test("ケースJSONの開始状態を使ってWebで同じ戦闘を再計算する", async ({
  page,
}) => {
  await page.goto("./");
  const url = page.url();
  const opener = page.getByRole("button", { name: "ケースJSONを実行" });
  const panel = page.getByRole("region", { name: "戦闘途中のケース" });
  for (const charge of [100, 0]) {
    const choose = page.waitForEvent("filechooser");
    await opener.press("Enter");
    await (await choose).setFiles({
      name: "partial-battle.json",
      mimeType: "application/json",
      buffer: Buffer.from(
        JSON.stringify({
          version: 1,
          id: "partial-battle",
          label: "戦闘途中のケース",
          durationMs: 3000,
          members: [
            {
              id: "rubina",
              level: 80,
              tuning: 0,
              stats: { baseAttack: 450 },
              equipment: { state: "unknown" },
              skillLevels: { resonance: { state: "observed", value: 3 } },
            },
          ],
          enemy: { level: 80, defense: 300 },
          initialState: {
            opening: "already-active",
            activeMemberId: "rubina",
            charges: { rubina: charge },
            marks: { fire: { state: "unknown" } },
          },
        }),
      ),
    });
    const action = charge === 100 ? "封印解除！" : "芸術の舞曲";
    await expect(panel.getByText(`${action} · 発動`)).toBeVisible();
    await expect(panel.getByText(/3秒 · 総ダメージ.*計算条件/)).toBeVisible();
    await expect(
      panel.getByText(/未確認 · \/members\/0\/equipment/),
    ).toBeHidden();
    await panel.getByText("計算条件", { exact: true }).click();
    await expect(
      panel.getByText(/未確認 · \/members\/0\/equipment/),
    ).toBeVisible();
    await expect(
      panel.getByText(/未実装 · \/members\/0\/skillLevels\/resonance/),
    ).toBeVisible();
    await expect(
      panel.getByText(/\/initialState\/marks\/fire.*Starts at 0/),
    ).toBeVisible();
  }
  await expect(page.locator("#total")).toHaveText("—");
  expect(page.url()).toEqual(url);
});
