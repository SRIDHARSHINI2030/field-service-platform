import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const at = (path: string) => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      // This package only exists to stop server code from reaching the browser. Tests run on the server.
      "server-only": at("tests/nothing.ts"),
      "@": at("src"),
    },
  },
  test: {
    include: ["tests/*.test.ts"],
    globalSetup: "tests/setup.ts",
    fileParallelism: false,
    testTimeout: 180_000,
    hookTimeout: 60_000,
  },
});
