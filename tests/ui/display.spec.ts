import { expect, test, type Page } from "@playwright/test";
import { installMockHost } from "../../docs/capture/mockHost";

async function openApp(page: Page) {
  await installMockHost(page);
  await page.goto("/");
  await expect(page.getByLabel("Active SQL Connection")).toHaveValue("c-dev");
}

test("Display settings gear sits at the right end of the menu bar with standard sections in order", async ({ page }) => {
  await openApp(page);
  const gear = page.getByRole("button", { name: "Display settings" });
  await expect(gear).toBeVisible();
  await expect(gear).toHaveAttribute("aria-haspopup", "dialog");
  await expect(gear).toHaveAttribute(
    "title",
    "Theme, header, density, text size, button size, this screen and the keyboard shortcuts"
  );

  const navBox = (await page.getByRole("menubar", { name: "Main menu" }).boundingBox())!;
  const gearBox = (await gear.boundingBox())!;
  expect(gearBox.x + gearBox.width).toBeGreaterThan(navBox.x + navBox.width - 40);

  await gear.click();
  const dialog = page.getByRole("dialog", { name: "Display settings" });
  await expect(dialog).toBeVisible();

  const sections = await dialog
    .locator(".lzs-display-legend, .lzs-btn-row > span:first-child")
    .allInnerTexts();
  expect(sections).toEqual([
    "Theme",
    "Header",
    "Density",
    "Text size",
    "Button size",
    "This screen",
    "Keyboard shortcuts…",
    "Reset display settings",
  ]);

  await expect(dialog.getByTestId("screen-size")).toContainText("1440 × 900 CSS pixels");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
});

test("all five themes work, including System following color-scheme, OLED true black, and High contrast", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await openApp(page);
  const html = page.locator("html");
  await expect(html).toHaveAttribute("data-theme", "dark");

  // System follows OS prefers-color-scheme live
  await page.emulateMedia({ colorScheme: "light" });
  await expect(html).toHaveAttribute("data-theme", "light");
  await expect(html).toHaveClass(/light/);

  await page.getByRole("button", { name: "Display settings" }).click();
  const dialog = page.getByRole("dialog", { name: "Display settings" });
  const themeGroup = dialog.getByRole("group", { name: "Theme" });

  await themeGroup.getByRole("button", { name: "Dark", exact: true }).click();
  await expect(html).toHaveAttribute("data-theme", "dark");
  expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe("rgb(16, 18, 22)");

  await themeGroup.getByRole("button", { name: "Light", exact: true }).click();
  await expect(html).toHaveAttribute("data-theme", "light");
  expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe("rgb(255, 255, 255)");

  await themeGroup.getByRole("button", { name: "OLED", exact: true }).click();
  await expect(html).toHaveAttribute("data-theme", "oled");
  expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe("rgb(0, 0, 0)");
  await expect
    .poll(() =>
      page.evaluate(() => {
        const el = document.querySelector(".monaco-editor-background");
        return el ? getComputedStyle(el).backgroundColor : "";
      })
    )
    .toBe("rgb(0, 0, 0)");

  await themeGroup.getByRole("button", { name: "High contrast", exact: true }).click();
  await expect(html).toHaveAttribute("data-theme", "contrast");
  expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe("rgb(255, 255, 255)");
  expect(await page.evaluate(() => getComputedStyle(document.body).color)).toBe("rgb(0, 0, 0)");

  await themeGroup.getByRole("button", { name: "System", exact: true }).click();
  await expect(html).toHaveAttribute("data-theme", "light");
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(html).toHaveAttribute("data-theme", "dark");
});

