import { resolve } from "node:path";
import { migrate } from "./migrate.ts";
import { startPostgres } from "./local-postgres.ts";

const { DATABASE_ADMIN_URL, DATABASE_URL } = process.env;
if (!DATABASE_ADMIN_URL || !DATABASE_URL) {
  throw new Error("Copy .env.example to .env first");
}

const server = await startPostgres(resolve(".database"), DATABASE_ADMIN_URL, true);
try {
  await migrate(DATABASE_ADMIN_URL, DATABASE_URL);
} catch (error) {
  await server.stop();
  throw error;
}
console.log(`PostgreSQL is running on port ${new URL(DATABASE_ADMIN_URL).port}. Press Ctrl+C to stop it.`);

const stop = async () => {
  await server.stop();
  process.exit(0);
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
