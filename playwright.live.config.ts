import { defineConfig } from "@playwright/test";

// The live demo as a host starts it: "npm run live:build" first, then "npm run test:live".
export default defineConfig({
  testDir: "tests/live",
  outputDir: "test-results/live",
  workers: 1,
  timeout: 60_000,
  reporter: [["list"]],
  use: {
    baseURL: "http://127.0.0.1:3230",
    trace: "retain-on-failure",
    launchOptions: process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {},
  },
  webServer: {
    command: "node tests/live/server.ts",
    url: "http://127.0.0.1:3230/sign-in",
    timeout: 180_000,
    gracefulShutdown: { signal: "SIGTERM", timeout: 15_000 },
    stdout: "pipe",
  },
});
