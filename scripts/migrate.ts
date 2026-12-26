import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import pg from "pg";

const FILES = join(import.meta.dirname, "..", "db");

/** Runs the files in db/ that this database has not seen yet, each in its own transaction. */
export async function migrate(adminUrl: string, webUrl: string) {
  const client = new pg.Client({ connectionString: adminUrl });
  await client.connect();
  try {
    await client.query("create schema if not exists ops");
    await client.query("create table if not exists ops.migration (name text primary key, applied_at timestamptz not null default now())");
    const { rows } = await client.query<{ name: string }>("select name from ops.migration");
    const done = new Set(rows.map((row) => row.name));

    for (const name of readdirSync(FILES).filter((file) => file.endsWith(".sql")).sort()) {
      if (done.has(name)) continue;
      await client.query("begin");
      try {
        await client.query(readFileSync(join(FILES, name), "utf8"));
        await client.query("insert into ops.migration (name) values ($1)", [name]);
        await client.query("commit");
      } catch (error) {
        await client.query("rollback");
        throw new Error(`${name} failed`, { cause: error });
      }
      console.log(`Applied ${name}`);
    }

    const web = new URL(webUrl);
    await client.query(`alter role ${client.escapeIdentifier(web.username)} login password ${client.escapeLiteral(decodeURIComponent(web.password))}`);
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
