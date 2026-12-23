import { expect, test, type Locator, type Page } from "@playwright/test";
import { installMockHost } from "../../docs/capture/mockHost";

const GROUPED = "SELECT PharmacyId FROM dbo.Claims GROUP BY PharmacyId";

/** Opens the app and records host calls. With holdQueries, a query runs until it is cancelled. */
async function openApp(page: Page, options: { holdQueries?: boolean } = {}) {
  await installMockHost(page);
  await page.addInitScript((hold) => {
    const w = window as unknown as {
      calls: string[];
      __TAURI_INTERNALS__: { invoke: (cmd: string, args?: unknown) => Promise<unknown> };
    };
    w.calls = [];
    const original = w.__TAURI_INTERNALS__.invoke;
    let release = () => {};
    w.__TAURI_INTERNALS__.invoke = async (cmd, args) => {
      w.calls.push(cmd);
      if (cmd === "cancel_query") release();
      if (cmd === "execute_query" && hold) await new Promise<void>((r) => (release = r));
      return original(cmd, args);
    };
  }, options.holdQueries ?? false);
  await page.goto("/");
  await expect(page.getByLabel("Active SQL Connection")).toHaveValue("c-dev");
}

async function typeSql(page: Page, sql: string) {
  await page.locator(".monaco-editor .view-lines").first().click();
  await page.keyboard.press("Control+a");
  await page.keyboard.insertText(sql);
}

const calls = (page: Page, cmd: string) =>
  page.evaluate((c) => (window as unknown as { calls: string[] }).calls.filter((x) => x === c).length, cmd);
const clipboard = (page: Page) => page.evaluate(() => navigator.clipboard.readText());
const cell = (page: Page, text: string) => page.getByText(text, { exact: true }).first();

async function runGrouped(page: Page) {
  await openApp(page);
  await typeSql(page, GROUPED);
  await page.keyboard.press("F5");
  await expect(cell(page, "Harbor Pharmacy")).toBeVisible();
}

async function drag(page: Page, from: Locator, to: Locator) {
  await from.hover();
  await page.mouse.down();
  await to.hover();
  await page.mouse.up();
}

test("copies a dragged block of cells, with and without headers", async ({ page }) => {
  await runGrouped(page);
  await drag(page, cell(page, "Riverside Pharmacy"), cell(page, "Riverside Pharmacy").locator("xpath=../following-sibling::div[1]"));
  await page.keyboard.press("Control+c");
  await expect.poll(() => clipboard(page)).toBe("Riverside Pharmacy,CT");
  await page.keyboard.press("Control+Shift+c");
  await expect.poll(() => clipboard(page)).toBe("PharmacyName,State\r\nRiverside Pharmacy,CT");
});

test("Shift+click extends the block over rows, and one cell copies as is", async ({ page }) => {
  await runGrouped(page);
  const names = page.locator("div[style*='translateY'] > div:nth-of-type(2)");
  const states = page.locator("div[style*='translateY'] > div:nth-of-type(3)");
  const first = [await names.nth(0).innerText(), await states.nth(0).innerText()];
  const second = [await names.nth(1).innerText(), await states.nth(1).innerText()];
  await names.nth(0).click();
  await states.nth(1).click({ modifiers: ["Shift"] });
  await page.keyboard.press("Control+Shift+c");
  await expect
    .poll(() => clipboard(page))
    .toBe(["PharmacyName,State", first.join(","), second.join(",")].join("\r\n"));

  await names.nth(1).click();
  await page.keyboard.press("Control+c");
  await expect.poll(() => clipboard(page)).toBe(second[0]);
});

test("selected rows copy every column", async ({ page }) => {
  await runGrouped(page);
  await page.getByTitle(/Click to select row/).first().click();
  await page.keyboard.press("Control+Shift+c");
  await expect
    .poll(() => clipboard(page))
    .toMatch(/^PharmacyId,PharmacyName,State,Claims,Paid,LastFill\r\n\d+,[^,]+,\w\w,\d+,[\d.]+,2026-11-\d\d [\d:.]+$/);
});

