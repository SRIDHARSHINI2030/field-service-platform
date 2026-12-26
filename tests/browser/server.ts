// The built website on a database of its own, with the same small set of data as the other tests.

import { spawn } from "node:child_process";
import { randomBytes, scryptSync } from "node:crypto";
import { once } from "node:events";
import { mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import pg from "pg";
import { startPostgres } from "../../scripts/local-postgres.ts";
import { migrate } from "../../scripts/migrate.ts";
import { fillDatabase } from "../fixture.ts";
import { adminUrl, password, webUrl } from "./helpers.ts";

const folder = join(tmpdir(), `fsp-browser-test-${process.pid}`);
const postgres = await startPostgres(folder, adminUrl, true);
await migrate(adminUrl, webUrl);

const salt = randomBytes(16);
const hash = `scrypt$16384$8$1$${salt.toString("base64")}$${scryptSync(password, salt, 32).toString("base64")}`;
const admin = new pg.Client({ connectionString: adminUrl });
await admin.connect();
await fillDatabase(admin, hash);
await admin.end();
mkdirSync("test-results/logs", { recursive: true });
rmSync("test-results/logs/browser.txt", { force: true });

const website = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-p", "3210", "-H", "127.0.0.1"], {
  stdio: "inherit",
  env: { ...process.env, DATABASE_URL: webUrl, SECURE_COOKIE: "no" },
});

process.on("SIGTERM", async () => {
  website.kill();
  await once(website, "exit");
  await postgres.stop();
  rmSync(folder, { recursive: true, force: true });
  process.exit(0);
});
