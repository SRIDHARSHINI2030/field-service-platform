// Runs the live demo on a host with one setting, DATABASE_ADMIN_URL. It fills the database with made-up work around
// the present hour, starts the stand-in for the card company and then the website. When the host wakes it after an
// hour or more, everything that visitors have changed is thrown away and made new.

import { spawn, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { startStandIn } from "./card-stand-in.ts";
import { isTimeForNew, MINUTES_WHILE_OPEN, prepare } from "./live-data.ts";

const { DATABASE_ADMIN_URL, DEMO, PORT = "3000", RENDER_EXTERNAL_URL, RENDER_GIT_COMMIT = "none", DEMO_JOBS = "6000" } = process.env;
if (!DATABASE_ADMIN_URL || DEMO !== "yes") throw new Error('DATABASE_ADMIN_URL must be set, and DEMO must be "yes". This script deletes and fills the database.');

const site = RENDER_EXTERNAL_URL ?? `http://127.0.0.1:${PORT}`;
const CARD_PORT = 4242; // next.config.ts leads /card/ to it.
const MINUTE = 60_000;

const admin = new URL(DATABASE_ADMIN_URL);
// The host also offers an address that shares connections. Making the tables needs one of its own.
admin.hostname = admin.hostname.replace("-pooler.", ".");
const web = new URL(admin);
web.username = "fsp_web";
web.password = randomBytes(24).toString("hex");

const cardSecret = randomBytes(24).toString("hex");
let website: ChildProcess | undefined;
let ending = false;

function startWebsite(password: string) {
  // The website itself never gets the address with the owner's rights.
  const env = { ...process.env };
  delete env.DATABASE_ADMIN_URL;
  website = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-p", PORT, "-H", "0.0.0.0"], {
    stdio: "inherit",
    env: { ...env, DATABASE_URL: web.href, DEMO_PASSWORD: password, STRIPE_ADDRESS: `http://127.0.0.1:${CARD_PORT}`, STRIPE_KEY: "sk_test_stand_in", STRIPE_WEBHOOK_SECRET: cardSecret },
  });
  website.once("exit", (code) => { if (!ending) process.exit(code ?? 1); });
}

async function stopWebsite() {
  const old = website;
  if (!old) return;
  website = undefined;
  ending = true;
  const gone = once(old, "exit");
  old.kill();
  await gone;
  ending = false;
}

const demo = { admin: admin.href, web: web.href, version: RENDER_GIT_COMMIT, jobs: DEMO_JOBS };
startWebsite(await prepare(demo));
startStandIn({ port: CARD_PORT, key: "sk_test_stand_in", secret: cardSecret, website: `http://127.0.0.1:${PORT}`, pages: `${site}/card` });

let made = Date.now();
let looking = false;
setInterval(async () => {
  // The database at the host sleeps when nobody asks it anything, and only its waking hours are limited.
  if (looking || Date.now() - made < MINUTES_WHILE_OPEN * MINUTE) return;
  looking = true;
  try {
    if (await isTimeForNew(demo.admin)) {
      await stopWebsite();
      startWebsite(await prepare(demo));
      made = Date.now();
    }
  } catch (error) {
    console.error(error);
    if (!website) process.exit(1);
  } finally {
    looking = false;
  }
}, 30 * MINUTE).unref();

process.on("SIGTERM", async () => {
  await stopWebsite();
  process.exit(0);
});
