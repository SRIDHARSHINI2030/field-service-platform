import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import pg from "pg";

const FILES = join(import.meta.dirname, "..", "db");
const TRIES = 60;
const LOCK_NOT_AVAILABLE = "55P03";

/** Runs the files in db/ that this database has not seen yet, each in its own transaction. */
export async function migrate(adminUrl: string, webUrl: string, files = FILES) {
  const client = new pg.Client({ connectionString: adminUrl });
  await client.connect();
  try {
    // Two releases can start this at the same moment. The second waits here and then finds nothing left to do.
    await client.query("select pg_advisory_lock(hashtext('field service platform: migrate'))");
    // A change that needs a table for itself waits for the queries that use it, and everybody else then waits
    // behind the change. So it gives up after two seconds, lets the others through and tries again.
    await client.query("set lock_timeout = '2s'");
    await client.query("create schema if not exists ops");
    await client.query("create table if not exists ops.migration (name text primary key, applied_at timestamptz not null default now())");
    const { rows } = await client.query<{ name: string }>("select name from ops.migration");
    const done = new Set(rows.map((row) => row.name));

    for (const name of readdirSync(files).filter((file) => file.endsWith(".sql")).sort()) {
      if (done.has(name)) continue;
      for (let tries = 1; ; tries++) {
        await client.query("begin");
        try {
          await client.query(readFileSync(join(files, name), "utf8"));
          await client.query("insert into ops.migration (name) values ($1)", [name]);
          await client.query("commit");
          break;
        } catch (error) {
          await client.query("rollback");
          if ((error as { code?: string }).code !== LOCK_NOT_AVAILABLE || tries === TRIES) throw new Error(`${name} failed`, { cause: error });
          console.log(`${name} waits for a table that is in use, try ${tries}`);
          await wait(1000);
        }
      }
      console.log(`Applied ${name}`);
    }

    const web = new URL(webUrl);
    const account = client.escapeIdentifier(web.username);
    // Some hosts let nobody connect who was not allowed to by name.
    await client.query(`grant connect on database ${client.escapeIdentifier(client.database!)} to ${account}`);
    await client.query(`alter role ${account} login password ${client.escapeLiteral(decodeURIComponent(web.password))}`);
  } finally {
    await client.end();
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const { DATABASE_ADMIN_URL, DATABASE_URL } = process.env;
  if (!DATABASE_ADMIN_URL || !DATABASE_URL) {
    throw new Error("DATABASE_ADMIN_URL and DATABASE_URL must be set");
  }
  await migrate(DATABASE_ADMIN_URL, DATABASE_URL);
}