test("Terminal, Paper and Fluent colour the app and the editor, before the app starts too", async ({ page }) => {
  await openApp(page);
  const html = page.locator("html");
  for (const [name, id, body, mode] of [
    ["Terminal", "terminal", "rgb(15, 17, 21)", /dark/],
    ["Paper", "paper", "rgb(255, 253, 248)", /light/],
    ["Fluent", "fluent", "rgb(31, 31, 31)", /dark/],
  ] as const) {
    await page.getByRole("button", { name: "Display settings" }).click();
    await page.getByRole("group", { name: "Theme" }).getByRole("button", { name }).click();
    await page.keyboard.press("Escape");
    await expect(html).toHaveAttribute("data-theme", id);
    await expect(html).toHaveClass(mode);
    await expect(page.locator("body")).toHaveCSS("background-color", body);
    await expect(page.locator(".monaco-editor-background").first()).toHaveCSS("background-color", body);
    // public/boot.js sets it before React does: with the app's script blocked, the theme still shows.
    await page.route("**/assets/*.js", (route) => route.abort());
    await page.reload();
    await expect(html).toHaveAttribute("data-theme", id);
    await page.unroute("**/assets/*.js");
    await page.reload();
  }
});

test("Header: Compact drops the app's name, slims the bar, and is kept", async ({ page }) => {
  await openApp(page);
  const bar = page.locator(".lzs-bar");
  const before = (await bar.boundingBox())!.height;
  await page.getByRole("button", { name: "Display settings" }).click();
  await page.getByRole("group", { name: "Header" }).getByRole("button", { name: "Compact" }).click();
  await page.keyboard.press("Escape");
  await expect(page.getByText("LocalZeroSQL", { exact: true })).toBeHidden();
  expect((await bar.boundingBox())!.height).toBeLessThan(before);
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-header", "compact");
});

test("Density, Text size, and Button size (Auto/Medium/Small) apply measurably", async ({ page }) => {
  await openApp(page);
  const html = page.locator("html");
  await page.getByRole("button", { name: "Display settings" }).click();
  const dialog = page.getByRole("dialog", { name: "Display settings" });
  const densityGroup = dialog.getByRole("group", { name: "Density" });
  const textGroup = dialog.getByRole("group", { name: "Text size" });
  const buttonGroup = dialog.getByRole("group", { name: "Button size" });

  // Text size scales body font size
  const baseFont = await page.evaluate(() => parseFloat(getComputedStyle(document.body).fontSize));
  await textGroup.getByRole("button", { name: "130%" }).click();
  await expect(html).toHaveAttribute("data-text", "130");
  const largeFont = await page.evaluate(() => parseFloat(getComputedStyle(document.body).fontSize));
  expect(largeFont).toBeGreaterThan(baseFont * 1.2);

  await textGroup.getByRole("button", { name: "75%" }).click();
  await expect(html).toHaveAttribute("data-text", "75");
  const smallFont = await page.evaluate(() => parseFloat(getComputedStyle(document.body).fontSize));
  expect(smallFont).toBeLessThan(baseFont * 0.85);

  await textGroup.getByRole("button", { name: "100%" }).click();
  await expect(html).not.toHaveAttribute("data-text", /.+/);

  // Density & Button size heights (Auto vs Medium cap 32px vs Small 24px)
  const sampleBtn = dialog.getByRole("button", { name: "Reset display settings" });
  await densityGroup.getByRole("button", { name: "Cozy" }).click();
  await expect(html).toHaveAttribute("data-density", "cozy");
  const cozyAutoHeight = (await sampleBtn.boundingBox())!.height;
  expect(cozyAutoHeight).toBeGreaterThanOrEqual(36);

  await buttonGroup.getByRole("button", { name: "Medium" }).click();
  await expect(html).toHaveAttribute("data-buttons", "medium");
  const cozyMediumHeight = (await sampleBtn.boundingBox())!.height;
  expect(cozyMediumHeight).toBeLessThanOrEqual(32.5);
  expect(cozyMediumHeight).toBeGreaterThanOrEqual(30);

  await buttonGroup.getByRole("button", { name: "Small" }).click();
  await expect(html).toHaveAttribute("data-buttons", "small");
  const smallBtnHeight = (await sampleBtn.boundingBox())!.height;
  expect(smallBtnHeight).toBeGreaterThanOrEqual(24);
  expect(smallBtnHeight).toBeLessThanOrEqual(26);

  await buttonGroup.getByRole("button", { name: "Auto" }).click();
  await expect(html).not.toHaveAttribute("data-buttons", /.+/);
  await densityGroup.getByRole("button", { name: "Compact" }).click();
  await expect(html).toHaveAttribute("data-density", "compact");
  const compactHeight = (await sampleBtn.boundingBox())!.height;
  expect(compactHeight).toBeLessThan(cozyAutoHeight);
});

