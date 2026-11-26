import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./p2-specs",
  testMatch: "ops.mock.spec.ts",
  workers: 1,
  use: {
    baseURL: "http://127.0.0.1:15184",
    viewport: { width: 360, height: 800 },
    channel:
      process.env.P2_BROWSER_CHANNEL ||
      process.env.P1_BROWSER_CHANNEL ||
      (!process.env.CI && process.platform === "win32" ? "msedge" : undefined),
  },
  webServer: {
    command:
      "npm run dev -w @quickship/web -- --mode mock --port 15184 --strictPort",
    cwd: "../..",
    url: "http://127.0.0.1:15184",
    reuseExistingServer: false,
  },
});
