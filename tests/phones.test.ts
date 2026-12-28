// The phone numbers move from a column into a table while two versions of the website are in use.

import { readFileSync } from "node:fs";
import pg from "pg";
import { afterAll, beforeAll, expect, inject, test } from "vitest";
import { as, newDatabase } from "./fixture.ts";
import { report } from "./report.ts";

let db: Awaited<ReturnType<typeof newDatabase>>;
beforeAll(async () => {
  db = await newDatabase(inject("adminUrl"), inject("webUrl"), "phones");
});
afterAll(() => db.close());

const office = (sql: string, values: unknown[]) => as(db.web, db.person("dispatcher", 1).key, (client) => client.query(sql, values));
const oldVersion = (id: number, phone: string) => office("update customer set phone = $2 where id = $1", [id, phone]);
const newVersion = (id: number, phone: string) => as(db.web, db.person("dispatcher", 1).key, async (client) => {
  // Always the customer first and then the numbers. The other way round two versions could wait for each other for ever.
  await client.query("update customer set street = street where id = $1", [id]);
  await client.query("update customer_phone set number = $2 where customer_id = $1 and place = 1", [id, phone]);
});
const both = async (id: number) => (await db.admin.query("select c.phone as column, p.number as table from customer c left join customer_phone p on p.customer_id = c.id and p.place = 1 where c.id = $1", [id])).rows[0];
const different = async () => (await db.admin.query("select count(*)::integer as count from customer c left join customer_phone p on p.customer_id = c.id and p.place = 1 where p.number is distinct from c.phone")).rows[0].count;

test("what one version writes, the other one reads", async () => {
  const { id } = (await db.admin.query("select id from customer where name = 'Customer A1'")).rows[0];
  await oldVersion(id, "502 555 0101");
  expect(await both(id)).toEqual({ column: "502 555 0101", table: "502 555 0101" });
  await newVersion(id, "502 555 0102");
  expect(await both(id)).toEqual({ column: "502 555 0102", table: "502 555 0102" });

  const fromOld = (await office("insert into customer (branch_id, name, phone, street, city) values (1, 'Added by old', '502 555 0103', '1 Main Street', 'Testville') returning id", [])).rows[0].id;
  expect(await both(fromOld)).toEqual({ column: "502 555 0103", table: "502 555 0103" });
  const fromNew = (await office("insert into customer (branch_id, name, street, city) values (1, 'Added by new', '2 Main Street', 'Testville') returning id", [])).rows[0].id;
  await office("insert into customer_phone (branch_id, customer_id, place, number) values (1, $1, 1, '502 555 0104'), (1, $1, 2, '502 555 0105')", [fromNew]);
  expect(await both(fromNew)).toEqual({ column: "502 555 0104", table: "502 555 0104" });
});

test("the table is filled while the website goes on writing, and no change is lost", async () => {
  await db.admin.query("insert into customer (branch_id, name, phone, street, city) select 1, 'Customer ' || n, '502 555 0100', n || ' Oak Street', 'Testville' from generate_series(1, 20000) n");
  await db.admin.query("delete from customer_phone");
  const ids = (await db.admin.query<{ id: number }>("select id from customer where street like '%Oak Street' order by random() limit 400")).rows.map((row) => row.id);

  const filling = new pg.Client({ connectionString: inject("adminUrl").replace(/\/start$/, "/phones") });
  await filling.connect();
  let longest = 0;
  const write = async (from: number) => {
    for (let i = from; i < ids.length; i += 4) {
      const start = performance.now();
      await oldVersion(ids[i]!, `502 555 ${1000 + i}`);
      longest = Math.max(longest, performance.now() - start);
    }
  };
  await Promise.all([filling.query(readFileSync("db/016_second_phone_fill.sql", "utf8")), write(0), write(1), write(2), write(3)]);
  await filling.end();

  expect(await different()).toBe(0);
  const now = new Map((await db.admin.query("select customer_id as id, number from customer_phone where customer_id = any ($1)", [ids])).rows.map((row) => [row.id, row.number]));
  ids.forEach((id, i) => expect(now.get(id)).toBe(`502 555 ${1000 + i}`));
  report("phones", `Filling the table with 20,000 numbers while 400 of them are changed: no change lost, and nobody waited longer than ${Math.round(longest)} ms`);
});

test("both versions change the same few customers at the same moment", async () => {
  const ids = (await db.admin.query<{ id: number }>("select id from customer where branch_id = 1 order by id limit 5")).rows.map((row) => row.id);
  const write = async (person: number) => {
    for (let i = 0; i < 100; i++) await (person % 2 ? oldVersion : newVersion)(ids[(i * 7 + person) % ids.length]!, `502 555 ${person}${100 + i}`);
  };
  await Promise.all([0, 1, 2, 3, 4, 5].map(write));
  expect(await different()).toBe(0);
  report("phones", "600 changes to the same 5 customers, half of them by each version: column and table are the same afterwards");
});
