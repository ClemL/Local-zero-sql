import { defineConfig, devices } from "@playwright/test";

// UI tests: `npm run build`, then `npm run test:ui`. Like the docs capture, they run the built frontend
// with the Tauri host mocked (docs/capture/mockHost.ts).
const executablePath = process.env.CHROMIUM_PATH;

export default defineConfig({
  testDir: "tests/ui",
  workers: 1, // the tests share the system clipboard
  timeout: 30_000,
  reporter: "list",
  use: {
    baseURL: "http://localhost:4176",
    permissions: ["clipboard-read", "clipboard-write"],
    ...(executablePath ? { launchOptions: { executablePath } } : {}),
  },
  projects: [
    { name: "ui", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } } },
  ],
  webServer: {
    command: "npx vite preview --port 4176 --strictPort",
    url: "http://localhost:4176",
    reuseExistingServer: true,
  },
});
