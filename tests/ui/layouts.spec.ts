import { expect, test, type Page } from "@playwright/test";
import { installMockHost } from "../../docs/capture/mockHost";

const GROUPED = "SELECT PharmacyId FROM dbo.Claims GROUP BY PharmacyId";

type Input = { connectionId: string; sql: string; readOnly: boolean };
const executed = (page: Page) => page.evaluate(() => (window as unknown as { executed: Input[] }).executed);

/** Opens the app in a layout. Production has one claim more for one pharmacy, and lacks another. */
async function openApp(page: Page, layout?: string, size?: { width: number; height: number }) {
  if (size) await page.setViewportSize(size);
  await installMockHost(page);
  await page.addInitScript((saved) => {
    if (saved && !sessionStorage.getItem("opened")) localStorage.setItem("localzerosql.layout", saved);
    sessionStorage.setItem("opened", "1");
    type Result = { resultSets: { rows: unknown[][] }[] };
    const w = window as unknown as {
      executed: Input[];
      __TAURI_INTERNALS__: { invoke: (cmd: string, args: { input: Input }) => Promise<unknown> };
    };
    w.executed = [];
    const original = w.__TAURI_INTERNALS__.invoke;
    w.__TAURI_INTERNALS__.invoke = async (cmd, args) => {
      const result = await original(cmd, args);
      if (cmd !== "execute_query") return result;
      w.executed.push(args.input);
      const set = (result as Result).resultSets[0];
      if (args.input.connectionId === "c-prod" && set) {
        set.rows = set.rows.filter((r) => r[1] !== "Elm Street Apothecary").map((r) => (r[1] === "Bayview Drug" ? r.with(3, Number(r[3]) + 9) : r));
      }
      return result;
    };
  }, layout);
  await page.goto("/");
  await expect(page.getByLabel("Active SQL Connection")).toHaveValue("c-dev");
}

const editor = (page: Page) => page.locator(".monaco-editor .view-lines").first();
const cell = (page: Page, text: string) => page.getByText(text, { exact: true }).first();

async function typeSql(page: Page, sql: string) {
  await editor(page).click();
  await page.keyboard.press("Control+a");
  await page.keyboard.insertText(sql);
}

async function choose(page: Page, layout: string) {
  await page.keyboard.press("Alt+t");
  await page.keyboard.press("o");
  const dialog = page.getByRole("dialog", { name: "Options" });
  await dialog.getByLabel("Layout").selectOption({ label: layout });
  await dialog.getByRole("button", { name: "Close", exact: true }).last().click();
}

test("Options switches between all eight layouts, keeps the query, and stores the default as no key", async ({ page }) => {
  await openApp(page);
  await typeSql(page, "SELECT 4242");
  const saved = () => page.evaluate(() => localStorage.getItem("localzerosql.layout"));
  const names = { results: "Results first", notebook: "Notebook", side: "Side by side", compare: "Compare servers", onebar: "One bar", command: "Command line", docked: "Docked" };
  for (const [id, name] of Object.entries(names)) {
    await choose(page, name);
    expect(await saved()).toBe(id);
    await expect(page.locator(".monaco-editor .view-lines:visible").first()).toContainText("4242");
  }
  await page.reload();
  await expect(page.getByRole("menuitem", { name: "Menu" })).toBeVisible();
  await choose(page, "Classic");
  expect(await saved()).toBeNull();
  await expect(page.getByText("Object Explorer • ")).toHaveCount(0);
  await expect(page.getByText("Object Explorer").first()).toBeVisible();
});

test("the palette switches the layout too", async ({ page }) => {
  await openApp(page);
  await page.locator("footer").click();
  await page.keyboard.press("Control+k");
  await page.keyboard.type("layout side");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("navigation", { name: "Panels and files" })).toBeVisible();
});

