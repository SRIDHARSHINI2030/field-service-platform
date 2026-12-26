import { randomBytes } from "node:crypto";
import { defineConfig } from "@playwright/test";

// Set once here and passed on to the test server and the tests.
process.env.TEST_SECRET ??= randomBytes(12).toString("hex");

export default defineConfig({
  testDir: "tests/browser",
  outputDir: "test-results/browser",
  workers: 1,
  timeout: 60_000,
  reporter: [["list"]],
  use: {
    baseURL: "http://127.0.0.1:3210",
    trace: "retain-on-failure",
    // Without this variable the browser from "npx playwright install chromium" is used.
    launchOptions: process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {},
  },
  webServer: {
    command: "node tests/browser/server.ts",
    url: "http://127.0.0.1:3210/sign-in",
    gracefulShutdown: { signal: "SIGTERM", timeout: 10_000 },
    stdout: "pipe",
  },
});
