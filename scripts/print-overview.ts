// Prints what the owner's overview shows, for every month there is and for given moments, as JSON.
// data/check_overview.py compares it with a calculation of its own.
//   node --conditions=react-server --env-file=.env scripts/print-overview.ts 2026-12-28T15:37:00Z ...

import { createHash, randomBytes } from "node:crypto";
import pg from "pg";
import type { Database } from "../src/server/database.ts";
import { loadOverview } from "../src/server/overview.ts";

pg.types.setTypeParser(pg.types.builtins.INT8, Number);
pg.types.setTypeParser(pg.types.builtins.DATE, (value) => value);
const admin = new pg.Client({ connectionString: process.env.DATABASE_ADMIN_URL });
const web = new pg.Client({ connectionString: process.env.DATABASE_URL });
await admin.connect();
await web.connect();

const key = createHash("sha256").update(randomBytes(16)).digest("hex");
await admin.query("select app.open_session((select id from app_user where role = 'owner' limit 1), $1, 1, null)", [key]);
const times: number[] = [];
async function overview(wanted: Parameters<typeof loadOverview>[1]) {
  const start = performance.now();
  await web.query("begin");
  await web.query("select * from app.begin_work($1)", [key]);
  const result = await loadOverview(web as unknown as Database, wanted);
  await web.query("commit");
  times.push(performance.now() - start);
  return result;
}

const { rows } = await admin.query<{ month: string }>(
  "select generate_series(date_trunc('month', min(created_at)), date_trunc('month', now()), interval '1 month')::date as month from invoice");
const months = [];
for (const { month } of rows) months.push(await overview({ month }));
const moments = [];
for (const at of process.argv.slice(2)) moments.push({ at, ...(await overview({ at: new Date(at) })) });
await admin.query("select app.close_session($1)", [key]);
await web.end();
await admin.end();
times.sort((a, b) => a - b);
console.log(JSON.stringify({ months, moments, ms: { median: times[Math.floor(times.length / 2)], p95: times[Math.floor(times.length * 0.95)], slowest: times.at(-1) } }));
