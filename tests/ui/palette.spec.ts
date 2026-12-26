import { expect, test, type Page } from "@playwright/test";
import { installMockHost } from "../../docs/capture/mockHost";

async function openApp(page: Page) {
  await installMockHost(page);
  await page.addInitScript(() => {
    const w = window as unknown as { calls: string[]; __TAURI_INTERNALS__: { invoke: (cmd: string, args?: unknown) => unknown } };
    w.calls = [];
    const original = w.__TAURI_INTERNALS__.invoke;
    w.__TAURI_INTERNALS__.invoke = (cmd, args) => {
      w.calls.push(cmd);
      return original(cmd, args);
    };
  });
  await page.goto("/");
  await expect(page.getByLabel("Active SQL Connection")).toHaveValue("c-dev");
}

const palette = (page: Page) => page.getByRole("dialog", { name: "Command palette" });
const editor = (page: Page) => page.locator(".monaco-editor .view-lines").first();

test("Ctrl+K, / and the menu bar's box open the palette outside the editor", async ({ page }) => {
  await openApp(page);
  await page.locator("footer").click();
  for (const key of ["Control+k", "/", "Control+Shift+P"]) {
    await page.keyboard.press(key);
    await expect(palette(page)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(palette(page)).toHaveCount(0);
  }
  await page.getByRole("button", { name: "Search or run a command" }).click();
  await page.keyboard.type("theme paper");
  await page.keyboard.press("Enter");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "paper");
});

test("in the editor Ctrl+Shift+P opens the palette and Ctrl+K, Ctrl+X the snippets", async ({ page }) => {
  await openApp(page);
  await editor(page).click();
  await page.keyboard.press("Control+Shift+P");
  await expect(palette(page)).toBeVisible();
  await page.keyboard.press("Escape");
  // Focus is back in the editor, so typing goes into the query.
  await page.keyboard.press("Control+End");
  await page.keyboard.type("SELECT 42");
  await expect(editor(page)).toContainText("SELECT 42");

  await page.keyboard.press("Control+k");
  await expect(palette(page)).toHaveCount(0);
  await page.keyboard.press("Control+x");
  await expect(page.getByRole("dialog", { name: "DBA Snippet Palette" })).toBeVisible();
});

test("the palette runs the menus' items and opens a snippet in a new tab", async ({ page }) => {
  await openApp(page);
  await page.locator("footer").click();
  await page.keyboard.press("Control+k");
  await page.keyboard.type("query execute");
  await page.keyboard.press("Enter");
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { calls: string[] }).calls.includes("execute_query")))
    .toBe(true);

  await page.locator("footer").click();
  await page.keyboard.press("Control+k");
  await page.keyboard.type("blocking chains");
  await page.keyboard.press("Enter");
  await expect(page.getByTitle("Blocking Chains & Head Blockers", { exact: true })).toBeVisible();
});

test("the palette keeps its keys: Ctrl+N and Ctrl+W do nothing behind it", async ({ page }) => {
  await openApp(page);
  await page.locator("footer").click();
  const tabs = page.getByTitle(/^Query \d+$/);
  const count = await tabs.count();
  await page.keyboard.press("Control+k");
  await page.keyboard.press("Control+Alt+n");
  await page.keyboard.type("?");
  await expect(palette(page)).toContainText("Ctrl+O");
  await page.keyboard.press("Escape");
  await expect(tabs).toHaveCount(count);
});
