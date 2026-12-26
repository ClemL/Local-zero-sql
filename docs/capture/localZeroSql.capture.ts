import { type Page, test } from "@playwright/test";
import { glide, openPage, recordGif, shot } from "./kit";
import { installMockHost } from "./mockHost";

/**
 * The pictures in docs/: `npm run build`, then `npm run docs:images`. The Tauri host and the database are
 * replaced by docs/capture/mockHost.ts, so every server, table and row in them is made up.
 */

const VIEW = { width: 1280, height: 800 };

const SUMMARY = `-- Paid claims by pharmacy, November 2026
SELECT p.PharmacyId, p.Name AS PharmacyName, p.State,
       COUNT(*) AS Claims, SUM(c.Paid) AS Paid, MAX(c.FillDate) AS LastFill
FROM dbo.Claims AS c
JOIN dbo.Pharmacies AS p ON p.PharmacyId = c.PharmacyId
WHERE c.FillDate >= '2026-11-01' AND c.FillDate < '2026-12-01'
GROUP BY p.PharmacyId, p.Name, p.State
ORDER BY Paid DESC;
`;

async function start(page: Page, theme: "dark" | "light" = "dark") {
  await installMockHost(page, { theme });
  await page.goto("/");
  await page.locator(".monaco-editor").waitFor();
  await page.getByText("Claims", { exact: true }).first().waitFor();
  await page.waitForTimeout(600);
}

async function setSql(page: Page, sql: string) {
  await page.locator(".monaco-editor .view-lines").click();
  await page.keyboard.press("Control+A");
  await page.keyboard.insertText(sql);
  await page.waitForTimeout(300);
}

async function run(page: Page) {
  await page.getByTitle("Execute query or selection (F5 / Ctrl+Enter)").click();
  await page.waitForTimeout(1200);
}

async function connect(page: Page, id: string) {
  await page.getByLabel("Active SQL Connection").selectOption(id);
  await page.waitForTimeout(800);
}

test("workspace and results", async ({ browser }) => {
  const page = await openPage(browser, { viewport: VIEW });
  await start(page);
  await page.getByTitle(/^Toggle SET STATISTICS/).click();
  await setSql(page, SUMMARY);
  await run(page);
  await shot(page, "workspace");
  await page.getByRole("button", { name: /^Messages/ }).click();
  await page.waitForTimeout(400);
  await shot(page, "messages");

  await setSql(page, "SELECT ClaimId, MemberId, NDC, FillDate, Qty, Paid\nFROM dbo.Claims\nWHERE FillDate >= '2026-11-01';");
  await run(page);
  await shot(page, "results-grid");
  await page.close();
});

test("safety", async ({ browser }) => {
  const page = await openPage(browser, { viewport: VIEW });
  await start(page);
  await setSql(page, "-- Typo in the table name\nSELECT TOP (100) *\nFROM dbo.Clams\nWHERE FillDate >= '2026-11-01';");
  await run(page);
  await shot(page, "error");

  await setSql(page, "DELETE FROM stage.ClaimsStaging;");
  await run(page);
  await shot(page, "missing-where");
  await page.getByRole("button", { name: /^Cancel \(Safe\)/ }).click();

  await connect(page, "c-prod");
  await setSql(page, "UPDATE dbo.Claims SET Paid = 0 WHERE ClaimId = 5001200;");
  await run(page);
  await shot(page, "read-only-guard");
  await page.close();
});

test("plan, explorer and tools", async ({ browser }) => {
  const page = await openPage(browser, { viewport: VIEW });
  await start(page);
  await setSql(page, SUMMARY);
  await page.keyboard.press("Control+L");
  await page.waitForTimeout(1200);
  await shot(page, "plan");

  await page.getByRole("button", { name: "Claims", exact: true }).click();
  await page.waitForTimeout(800);
  const side = (await page.locator("aside").first().boundingBox())!;
  await shot(page, "object-explorer", { clip: { x: 0, y: 0, width: side.width, height: 560 } });

  await page.getByTitle("DBA Diagnostic Snippets (Ctrl+K, Ctrl+X in the editor)").click();
  await page.waitForTimeout(500);
  await shot(page, "snippets");
  await page.keyboard.press("Escape");

  await run(page);
  await page.getByTitle("Session Query History (RAM only)").click();
  await page.waitForTimeout(500);
  await shot(page, "history");
  await page.keyboard.press("Escape");

  await page.getByTitle("Add New Connection").click();
  await page.waitForTimeout(500);
  await shot(page, "connection");
  await page.close();
});

test("light theme", async ({ browser }) => {
  const page = await openPage(browser, { viewport: VIEW });
  await start(page, "light");
  await setSql(page, SUMMARY);
  await run(page);
  await shot(page, "theme-light");
  await page.close();
});

test("gif: first query", async ({ browser }) => {
  await recordGif(
    browser,
    "first-query",
    async (page, ready) => {
      await start(page);
      await ready();
      await page.waitForTimeout(600);
      const lines = page.locator(".monaco-editor .view-lines");
      await glide(page, lines);
      await lines.click();
      await page.keyboard.press("Control+A");
      await page.keyboard.press("Delete");
      for (const line of SUMMARY.split("\n").slice(1, -1)) {
        await page.keyboard.insertText(line);
        await page.keyboard.press("Enter");
        await page.keyboard.press("Home");
        await page.keyboard.press("Shift+Home");
        await page.keyboard.press("Delete");
        await page.waitForTimeout(160);
      }
      await page.waitForTimeout(500);
      await glide(page, page.getByTitle("Execute query or selection (F5 / Ctrl+Enter)"));
      await page.keyboard.press("F5");
      await page.waitForTimeout(3000);
    },
    { viewport: { width: 1200, height: 720 } },
  );
});

test("gif: object explorer", async ({ browser }) => {
  await recordGif(
    browser,
    "object-explorer",
    async (page, ready) => {
      await start(page);
      await ready();
      await page.waitForTimeout(600);
      const claims = page.getByRole("button", { name: "Claims", exact: true });
      await glide(page, claims);
      await claims.click();
      await page.waitForTimeout(1200);
      const top = page.getByTitle("Script SELECT TOP (1000) with explicit columns from [dbo].[Claims]");
      await claims.hover();
      await glide(page, top);
      await top.click();
      await page.waitForTimeout(1200);
      const execute = page.getByTitle("Execute query or selection (F5 / Ctrl+Enter)");
      await glide(page, execute);
      await execute.click();
      await page.waitForTimeout(2600);
    },
    { viewport: { width: 1200, height: 720 } },
  );
});
