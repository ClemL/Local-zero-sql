import { defineConfig, devices } from "@playwright/test";

// Retakes the images in docs/images: `npm run build`, then `npm run docs:images`. The pages run the
// production frontend in Chromium with the Tauri host replaced by made-up answers (docs/capture/mockHost.ts),
// so no server, sidecar or database is involved. CHROMIUM_PATH points at a browser outside Playwright's store.
const executablePath = process.env.CHROMIUM_PATH;

export default defineConfig({
  testDir: "docs/capture",
  testMatch: /.*\.capture\.ts$/,
  workers: 1,
  timeout: 240_000,
  reporter: "list",
  use: {
    baseURL: "http://localhost:4175",
    trace: "off",
    ...(executablePath ? { launchOptions: { executablePath } } : {}),
  },
  projects: [{ name: "docs", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: "npx vite preview --port 4175 --strictPort",
    url: "http://localhost:4175",
    reuseExistingServer: true,
  },
});
