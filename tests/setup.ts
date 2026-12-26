import { randomBytes } from "node:crypto";
import { mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TestProject } from "vitest/node";
import { startPostgres } from "../scripts/local-postgres.ts";

declare module "vitest" {
  export interface ProvidedContext {
    adminUrl: string;
    webUrl: string;
  }
}

/** One PostgreSQL for the whole run, in a temporary folder that is deleted afterwards. */
export default async function setup(project: TestProject) {
  const secret = randomBytes(16).toString("hex");
  const adminUrl = `postgres://fsp_admin:${secret}@127.0.0.1:5447/start`;
  const folder = join(tmpdir(), `fsp-test-${process.pid}`);
  rmSync("test-results/logs", { recursive: true, force: true });
  mkdirSync("test-results/logs", { recursive: true });

  const server = await startPostgres(folder, adminUrl, true);
  project.provide("adminUrl", adminUrl);
  project.provide("webUrl", `postgres://fsp_web:${secret}@127.0.0.1:5447/start`);
  return async () => {
    await server.stop();
    rmSync(folder, { recursive: true, force: true, maxRetries: 10 });
  };
}
