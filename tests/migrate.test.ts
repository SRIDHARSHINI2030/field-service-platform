// Changes to the tables while the website is in use.

import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import pg from "pg";
import { afterAll, beforeAll, expect, inject, test, vi } from "vitest";
import { migrate } from "../scripts/migrate.ts";
import { newDatabase } from "./fixture.ts";
import { report } from "./report.ts";

let db: Awaited<ReturnType<typeof newDatabase>>;
let folder: string;
const [adminUrl, webUrl] = [inject("adminUrl"), inject("webUrl")].map((url) => url.replace(/\/start$/, "/migrating")) as [string, string];
const change = (name: string, sql: string) => writeFileSync(join(folder, name), sql);

beforeAll(async () => {
  db = await newDatabase(inject("adminUrl"), inject("webUrl"), "migrating");
  folder = mkdtempSync(join(tmpdir(), "fsp-changes-"));
  vi.spyOn(console, "log").mockImplementation(() => {});
});
afterAll(async () => {
  vi.restoreAllMocks();
  rmSync(folder, { recursive: true, force: true });
  await db.close();
});

test("five releases start the same change at once, and it is made once", async () => {
  change("101_once.sql", "create table made_once (id integer); insert into made_once values (1);");
  await Promise.all(Array.from({ length: 5 }, () => migrate(adminUrl, webUrl, folder)));
  expect((await db.admin.query("select count(*)::integer as count from made_once")).rows[0].count).toBe(1);
});

test("a change steps aside for a long query, so that nobody waits behind it for more than two seconds", async () => {
  change("102_waits.sql", "alter table customer add column waited boolean;");
  const slow = new pg.Client({ connectionString: adminUrl });
  await slow.connect();
  await slow.query("begin");
  await slow.query("select count(*) from customer");

  const changing = migrate(adminUrl, webUrl, folder);
  let longest = 0;
  const end = Date.now() + 6000;
  while (Date.now() < end) {
    const start = performance.now();
    await db.admin.query("select count(*) from customer");
    longest = Math.max(longest, performance.now() - start);
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  await slow.query("commit");
  await slow.end();
  await changing;

  expect((await db.admin.query("select 1 from information_schema.columns where table_name = 'customer' and column_name = 'waited'")).rowCount).toBe(1);
  expect(longest).toBeLessThan(2500);
  report("migrate", `A table change while a query of 6 seconds runs: the longest wait of anybody else was ${Math.round(longest)} ms, and the change was made afterwards`);
});

test("the website may connect also where nobody may by default", async () => {
  await db.admin.query("revoke connect on database migrating from public");
  await migrate(adminUrl, webUrl, folder);
  const web = new pg.Client({ connectionString: webUrl });
  await web.connect();
  expect((await web.query("select current_user as name")).rows[0].name).toBe("fsp_web");
  await web.end();
});

test("a change with a mistake leaves nothing behind", async () => {
  change("103_wrong.sql", "create table half_made (id integer); select nonsense;");
  await expect(migrate(adminUrl, webUrl, folder)).rejects.toThrow("103_wrong.sql failed");
  expect((await db.admin.query("select to_regclass('half_made') as name")).rows[0].name).toBeNull();
});
