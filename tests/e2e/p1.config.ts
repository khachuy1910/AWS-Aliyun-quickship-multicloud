import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "./p1-specs",
  testMatch: "sender.mock.spec.ts",
  workers: 1,
  use: {
    baseURL: "http://127.0.0.1:15183",
    viewport: { width: 360, height: 800 },
    channel: process.env.P1_BROWSER_CHANNEL,
  },
  webServer: {
    command:
      "npm run dev -w @quickship/web -- --mode mock --port 15183 --strictPort",
    cwd: "../..",
    url: "http://127.0.0.1:15183",
    reuseExistingServer: false,
  },
});
