// Times the search for jobs and customers, with the row rules applied, on whatever data is loaded.
//   node --conditions=react-server --env-file=.env scripts/measure-search.ts

import { createHash, randomBytes } from "node:crypto";
import pg from "pg";
import { search } from "../src/server/search.ts";

const RUNS = 300;
const admin = new pg.Client({ connectionString: process.env.DATABASE_ADMIN_URL });
const web = new pg.Client({ connectionString: process.env.DATABASE_URL });
await admin.connect();
await web.connect();

for (const email of ["dispatcher1.louisville@example.com", "owner@example.com"]) {
  // What people type: a full name, a part of a street, a phone number, a job number, and a word that is nowhere.
  const { rows } = await admin.query<{ texts: string[] }>(
    `select array[c.name, split_part(c.street, ' ', 1) || ' ' || split_part(c.street, ' ', 2), replace(p.number, ' ', ''), 'J-' || j.number, 'zzqx'] as texts
     from job j join customer c on c.id = j.customer_id join customer_phone p on p.customer_id = c.id and p.place = 1
     where j.id % 4001 = 7 and j.branch_id = 1 limit ${RUNS / 5}`,
  );
  const texts = rows.flatMap((row) => row.texts);
  const key = createHash("sha256").update(randomBytes(16)).digest("hex");
  await admin.query("select app.open_session((select id from app_user where email = $1), $2, 1, null)", [email, key]);
  const times: Record<string, number[]> = { "name, street or phone": [], "job number": [] };
  let found = 0;
  for (const text of texts) {
    const start = performance.now();
    await web.query("begin");
    await web.query("select * from app.begin_work($1)", [key]);
    found += (await search(web as unknown as pg.PoolClient, text)).found.length;
    await web.query("commit");
    times[text.startsWith("J-") ? "job number" : "name, street or phone"]!.push(performance.now() - start);
  }
  for (const [what, list] of Object.entries(times)) {
    list.sort((a, b) => a - b);
    const at = (share: number) => list[Math.floor(list.length * share)]!.toFixed(1);
    console.log(`${email}: ${list.length} searches by ${what}, median ${at(0.5)} ms, 95th percentile ${at(0.95)} ms, slowest ${list.at(-1)!.toFixed(1)} ms`);
  }
  console.log(`${email}: ${found} customers found in all`);
  await admin.query("select app.close_session($1)", [key]);
}
await web.end();
await admin.end();
