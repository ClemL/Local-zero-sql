import { expect, test, type Page } from "@playwright/test";
import { installMockHost } from "../../docs/capture/mockHost";

async function openApp(page: Page) {
  await installMockHost(page);
  await page.goto("/");
  await expect(page.getByLabel("Active SQL Connection")).toHaveValue("c-dev");
}

test("Keyboard shortcuts opens from Display settings with all four sections", async ({ page }) => {
  await openApp(page);
  await page.getByRole("button", { name: "Display settings" }).click();
  await page.getByRole("button", { name: /Keyboard shortcuts/ }).click();

  const dialog = page.getByRole("dialog", { name: "Keyboard shortcuts" });
  await expect(dialog).toBeVisible();

  const headings = await dialog.locator("section h3").allInnerTexts();
  expect(headings.map((h) => h.toLowerCase())).toEqual([
    "everywhere",
    "query",
    "files & tabs",
    "results & editor",
  ]);
  await expect(dialog).toContainText("? or F1");
  await expect(dialog).toContainText("F5 or Ctrl+Enter");
  await expect(dialog).toContainText("Ctrl+O");
  await expect(dialog).toContainText("Ctrl+R");

  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
});

test("? opens Keyboard shortcuts outside text inputs and types normally in Monaco", async ({ page }) => {
  await openApp(page);

  // Outside any input or Monaco: ? opens Keyboard shortcuts
  await page.locator("footer").click();
  await page.keyboard.press("?");
  const dialog = page.getByRole("dialog", { name: "Keyboard shortcuts" });
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);

  // Inside Monaco: ? types a question mark into the query instead of opening the dialog
  await page.locator(".monaco-editor .view-lines").first().click();
  await page.keyboard.press("Control+End");
  await page.keyboard.type("?");
  await expect(dialog).toHaveCount(0);
  await expect(page.locator(".monaco-editor .view-lines").first()).toContainText("?");
});

test("F1 opens Keyboard shortcuts both outside and inside Monaco Editor", async ({ page }) => {
  await openApp(page);
  const dialog = page.getByRole("dialog", { name: "Keyboard shortcuts" });

  // Outside Monaco
  await page.locator("footer").click();
  await page.keyboard.press("F1");
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);

  // Inside Monaco Editor: F1 must open Keyboard shortcuts, not Monaco's command palette
  await page.locator(".monaco-editor .view-lines").first().click();
  await page.keyboard.press("F1");
  await expect(dialog).toBeVisible();
  await expect(page.locator(".quick-input-widget")).toBeHidden();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
});
