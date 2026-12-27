import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { join } from "node:path";
import EmbeddedPostgres from "embedded-postgres";
import pg from "pg";

/** Starts PostgreSQL from the project's own packages, so that nothing has to be installed. */
export async function startPostgres(folder: string, adminUrl: string, keep: boolean, more = "") {
  const url = new URL(adminUrl);
  const superuser = { user: "postgres", password: randomBytes(24).toString("hex") };
  const server = new EmbeddedPostgres({
    databaseDir: folder,
    port: Number(url.port),
    ...superuser,
    authMethod: "scram-sha-256",
    persistent: keep,
    initdbFlags: ["--encoding=UTF8", "--locale=C"],
    postgresFlags: ["-c", "listen_addresses=127.0.0.1"],
    // PostgreSQL refuses to run as root, which is what containers often are.
    createPostgresUser: process.getuid?.() === 0,
    onLog: () => {},
    onError: (message) => console.error(String(message)),
  });

  const isNew = !existsSync(join(folder, "PG_VERSION"));
  if (isNew) {
    await server.initialise();
  }
  await server.start().catch((reason) => {
    throw reason ?? new Error(`PostgreSQL did not start. Is port ${url.port} already in use?`);
  });

  if (isNew) {
    const client = new pg.Client({ ...superuser, host: "127.0.0.1", port: Number(url.port), database: "postgres" });
    await client.connect();
    const admin = client.escapeIdentifier(url.username);
    const password = client.escapeLiteral(decodeURIComponent(url.password));
    await client.query(`create role ${admin} login createrole createdb ${more} password ${password}`);
    await client.query(`create database ${client.escapeIdentifier(url.pathname.slice(1))} owner ${admin}`);
    await client.end();
  }
  return server;
}