test("date/time options appear on hover, start on, and change only the display", async ({ page }) => {
  await runGrouped(page);
  await page.getByRole("button", { name: /LastFill/ }).hover();
  const menu = page.getByRole("dialog", { name: "Display options for LastFill" });
  for (const label of ["Show date", "Show time", "Show seconds", "Show ms"]) {
    await expect(menu.getByLabel(label)).toBeChecked();
  }
  const fill = page.locator("div[style*='translateY'] > div:nth-of-type(6)").first();
  const full = await fill.innerText();
  await menu.getByLabel("Show ms").click();
  await expect(fill).toHaveText(full.slice(0, 19));
  await menu.getByLabel("Show time").click();
  await expect(fill).toHaveText(full.slice(0, 10));
  await expect(menu.getByLabel("Show date")).toBeDisabled();

  // The options cover the cells below the header until the pointer leaves
  await page.mouse.move(400, 200);
  await expect(menu).toBeHidden();
  await fill.click();
  await page.keyboard.press("Control+c");
  await expect.poll(() => clipboard(page)).toBe(full);
});

test("number options appear on hover and survive running the query again", async ({ page }) => {
  await runGrouped(page);
  await page.getByRole("button", { name: /^Paid/ }).hover();
  const menu = page.getByRole("dialog", { name: "Display options for Paid" });
  await menu.getByLabel(/US currency/).click();
  const paid = page.locator("div[style*='translateY'] > div:nth-of-type(5)").first();
  await expect(paid).toHaveText(/^\$\d{1,3}(,\d{3})*\.\d\d$/);
  await menu.getByLabel("Thousands commas").click();
  await expect(paid).toHaveText(/^\$\d+\.\d\d$/);
  await menu.getByLabel(/Scientific/).click();
  await expect(paid).toHaveText(/^\d\.\d\dE\+04$/);

  await page.locator(".monaco-editor .view-lines").first().click();
  await page.keyboard.press("F5");
  await expect(paid).toHaveText(/^\d\.\d\dE\+04$/);
});