test("Results first folds the query after a run and describes the selected column", async ({ page }) => {
  await openApp(page, "results");
  await typeSql(page, `-- Paid by pharmacy\n${GROUPED}`);
  await page.keyboard.press("F5");
  await expect(cell(page, "Harbor Pharmacy")).toBeVisible();
  await expect(editor(page)).toBeHidden();
  await expect(page.getByText(GROUPED)).toBeVisible();

  const column = page.getByRole("complementary", { name: "Selected column" });
  const claims = page.locator("div[style*='translateY'] > div:nth-of-type(4)");
  await claims.first().click();
  await expect(column.getByRole("heading")).toHaveText("Claims");
  const values = (await claims.allInnerTexts()).map(Number);
  await expect(column).toContainText(`Sum${values.reduce((a, b) => a + b, 0).toLocaleString("en-US")}`);
  await column.getByLabel("Thousands commas").check();
  await column.getByLabel(/US currency/).check();
  await expect(claims.first()).toContainText("$");

  // F5 works with the editor folded, and an error brings the query back
  await page.getByRole("button", { name: "Edit query" }).click();
  await expect(editor(page)).toBeVisible();
  await typeSql(page, "SELECT 1\nFROM dbo.Clams");
  await page.keyboard.press("F5");
  await expect(page.getByText("Invalid object name 'dbo.Clams'.").first()).toBeVisible();
  await expect(editor(page)).toBeVisible();
});

test("Notebook runs named queries in one file, keeps their results and stops at an error", async ({ page }) => {
  await openApp(page);
  await typeSql(page, `-- %% By pharmacy\n${GROUPED}\n-- %% Broken\nSELECT 1\nFROM dbo.Clams\n-- %% After\nSELECT 3`);
  await choose(page, "Notebook");
  const by = page.getByRole("region", { name: "By pharmacy" }).first();
  await by.getByRole("button", { name: "Run By pharmacy" }).click();
  await expect(by.getByText("Harbor Pharmacy", { exact: true })).toBeVisible();
  expect((await executed(page)).map((e) => e.sql)).toEqual([GROUPED]);

  await page.getByRole("button", { name: "Run all" }).click();
  await expect(page.getByRole("region", { name: "Broken" }).getByText("Invalid object name 'dbo.Clams'.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Run all" })).toBeEnabled();
  expect(await executed(page)).toHaveLength(3);

  // F5 in a cell runs that cell, not the whole file
  await by.locator(".view-lines").click();
  await page.keyboard.press("Control+End");
  await page.keyboard.type(" -- more");
  await expect(by.getByText("Edited since it ran")).toHaveCount(0);
  await page.keyboard.press("F5");
  await expect.poll(async () => (await executed(page)).at(-1)?.sql).toBe(`${GROUPED} -- more`);

  await by.getByLabel("Query name").fill("Totals");
  await page.keyboard.press("Enter");
  await page.getByRole("region", { name: "Totals" }).getByRole("button", { name: "Add below" }).click();
  await expect(page.getByRole("region", { name: "Query 4" })).toBeVisible();
  await page.keyboard.type("SELECT 9");
  await expect(page.getByRole("region", { name: "Totals" }).getByText("Harbor Pharmacy", { exact: true })).toBeVisible();

  // Back in Classic the file is one text, and Undo still works there
  await choose(page, "Classic");
  await page.locator(".monaco-editor").first().click();
  await page.keyboard.press("Control+Home");
  await expect(editor(page)).toContainText("Totals");
  await expect(editor(page)).toContainText("SELECT 9");
  await page.keyboard.press("Control+z");
  await expect(editor(page)).toContainText("By pharmacy");
});

test("a notebook cell asks before a write without a WHERE clause", async ({ page }) => {
  await openApp(page, "notebook");
  await page.locator(".view-lines:visible").first().click();
  await page.keyboard.press("Control+a");
  await page.keyboard.insertText("DELETE FROM dbo.ClaimsStaging");
  await page.keyboard.press("F5");
  await page.getByRole("alertdialog").getByRole("button", { name: "Execute Anyway" }).click();
  await expect.poll(async () => (await executed(page)).length).toBe(2);
  await expect(page.getByRole("region", { name: /^DELETE/ }).getByText("(400)")).toBeVisible();
});

