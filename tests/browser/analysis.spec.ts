import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { calculate } from "./calculation.ts";

test("計算した編成の案内文と分析用JSONを取得でき、変更後は古い結果を利用できない", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("./?duration=60");
  const open = page.getByRole("button", { name: "AIで分析" });
  await expect(open).toBeHidden();
  await calculate(page, 60);
  await open.click();
  const dialog = page.getByRole("dialog", { name: "AIで分析" });
  const copy = dialog.getByRole("button", { name: "AIへの案内文をコピー" });
  await copy.click();
  await expect(
    dialog.getByRole("button", { name: "コピーしました" }),
  ).toBeVisible();
  await expect(copy).toBeVisible();
  const guide = await page.evaluate(() => navigator.clipboard.readText());
  expect(guide).toContain(page.url());
  expect(guide).toContain("DOM");
  await expect(dialog.locator("textarea")).toHaveCount(0);
  await dialog.getByText("コピーする内容を確認").click();
  await expect(dialog.getByRole("textbox")).toHaveValue(guide);
  await dialog.getByText("AIがサイトを操作できない場合").click();
  const download = page.waitForEvent("download");
  await dialog.getByRole("button", { name: /JSON/ }).click();
  const report = JSON.parse(
    await readFile(await (await download).path(), "utf8"),
  );
  expect(report.selection.url).toBe(page.url());
  expect(
    report.summary.totalDamage.toLocaleString("ja", {
      maximumFractionDigits: 0,
    }),
  ).toBe(await page.locator("#total").textContent());
  expect(report.initialState.actors).toHaveLength(6);
  expect(report.decisions[0].selected).toBeTruthy();
  expect(report.effects.length).toBeGreaterThan(0);
  const action = report.timeline.find(
    (entry: { damage: number }) => entry.damage > 0,
  );
  const event = report.damageEvents[action.damageEventIds[0]];
  expect(report.formulas[event.formulaId].factors.length).toBeGreaterThan(0);
  await page.keyboard.press("Escape");
  await page.getByText("4分", { exact: true }).click();
  await expect(open).toBeHidden();
});

test.use({
  launchOptions: async ({ launchOptions }, use) =>
    use({ ...launchOptions, args: ["--enable-features=WebMCP"] }),
});
test("WebMCPから別条件で試算でき、前の結果の詳細も取得できる", async ({
  page,
}) => {
  await page.goto("./?duration=60");
  const call = async (name: string, input: object = {}) =>
    page.evaluate(
      async ({ name, input }) => {
        type Tool = { name: string };
        const { modelContext } = document as Document & {
          modelContext: {
            getTools(): Promise<Tool[]>;
            executeTool(tool: Tool, params: object): Promise<string>;
          };
        };
        const tool = (await modelContext.getTools()).find(
          (t) => t.name === name,
        );
        if (!tool) throw new Error(name);
        const response = JSON.parse(
          await modelContext.executeTool(tool, input),
        );
        const text = response.content[0].text;
        return response.isError ? { error: text } : JSON.parse(text);
      },
      { name, input },
    );
  const current = await call("get_current_party");
  const options = await call("get_options");
  expect(options.duration).toContain(60);
  const a = await call("simulate", { url: current.url });
  expect(
    a.summary.byActor.some(
      (actor: { jointAttackStanceDamage?: number }) =>
        actor.jointAttackStanceDamage,
    ),
  ).toBe(true);
  const b = await call("simulate", { changes: { "main.characterStage": 1 } });
  expect(b.summary.totalDamage).not.toBe(a.summary.totalDamage);
  expect(await call("get_current_party")).toEqual(current);
  expect(
    (await call("simulate", { changes: { "main.characterStage": 10 } })).error,
  ).toContain("main.characterStage");
  const resultId = a.resultId;
  const rows = await call("get_timeline", {
    resultId,
    fromSeconds: 0,
    toSeconds: 1,
  });
  const actionId = rows.timeline.find(
    (row: { damage: number }) => row.damage > 0,
  ).id;
  const detail = await call("get_timeline", {
    resultId,
    actionId,
    details: true,
  });
  expect(detail.decisions[0].timelineIndices).toContain(actionId);
  const damage = await call("get_damage_details", { resultId, actionId });
  expect(damage.hits[0].id).toBe(detail.timeline[0].damageEventIds[0]);
  expect(damage.hits[0].factors.length).toBeGreaterThan(0);
});
