import { expect, test, type Page } from "@playwright/test";
import { installMockHost } from "../../docs/capture/mockHost";

/** Opens the app, records host calls, and answers the file dialogs with made-up paths. */
async function openApp(page: Page) {
  await installMockHost(page);
  await page.addInitScript(() => {
    type Invoke = (cmd: string, args?: unknown, options?: unknown) => Promise<unknown>;
    const w = window as unknown as {
      calls: string[];
      __TAURI_INTERNALS__: { invoke: Invoke };
    };
    w.calls = [];
    const original = w.__TAURI_INTERNALS__.invoke;
    w.__TAURI_INTERNALS__.invoke = async (cmd, args, options) => {
      w.calls.push(cmd);
      if (cmd === "plugin:dialog|open") return "C:\\sql\\opened.sql";
      if (cmd === "plugin:dialog|save") return "C:\\sql\\copy.sql";
      if (cmd.startsWith("plugin:fs|read")) return Array.from(new TextEncoder().encode("SELECT 42;"));
      return original(cmd, args as never);
    };
  });
  await page.goto("/");
  await expect(page.getByLabel("Active SQL Connection")).toHaveValue("c-dev");
  await page.locator(".monaco-editor .view-lines").first().click();
}

const calls = (page: Page, cmd: string) =>
  page.evaluate((c) => (window as unknown as { calls: string[] }).calls.filter((x) => x === c).length, cmd);
const items = (page: Page, menu: string) =>
  page.getByRole("menu", { name: menu }).getByRole("menuitem").locator("> span:first-child").allInnerTexts();
const sql = (page: Page) => page.locator(".monaco-editor .view-lines").first().innerText();

test("Alt+F, Alt+Q and Alt+T open their menus with the items in order", async ({ page }) => {
  await openApp(page);
  await page.keyboard.press("Alt+f");
  expect(await items(page, "File")).toEqual(["Open...", "Save", "Save As..."]);
  await page.keyboard.press("Alt+q");
  expect((await items(page, "Query")).slice(0, 2)).toEqual(["Disconnect All Queries", "Change Connection..."]);
  await page.keyboard.press("Alt+t");
  expect(await items(page, "Tools")).toEqual(["Clear Entra Token Cache", "Options..."]);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu")).toHaveCount(0);
});

test("A in the File menu saves under a new name, and types nothing in the editor", async ({ page }) => {
  await openApp(page);
  const before = await sql(page);
  await page.keyboard.press("Alt+f");
  await page.keyboard.press("z");
  await page.keyboard.press("a");
  await expect(page.getByText("copy.sql").first()).toBeVisible();
  expect(await sql(page)).toBe(before);

  // Save goes to the file it already has; Save As asks again
  await page.keyboard.press("Alt+f");
  await page.keyboard.press("s");
  await expect.poll(() => calls(page, "plugin:fs|write_text_file")).toBe(2);
  expect(await calls(page, "plugin:dialog|save")).toBe(1);
  await page.keyboard.press("Alt+f");
  await page.keyboard.press("a");
  await expect.poll(() => calls(page, "plugin:dialog|save")).toBe(2);

  // With the menu closed, letters go to the editor again
  await page.keyboard.press("Control+End");
  await page.keyboard.type("zq");
  expect(await sql(page)).toContain("zq");
});

test("O in the File menu opens a file", async ({ page }) => {
  await openApp(page);
  await page.keyboard.press("Alt+f");
  await page.keyboard.press("o");
  await expect.poll(() => calls(page, "plugin:dialog|open")).toBe(1);
});

test("Disconnect All leaves every tab without a connection, and F5 asks for one", async ({ page }) => {
  await openApp(page);
  await page.keyboard.press("Control+n");
  await page.keyboard.press("Alt+q");
  await page.keyboard.press("Enter");
  await expect.poll(() => calls(page, "disconnect_all")).toBe(1);
  const connection = page.getByLabel("Active SQL Connection");
  await expect(connection).toHaveValue("");
  await page.getByText("Query 1", { exact: true }).first().click();
  await expect(connection).toHaveValue("");

  await page.locator(".monaco-editor .view-lines").first().click();
  await page.keyboard.press("F5");
  await expect(page.getByRole("dialog", { name: "Change Connection" })).toBeVisible();
  expect(await calls(page, "execute_query")).toBe(0);
});

test("Disconnect All asks first while a query runs", async ({ page }) => {
  await openApp(page);
  await page.keyboard.press("F5");
  const asked = page.waitForEvent("dialog");
  await page.keyboard.press("Alt+q");
  const press = page.keyboard.press("d");
  const dialog = await asked;
  expect(dialog.message()).toContain("cancels 1 running query");
  await dialog.dismiss();
  await press;
  expect(await calls(page, "disconnect_all")).toBe(0);
  await expect(page.getByLabel("Active SQL Connection")).toHaveValue("c-dev");
});

test("Change Connection switches the tab with the keyboard alone", async ({ page }) => {
  await openApp(page);
  await page.keyboard.press("Alt+q");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog", { name: "Change Connection" })).toBeVisible();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(page.getByLabel("Active SQL Connection")).toHaveValue("c-stg");
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("Tools clears the token cache and opens Options", async ({ page }) => {
  await openApp(page);
  await page.keyboard.press("Alt+t");
  await page.keyboard.press("c");
  await expect.poll(() => calls(page, "clear_token_cache")).toBe(1);
  await page.keyboard.press("Alt+t");
  await page.keyboard.press("o");
  const options = page.getByRole("dialog", { name: "Options" });
  await options.getByLabel("Theme").selectOption("light");
  await expect(page.locator("html")).toHaveClass(/light/);
  await options.getByLabel("Stack result sets in one view").check();
  await expect(page.getByRole("button", { name: "Stack results" })).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Escape");
  await expect(options).toHaveCount(0);
});

test("menus open with the mouse, and Execute runs only the selected text", async ({ page }) => {
  await openApp(page);
  await page.keyboard.press("Control+a");
  await page.keyboard.insertText("SELECT 1 GROUP BY x");
  await page.keyboard.press("Control+Shift+ArrowLeft");
  await page.getByRole("menuitem", { name: "Query" }).click();
  await page.getByRole("menu").getByRole("menuitem", { name: /^Execute/ }).click();
  await expect.poll(() => calls(page, "execute_query")).toBe(1);
  // The selection is still there, so typing replaces only it
  await page.keyboard.type("y");
  expect((await sql(page)).replace(/\u00a0/g, " ")).toBe("SELECT 1 GROUP BY y");
});