test("Side by side puts the results to the right, with a rail for the panels", async ({ page }) => {
  await openApp(page, "side");
  const left = (await page.locator(".monaco-editor").first().boundingBox())!;
  const right = (await page.getByRole("button", { name: "Messages", exact: true }).boundingBox())!;
  expect(right.x).toBeGreaterThan(left.x + left.width - 1);
  const rail = page.getByRole("navigation", { name: "Panels and files" });
  await expect(page.getByPlaceholder("Filter tables, views, procs...")).toBeHidden();
  await rail.getByRole("button", { name: "Objects" }).click();
  await expect(page.getByPlaceholder("Filter tables, views, procs...")).toBeVisible();
  await rail.getByRole("button", { name: "History" }).click();
  await expect(page.getByText(/History/).first()).toBeVisible();
});

test("Compare runs Read-Only on the ticked servers and marks what differs", async ({ page }) => {
  await openApp(page, "compare");
  await typeSql(page, GROUPED);
  const view = page.getByRole("region", { name: "Compare servers" });
  await page.keyboard.press("F5");
  await expect(view.getByText("Tick at least two connections")).toBeVisible();
  expect(await executed(page)).toHaveLength(0);

  await view.getByLabel("Include Claims DW (Staging)").check();
  await view.getByLabel("Include Claims DW (Prod)").check();
  await page.keyboard.press("F5");
  await expect(view.getByTestId("compare-summary")).toHaveText("2 differences in 2 of 8 rows");
  const runs = await executed(page);
  expect(runs.map((r) => r.connectionId).sort()).toEqual(["c-dev", "c-prod", "c-stg"]);
  expect(runs.every((r) => r.readOnly)).toBe(true);
  await expect(view.locator("[data-row]")).toHaveCount(2);
  await expect(view.getByText("No row").first()).toBeVisible();
  await expect(view.getByText("+9", { exact: true })).toBeVisible();
  await view.getByRole("button", { name: "All rows" }).click();
  await expect(view.locator("[data-row]")).toHaveCount(8);

  await view.getByLabel("PharmacyName", { exact: true }).check();
  await expect(view.getByTestId("compare-summary")).toHaveText("2 differences in 2 of 8 rows");

  // A write never leaves the app's guard, though the first two connections allow it
  await typeSql(page, "UPDATE dbo.Claims SET Qty = 1");
  await page.keyboard.press("F5");
  await expect(view.getByText(/not allowed while Read-Only/)).toHaveCount(3);
  await expect(page.getByRole("alertdialog")).toHaveCount(0);

  await view.getByRole("button", { name: "Exit compare" }).click();
  await expect(view).toHaveCount(0);
});

test("One bar shows the query or its results, and Ctrl+R switches", async ({ page }) => {
  await openApp(page, "onebar", { width: 960, height: 620 });
  await expect(page.getByRole("button", { name: "Messages", exact: true })).toHaveCount(0);
  await typeSql(page, GROUPED);
  await page.keyboard.press("F5");
  await expect(cell(page, "Harbor Pharmacy")).toBeVisible();
  await expect(editor(page)).toBeHidden();
  await page.keyboard.press("Control+r");
  await expect(editor(page)).toBeVisible();
  await page.keyboard.type(" ");
  await page.getByRole("button", { name: "Results", exact: true }).click();
  await expect(editor(page)).toBeHidden();

  // The menus live in one button, and their Alt keys still work
  await page.getByRole("menuitem", { name: "Menu" }).click();
  await page.getByRole("menuitem", { name: "Tools" }).click();
  await page.getByRole("menuitem", { name: "Options..." }).click();
  await expect(page.getByRole("dialog", { name: "Options" })).toBeVisible();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Alt+q");
  await expect(page.getByRole("menuitem", { name: /Execute/ }).first()).toBeVisible();
});

