// The built website on a database of its own, with the same small set of data as the other tests.

import { spawn } from "node:child_process";
import { randomBytes, scryptSync } from "node:crypto";
import { once } from "node:events";
import { mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import pg from "pg";
import { startStandIn } from "../../scripts/card-stand-in.ts";
import { startPostgres } from "../../scripts/local-postgres.ts";
import { migrate } from "../../scripts/migrate.ts";
import { fillDatabase } from "../fixture.ts";
import { adminUrl, password, STAND_IN, STRICT, webUrl } from "./helpers.ts";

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
for (const file of ["browser", "payment-website"]) rmSync(`test-results/logs/${file}.txt`, { force: true });

startStandIn({ port: Number(new URL(STAND_IN).port), key: "sk_test_stand_in", secret: password, website: "http://127.0.0.1:3210" });
const settings = { DATABASE_URL: webUrl, STRIPE_ADDRESS: STAND_IN, STRIPE_KEY: "sk_test_stand_in", STRIPE_WEBHOOK_SECRET: password };
const start = (port: string, more: Record<string, string>) =>
  spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-p", port, "-H", "127.0.0.1"], { stdio: "inherit", env: { ...process.env, ...settings, ...more } });
const websites = [start(new URL(STRICT).port, { SECURE_COOKIE: "yes" }), start("3210", { SECURE_COOKIE: "no" })];

process.on("SIGTERM", async () => {
  for (const website of websites) {
    website.kill();
    await once(website, "exit");
  }
  await postgres.stop();
  rmSync(folder, { recursive: true, force: true, maxRetries: 10 });
  process.exit(0);
});
