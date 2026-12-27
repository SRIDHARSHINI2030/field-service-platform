// The data of the live demo: made-up work around the present hour, thrown away and made new when it is old.

import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { join } from "node:path";
import pg from "pg";
import { migrate } from "./migrate.ts";

/** Both addresses of the database, the version of the code and the number of jobs to make up. */
interface Demo { admin: string; web: string; version: string; jobs: string }

const MINUTES_AT_START = 60; // Older data show jobs as late that no visitor could have started.
export const MINUTES_WHILE_OPEN = 180;

async function run(command: string, args: string[], more: Record<string, string>) {
  const child = spawn(command, args, { stdio: "inherit", env: { ...process.env, ...more } });
  const [code] = (await once(child, "exit")) as [number | null];
  if (code !== 0) throw new Error(`${command} ${args[0]} ended with ${code}`);
}

/** Gives the password of the demo accounts, after making everything new if it is old or of another version. */
export async function prepare({ admin, web, version, jobs }: Demo) {
  const db = new pg.Client({ connectionString: admin });
  await db.connect();
  try {
    const { rows: [found] } = await db.query<{ demo: boolean; tables: number }>(
      "select to_regclass('ops.demo') is not null as demo, (select count(*)::int from pg_tables where schemaname not in ('pg_catalog', 'information_schema')) as tables");
    // Whoever puts in the address of a real database by mistake loses nothing.
    if (!found!.demo && found!.tables > 0) throw new Error("This database holds tables that the demo did not make. Nothing was changed.");

    const last = found!.demo ? (await db.query<{ fresh: boolean | null; version: string; password: string }>(
      "select made > now() - make_interval(mins => $1) as fresh, version, password from ops.demo", [MINUTES_AT_START])).rows[0] : undefined;
    if (last?.fresh && last.version === version) {
      await migrate(admin, web);
      // The stand-in has forgotten its payment pages, so an open one can no longer be paid.
      await db.query("update checkout set state = 'expired' where state = 'open'");
      return last.password;
    }

    console.log("Making the demo new");
    const password = randomBytes(12).toString("hex");
    await db.query("begin");
    await db.query("drop schema if exists app cascade; drop schema if exists ops cascade; drop schema if exists public cascade; create schema public; create schema ops");
    // The row is there from the start and gets its time at the end, so that a run that was cut off is simply done again.
    await db.query("create table ops.demo (made timestamptz, version text not null, password text not null)");
    await db.query("insert into ops.demo (version, password) values ($1, $2)", [version, password]);
    await db.query("commit");

    await migrate(admin, web);
    const own = [join(".venv", "bin", "python"), join(".venv", "Scripts", "python.exe")].find((path) => existsSync(path));
    await run(own ?? "python3", ["data/generate.py", "--demo", "--jobs", jobs], { DATABASE_ADMIN_URL: admin, DEMO_PASSWORD: password, PYTHONPATH: ".python" });
    await giveTheTechnicianWork(db);
    await showSomethingToTheCustomer(db);
    await db.query("update ops.demo set made = now()");
    return password;
  } finally {
    await db.end();
  }
}

/** The technician of the demo is the one in Louisville who has the most work left today. */
async function giveTheTechnicianWork(db: pg.Client) {
  const { rows } = await db.query<{ id: number }>(`
    select t.user_id as id from technician t join app_user u on u.id = t.user_id
      left join booking b on b.technician_id = t.id and b.state = 'active' and (b.starts_at at time zone 'America/Kentucky/Louisville')::date = (now() at time zone 'America/Kentucky/Louisville')::date
      left join job j on j.id = b.job_id and j.status = 'booked'
    where t.branch_id = 1 group by t.user_id, u.email
    order by count(j.id) desc, u.email = 'technician1.louisville@example.com' desc, t.user_id limit 1`);
  const [door, chosen] = ["technician1.louisville@example.com", rows[0]!.id];
  // No two accounts may have the same address, not even for a moment.
  const { rows: [other] } = await db.query<{ email: string }>("select email from app_user where id = $1", [chosen]);
  if (other!.email === door) return;
  await db.query("update app_user set email = 'moving@example.com' where id = $1", [chosen]);
  await db.query("update app_user set email = $2 where email = $1", [door, other!.email]);
  await db.query("update app_user set email = $2 where id = $1", [chosen, door]);
}

/** The customer of the demo gets the place of somebody who has an invoice to pay, and a quote to answer if there is one. */
async function showSomethingToTheCustomer(db: pg.Client) {
  const { rows: [door] } = await db.query<{ id: number }>("select id from app_user where email = 'customer1.louisville@example.com'");
  const { rows: [chosen] } = await db.query<{ id: number; name: string }>(`
    select c.id, c.name from customer c
    where c.branch_id = 1 and (c.user_id is null or c.user_id = $1) and exists (select from invoice i where i.customer_id = c.id and i.status = 'sent')
    order by exists (select from quote q join job j on j.id = q.job_id where j.customer_id = c.id and q.status = 'sent') desc, c.id limit 1`, [door!.id]);
  if (!chosen) return;
  await db.query("update customer set user_id = null where user_id = $1", [door!.id]);
  await db.query("update customer set user_id = $1 where id = $2", [door!.id, chosen.id]);
  await db.query("update app_user set name = $2 where id = $1", [door!.id, chosen.name]);
}

/** Old data, and nobody has signed in during the last half hour. A session lasts 12 hours. */
export async function isTimeForNew(admin: string) {
  const db = new pg.Client({ connectionString: admin });
  await db.connect();
  try {
    const { rows: [now] } = await db.query<{ yes: boolean }>(`
      select made < now() - make_interval(mins => $1) and not exists (select from session where expires_at > now() + interval '11 hours 30 minutes') as yes
      from ops.demo`, [MINUTES_WHILE_OPEN]);
    return now!.yes;
  } finally {
    await db.end();
  }
}