test("Command line reports the outcome and finds tables, columns and past queries", async ({ page }) => {
  await openApp(page, "command");
  await typeSql(page, GROUPED);
  await page.keyboard.press("F5");
  await expect(page.getByRole("status")).toHaveText("8 rows, 184 ms");
  await expect(page.getByRole("button", { name: "Messages", exact: true })).toHaveCount(0);
  await page.keyboard.press("Control+r");
  await expect(cell(page, "Harbor Pharmacy")).toBeVisible();
  await page.keyboard.press("Control+r");

  // stage was never expanded in Object Explorer
  await page.keyboard.press("Control+Shift+P");
  await page.keyboard.type("claimsstag");
  await expect(page.getByRole("option", { name: /stage\.ClaimsStaging/ })).toBeVisible();
  await page.keyboard.press("Escape");

  await page.keyboard.press("Control+Shift+P");
  await page.keyboard.type("dbo.pharmacies");
  await page.keyboard.press("Tab");
  await expect(editor(page)).toContainText("[PharmacyId], [Name], [State]");

  await page.keyboard.press("Control+Shift+P");
  await page.keyboard.type("table claims");
  await page.keyboard.press("Enter");
  await expect(editor(page)).toContainText("SELECT TOP (1000)");

  await editor(page).click();
  await page.keyboard.press("Control+Shift+P");
  await page.keyboard.type("history group by");
  await page.keyboard.press("Enter");
  await expect(editor(page)).toContainText(GROUPED);

  await page.keyboard.press("Control+Shift+P");
  await page.keyboard.type("@");
  await expect(page.getByRole("listbox", { name: "Results" }).getByRole("option")).toHaveCount(4);
  await page.keyboard.press("Escape");

  await typeSql(page, "SELECT 1\nFROM dbo.Clams");
  await page.keyboard.press("F5");
  await expect(page.getByRole("status")).toHaveText("Invalid object name 'dbo.Clams'.");
  await expect(page.getByRole("button", { name: /^Messages/ })).toBeVisible();
});

test("Docked fits 480 px and shows every column of the selected row", async ({ page }) => {
  await openApp(page, "docked", { width: 480, height: 900 });
  await typeSql(page, "SELECT ClaimId FROM dbo.Claims");
  await page.keyboard.press("F5");
  const row = page.getByRole("region", { name: "Selected row" });
  await expect(row).toContainText("Row 1 of 400");
  await expect(row.getByText("PharmacyName")).toBeVisible();
  await page.locator("div[style*='translateY'] > div:nth-of-type(1)").nth(2).click();
  await expect(row).toContainText("Row 3 of 400");
  await row.getByRole("button", { name: "Next row" }).click();
  await expect(row).toContainText("Row 4 of 400");
  await expect(row).toContainText("5001203");
  await row.getByRole("button", { name: "Copy ClaimId" }).click();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe("5001203");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(480);
  for (const name of ["Execute", "Display settings"]) {
    const box = (await page.getByRole("button", { name }).boundingBox())!;
    expect(box.x + box.width).toBeLessThanOrEqual(480);
  }
});

test("a wide layout shows as Docked while the window is narrow", async ({ page }) => {
  await openApp(page, "side");
  await page.setViewportSize({ width: 700, height: 800 });
  await expect(page.getByRole("menuitem", { name: "Menu" })).toBeVisible();
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(page.getByRole("navigation", { name: "Panels and files" })).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem("localzerosql.layout"))).toBe("side");
});

test("a folded query still leaves the tabs in reach", async ({ page }) => {
  await openApp(page, "results");
  await typeSql(page, GROUPED);
  await page.keyboard.press("F5");
  await expect(cell(page, "Harbor Pharmacy")).toBeVisible();
  await page.getByRole("button", { name: "New Query Tab (Ctrl+N)" }).click();
  await expect(editor(page)).toBeVisible();
  await page.getByText("Query 1").click();
  await expect(editor(page)).toBeHidden();
  await expect(cell(page, "Harbor Pharmacy")).toBeVisible();
});
