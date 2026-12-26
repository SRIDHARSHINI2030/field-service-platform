// Times the queries behind one board, with the row rules applied, on whatever data is loaded.
//   node --conditions=react-server --env-file=.env scripts/measure-board.ts

import { createHash, randomBytes } from "node:crypto";
import os from "node:os";
import pg from "pg";
import { loadBoard } from "../src/server/board.ts";

const RUNS = 300;
const admin = new pg.Client({ connectionString: process.env.DATABASE_ADMIN_URL });
const web = new pg.Client({ connectionString: process.env.DATABASE_URL });
await admin.connect();
await web.connect();

const { rows: [facts] } = await admin.query("select count(*)::int as jobs, min(wanted_on)::text as first, max(wanted_on)::text as last, version() from job");
console.log(`${facts.jobs} jobs from ${facts.first} to ${facts.last}`);
console.log(facts.version);
console.log(`${os.cpus()[0]?.model}, ${os.cpus().length} cores, ${Math.round(os.totalmem() / 2 ** 30)} GB`);

for (const email of ["dispatcher1.louisville@example.com", "owner@example.com"]) {
  const key = createHash("sha256").update(randomBytes(16)).digest("hex");
  await admin.query("select app.open_session((select id from app_user where email = $1), $2, 1, null)", [email, key]);
  const times: number[] = [];
  let bookings = 0;
  for (let run = 0; run < RUNS; run++) {
    const day = new Date(Date.parse(facts.first) + ((run * 7919) % 1400) * 86_400_000).toISOString().slice(0, 10);
    const start = performance.now();
    await web.query("begin");
    await web.query("select * from app.begin_work($1)", [key]);
    const board = await loadBoard(web as unknown as pg.PoolClient, { day, branch: email.startsWith("owner") ? (run % 5) + 1 : undefined });
    await web.query("commit");
    times.push(performance.now() - start);
    bookings += board?.bookings.length ?? 0;
  }
  times.sort((a, b) => a - b);
  const at = (share: number) => times[Math.floor(RUNS * share)]!.toFixed(1);
  console.log(`${email}: ${RUNS} boards, ${bookings} bookings shown, median ${at(0.5)} ms, 95th percentile ${at(0.95)} ms, slowest ${times.at(-1)!.toFixed(1)} ms`);
  await admin.query("select app.close_session($1)", [key]);
}
await web.end();
await admin.end();
