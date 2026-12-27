// When the data of the demo is made new, and when it is left alone. On a server of its own, because the
// password of the website's account counts for all databases of a server.

import { rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import pg from "pg";
import { isTimeForNew, prepare } from "../../scripts/live-data.ts";
import { startPostgres } from "../../scripts/local-postgres.ts";
import { OWNER } from "./helpers.ts";

const admin = OWNER.replace(":5458", ":5459");
const folder = join(tmpdir(), `fsp-live-data-${process.pid}`);
let postgres: Awaited<ReturnType<typeof startPostgres>>;
const demo = { admin, web: admin.replace(/\/\/[^@]*@/, "//fsp_web:only-for-tests-of-the-demo@"), version: "one", jobs: "300" };

async function ask<T extends pg.QueryResultRow>(address: string, text: string) {
  const db = new pg.Client({ connectionString: address });
  await db.connect();
  try {
    return (await db.query<T>(text)).rows;
  } finally {
    await db.end();
  }
}
const mark = () => ask(admin, "insert into message (branch_id, job_id, recipient, subject, body) select branch_id, id, 'x@example.com', 'Left by a visitor', 'x' from job limit 1");
const marks = async () => (await ask<{ n: number }>(admin, "select count(*)::int as n from message where subject = 'Left by a visitor'"))[0]!.n;

test.describe.configure({ mode: "serial" });
test.beforeAll(async () => {
  postgres = await startPostgres(folder, admin, true, "bypassrls");
});
test.afterAll(async () => {
  await postgres.stop();
  rmSync(folder, { recursive: true, force: true, maxRetries: 10 });
});

let password: string;

test("an empty database is filled, and there is work for today even on a weekend", async () => {
  password = await prepare(demo);
  const [found] = await ask<{ today: number }>(admin, "select (select count(*)::int from booking where (starts_at at time zone 'America/Kentucky/Louisville')::date = (now() at time zone 'America/Kentucky/Louisville')::date) as today");
  expect(found!.today).toBeGreaterThan(50);
  await mark();
});

test("started again within the hour, everything stays", async () => {
  await ask(admin, "update ops.demo set made = now() - interval '59 minutes'");
  expect(await prepare(demo)).toBe(password);
  expect(await marks()).toBe(1);
});

test("after an hour, with a new version, or after a run that was cut off, everything is new", async () => {
  for (const [change, version] of [["set made = now() - interval '61 minutes'", "one"], ["set made = now()", "two"], ["set made = null", "two"]] as const) {
    if (!(await marks())) await mark();
    await ask(admin, `update ops.demo ${change}`);
    const next = await prepare({ ...demo, version });
    expect(next).not.toBe(password);
    password = next;
    expect(await marks()).toBe(0);
  }
});

test("while it is open, it is made new after three hours, but not under the hands of a visitor", async () => {
  expect(await isTimeForNew(admin)).toBe(false);
  await ask(admin, "update ops.demo set made = now() - interval '181 minutes'");
  expect(await isTimeForNew(admin)).toBe(true);
  await ask(admin, "insert into session (token_hash, user_id, expires_at) select sha256('a visitor'), min(id), now() + interval '11 hours 40 minutes' from app_user");
  expect(await isTimeForNew(admin)).toBe(false);
  await ask(admin, "update session set expires_at = now() + interval '11 hours 20 minutes'");
  expect(await isTimeForNew(admin)).toBe(true);
});

test("a database with somebody else's tables is left alone", async () => {
  await ask(admin, "create database somebody_elses");
  const real = admin.replace(/neondb$/, "somebody_elses");
  await ask(real, "create table important (text text); insert into important values ('years of work')");
  await expect(prepare({ ...demo, admin: real })).rejects.toThrow("Nothing was changed");
  expect(await ask(real, "select text from important")).toEqual([{ text: "years of work" }]);
});