test("text columns have no options", async ({ page }) => {
  await runGrouped(page);
  await page.getByRole("button", { name: /PharmacyName/ }).hover();
  await page.waitForTimeout(500);
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("Ctrl+C cancels the running query", async ({ page }) => {
  await openApp(page, { holdQueries: true });
  await typeSql(page, GROUPED);
  await page.keyboard.press("F5");
  await expect(page.getByText("Executing query")).toBeVisible();
  await page.keyboard.press("Control+c");
  await expect.poll(() => calls(page, "cancel_query")).toBe(1);
});

test("Ctrl+C cancels when the running statement is still selected", async ({ page }) => {
  await openApp(page, { holdQueries: true });
  await typeSql(page, GROUPED);
  await page.keyboard.press("Control+a");
  await page.keyboard.press("F5");
  await expect(page.getByText("Executing query")).toBeVisible();
  await page.keyboard.press("Control+c");
  await expect.poll(() => calls(page, "cancel_query")).toBe(1);
});

test("Ctrl+C copies other selected text and leaves the query running", async ({ page }) => {
  await openApp(page, { holdQueries: true });
  await typeSql(page, GROUPED);
  await page.keyboard.press("F5");
  await expect(page.getByText("Executing query")).toBeVisible();
  await page.keyboard.press("Control+Shift+ArrowLeft");
  await page.keyboard.press("Control+c");
  await expect.poll(() => clipboard(page)).toBe("PharmacyId");
  expect(await calls(page, "cancel_query")).toBe(0);
});

test("Ctrl+K, Ctrl+C comments a line without cancelling", async ({ page }) => {
  await openApp(page, { holdQueries: true });
  await typeSql(page, GROUPED);
  await page.keyboard.press("F5");
  await expect(page.getByText("Executing query")).toBeVisible();
  await page.keyboard.press("Control+k");
  await page.keyboard.press("Control+c");
  await expect(page.locator(".view-lines").first()).toContainText("--");
  expect(await calls(page, "cancel_query")).toBe(0);
});

test("the key button clears the token cache and reloads the databases", async ({ page }) => {
  await openApp(page);
  await expect.poll(() => calls(page, "schema_databases")).toBe(1);
  await page.getByRole("button", { name: "Clear Entra token cache" }).click();
  await expect(page.getByText(/Entra token cache cleared/)).toBeVisible();
  expect(await calls(page, "clear_token_cache")).toBe(1);
  await expect.poll(() => calls(page, "schema_databases")).toBe(2);
});

test("a cell copies even while the statement that was run is still selected", async ({ page }) => {
  await openApp(page);
  await typeSql(page, GROUPED);
  await page.keyboard.press("Control+a");
  await page.keyboard.press("F5");
  await cell(page, "Harbor Pharmacy").click();
  await page.keyboard.press("Control+c");
  await expect.poll(() => clipboard(page)).toBe("Harbor Pharmacy");
});

test("Ctrl+C cancels after focus moves from the selected statement to the results", async ({ page }) => {
  await openApp(page, { holdQueries: true });
  await typeSql(page, GROUPED);
  await page.keyboard.press("Control+a");
  await page.keyboard.press("F5");
  await page.getByText("Executing query").click();
  await page.keyboard.press("Control+c");
  await expect.poll(() => calls(page, "cancel_query")).toBe(1);
});

const TWO_QUERIES = "SELECT TOP 3 * FROM dbo.Pharmacies\nSELECT * FROM dbo.Claims";

async function runTwoQueries(page: Page, ...settings: string[]) {
  await openApp(page);
  for (const name of settings) await page.getByRole("button", { name, exact: true }).click();
  await typeSql(page, TWO_QUERIES);
  await page.keyboard.press("F5");
  await expect(page.getByRole("region", { name: "Result set 1" })).toBeVisible();
}

test("result sets open in a tab each until stacking is turned on, and the setting is kept", async ({ page }) => {
  await runTwoQueries(page);
  const second = page.getByRole("region", { name: "Result set 2" });
  await expect(second).toHaveCount(0);
  await expect(page.getByRole("log")).toHaveCount(0);

  await page.getByRole("button", { name: "Stack results" }).click();
  const first = page.getByRole("region", { name: "Result set 1" });
  const [a, b] = [(await first.boundingBox())!, (await second.boundingBox())!];
  expect(b.y).toBeGreaterThanOrEqual(a.y + a.height);
  // Three rows leave the rest of the pane to the longer result
  expect(b.height).toBeGreaterThan(a.height);

  await page.reload();
  await expect(page.getByRole("button", { name: "Stack results" })).toHaveAttribute("aria-pressed", "true");
});

test("copying a stacked grid uses the one last clicked", async ({ page }) => {
  await runTwoQueries(page, "Stack results");
  const first = page.getByRole("region", { name: "Result set 1" });
  const second = page.getByRole("region", { name: "Result set 2" });
  const firstName = await first.locator("div[style*='translateY'] > div:nth-of-type(2)").first().innerText();

  await second.getByText("5001200", { exact: true }).click();
  await page.keyboard.press("Control+Shift+c");
  await expect.poll(() => clipboard(page)).toBe("ClaimId\r\n5001200");

  await first.getByText(firstName, { exact: true }).click();
  await page.keyboard.press("Control+Shift+c");
  await expect.poll(() => clipboard(page)).toBe(`PharmacyName\r\n${firstName}`);

  await second.getByTitle(/Click to select row/).first().click();
  await page.keyboard.press("Control+c");
  await expect.poll(() => clipboard(page)).toMatch(/^5001200,/);
  await expect(first.locator(".bg-sky-500\\/15")).toHaveCount(0);
});

test("a column format applies to its own grid only", async ({ page }) => {
  await runTwoQueries(page, "Stack results");
  const second = page.getByRole("region", { name: "Result set 2" });
  await second.getByRole("button", { name: /^Paid/ }).hover();
  await page.getByRole("dialog").getByLabel(/US currency/).click();
  await expect(second.getByText(/^\$/).first()).toBeVisible();
  await expect(page.getByRole("region", { name: "Result set 1" }).getByText(/^\$/)).toHaveCount(0);
});

test("inline messages sit between the stacked results in server order", async ({ page }) => {
  await runTwoQueries(page, "Stack results", "Inline messages");
  const pieces = await Promise.all(
    [
      page.getByRole("log", { name: "Messages before the results" }),
      page.getByRole("region", { name: "Result set 1" }),
      page.getByRole("log", { name: "Messages after result set 1" }),
      page.getByRole("region", { name: "Result set 2" }),
      page.getByRole("log", { name: "Messages after result set 2" }),
    ].map(async (piece) => (await piece.boundingBox())!.y)
  );
  expect(pieces).toEqual([...pieces].sort((a, b) => a - b));
  await expect(page.getByRole("log", { name: "Messages after result set 1" })).toContainText("Between the queries");
});

test("inline messages without stacking show with the open tab", async ({ page }) => {
  await runTwoQueries(page, "Inline messages");
  await expect(page.getByRole("log", { name: "Messages after result set 1" })).toContainText("Between the queries");
  await expect(page.getByRole("log", { name: "Messages after result set 2" })).toHaveCount(0);
  await page.getByRole("button", { name: /Results 2/ }).click();
  await expect(page.getByRole("log", { name: "Messages after result set 2" })).toContainText("400 row(s)");
});

/** Marks the dev connection distant, records each query's row limit, and can stop Object Explorer answering. */
async function openDistant(page: Page) {
  await installMockHost(page);
  await page.addInitScript(() => {
    const w = window as unknown as {
      maxRows: number[];
      schemaHangs: boolean;
      __TAURI_INTERNALS__: { invoke: (cmd: string, args?: { input?: { maxRowsPerResultSet: number } }) => Promise<unknown> };
    };
    w.maxRows = [];
    w.schemaHangs = sessionStorage.getItem("schemaHangs") === "true";
    const original = w.__TAURI_INTERNALS__.invoke;
    w.__TAURI_INTERNALS__.invoke = async (cmd, args) => {
      if (cmd === "execute_query") w.maxRows.push(args!.input!.maxRowsPerResultSet);
      if (cmd.startsWith("schema_") && w.schemaHangs) return new Promise(() => {});
      const result = await original(cmd, args);
      if (cmd !== "list_connections") return result;
      return (result as { id: string }[]).map((c) => ({ ...c, distant: c.id === "c-dev" }));
    };
  });
  await page.goto("/");
  await expect(page.getByLabel("Active SQL Connection")).toHaveValue("c-dev");
}

const maxRows = (page: Page) => page.evaluate(() => (window as unknown as { maxRows: number[] }).maxRows);

test("a distant connection shows Object Explorer from memory before the server answers", async ({ page }) => {
  await openDistant(page);
  const tree = page.locator("aside");
  await expect(tree.getByText("Pharmacies", { exact: true })).toBeVisible();
  await page.evaluate(() => sessionStorage.setItem("schemaHangs", "true"));
  await page.reload();
  await expect(tree.getByText("Pharmacies", { exact: true })).toBeVisible();
});

test("other connections leave no object names on this PC", async ({ page }) => {
  await openApp(page);
  await expect(page.locator("aside").getByText("Pharmacies", { exact: true })).toBeVisible();
  const keys = await page.evaluate(() => Object.keys(localStorage));
  expect(keys.filter((k) => k.startsWith("localzerosql.schema."))).toEqual([]);
});

test("a distant connection loads 1,000 rows unless the tab says otherwise", async ({ page }) => {
  await openDistant(page);
  const limit = page.getByLabel("Max Rows Per Result Set");
  await expect(limit).toHaveValue("1000");
  await typeSql(page, GROUPED);
  await page.keyboard.press("F5");
  await expect.poll(() => maxRows(page)).toEqual([1000]);
  await expect(cell(page, "Harbor Pharmacy")).toBeVisible();
  await limit.selectOption("50000");
  await page.locator(".monaco-editor .view-lines").first().click();
  await page.keyboard.press("F5");
  await expect.poll(() => maxRows(page)).toEqual([1000, 50000]);

  await page.locator("aside").getByText("Claims DW (Staging)").click();
  await expect(limit).toHaveValue("50000");
});
