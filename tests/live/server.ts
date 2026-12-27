// The live demo on a database whose owner has the same rights as the owner at the host: it may make accounts and
// skip the row rules, but it is no superuser.

import { spawn } from "node:child_process";
import { once } from "node:events";
import { rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startPostgres } from "../../scripts/local-postgres.ts";
import { OWNER } from "./helpers.ts";

const folder = join(tmpdir(), `fsp-live-test-${process.pid}`);
const postgres = await startPostgres(folder, OWNER, true, "bypassrls");
const live = spawn(process.execPath, ["scripts/live.ts"], { stdio: "inherit", env: { ...process.env, DATABASE_ADMIN_URL: OWNER, DEMO: "yes", DEMO_JOBS: process.env.DEMO_JOBS ?? "1500", PORT: "3230", SECURE_COOKIE: "no" } });

async function end(code: number) {
  await postgres.stop();
  rmSync(folder, { recursive: true, force: true, maxRetries: 10 });
  process.exit(code);
}

let asked = false;
live.once("exit", (code) => void (asked || end(code ?? 1)));
process.on("SIGTERM", async () => {
  asked = true;
  live.kill();
  if (live.exitCode === null) await once(live, "exit");
  await end(0);
});