test("pre-paint boot script persists settings across reload, migrates legacy theme, and Reset clears storage", async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await openApp(page);
  await page.getByRole("button", { name: "Display settings" }).click();
  const dialog = page.getByRole("dialog", { name: "Display settings" });

  await dialog.getByRole("group", { name: "Theme" }).getByRole("button", { name: "OLED" }).click();
  await dialog.getByRole("group", { name: "Density" }).getByRole("button", { name: "Cozy" }).click();
  await dialog.getByRole("group", { name: "Text size" }).getByRole("button", { name: "115%" }).click();
  await dialog.getByRole("group", { name: "Button size" }).getByRole("button", { name: "Small" }).click();

  // Capture attributes right after boot.js runs before React mounts on reload
  await page.addInitScript(() => {
    document.addEventListener("DOMContentLoaded", () => {
      const d = document.documentElement;
      (window as unknown as { bootSnapshot?: Record<string, string | null> }).bootSnapshot = {
        theme: d.getAttribute("data-theme"),
        density: d.getAttribute("data-density"),
        text: d.getAttribute("data-text"),
        buttons: d.getAttribute("data-buttons"),
      };
    });
  });

  await page.reload();
  await expect(page.getByLabel("Active SQL Connection")).toHaveValue("c-dev");

  const snap = await page.evaluate(
    () => (window as unknown as { bootSnapshot?: Record<string, string | null> }).bootSnapshot
  );
  expect(snap).toEqual({ theme: "oled", density: "cozy", text: "115", buttons: "small" });

  // Reset display settings restores defaults and cleans storage
  await page.getByRole("button", { name: "Display settings" }).click();
  await page.getByRole("button", { name: "Reset display settings" }).click();

  const html = page.locator("html");
  await expect(html).toHaveAttribute("data-theme", "dark");
  await expect(html).not.toHaveAttribute("data-density", /.+/);
  await expect(html).not.toHaveAttribute("data-text", /.+/);
  await expect(html).not.toHaveAttribute("data-buttons", /.+/);

  const lzsKeys = await page.evaluate(() =>
    Object.keys(localStorage).filter((k) => k.startsWith("lzs:") || k === "localzerosql.theme")
  );
  expect(lzsKeys).toEqual([]);

  // Legacy localzerosql.theme migrates cleanly on reload
  await page.evaluate(() => {
    localStorage.setItem("localzerosql.theme", "light");
  });
  await page.reload();
  await expect(html).toHaveAttribute("data-theme", "light");
  await expect(html).toHaveClass(/light/);
  expect(await page.evaluate(() => localStorage.getItem("lzs:theme"))).toBe("light");
  expect(await page.evaluate(() => localStorage.getItem("localzerosql.theme"))).toBeNull();
});

test("Options dialog Theme select stays synced with every theme", async ({ page }) => {
  await openApp(page);
  await page.keyboard.press("Alt+t");
  await page.keyboard.press("o");
  const options = page.getByRole("dialog", { name: "Options" });
  const select = options.getByLabel("Theme");
  const values = await select.locator("option").evaluateAll((els) => els.map((e) => (e as HTMLOptionElement).value));
  expect(values).toEqual(["system", "light", "dark", "oled", "contrast", "terminal", "paper", "fluent"]);

  await select.selectOption("oled");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "oled");
  await page.keyboard.press("Escape");

  await page.getByRole("button", { name: "Display settings" }).click();
  const oledBtn = page
    .getByRole("dialog", { name: "Display settings" })
    .getByRole("group", { name: "Theme" })
    .getByRole("button", { name: "OLED" });
  await expect(oledBtn).toHaveAttribute("aria-pressed", "true");
});
