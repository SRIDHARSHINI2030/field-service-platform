// A sent quote never changes. A correction is a new version, and the customer can only accept the last one.

import { afterAll, beforeAll, expect, inject, test } from "vitest";
import { as, newDatabase } from "./fixture.ts";
import { jobs, type Line } from "./jobs.ts";
import { together } from "./race.ts";
import { report } from "./report.ts";

let db: Awaited<ReturnType<typeof newDatabase>>;
let office: ReturnType<typeof jobs>;

const MOTOR: Line[] = [["part", "Blower motor", 1, 38500], ["labor", 180, 11000], ["part", "Run capacitor", 1, 2450]];
const LESS: Line[] = [["part", "Blower motor", 1, 38500], ["labor", 150, 11000]];

beforeAll(async () => {
  db = await newDatabase(inject("adminUrl"), inject("webUrl"), "quote");
  office = jobs(db);
});
afterAll(() => db?.close());

const states = async (job: number) => (await db.admin.query("select version || ' ' || status as state from quote where job_id = $1 order by version", [job])).rows.map((row) => row.state);

test("the quote from the brief comes to $783.87", async () => {
  const quote = await office.draftQuote(1, await office.booked(1), MOTOR);
  const { rows } = await db.admin.query("select subtotal_cents, tax_cents, total_cents from quote where id = $1", [quote]);
  // 385.00 + 3 h at 110.00 = 330.00 + 24.50 = 739.50. 6 % = 44.37
  expect(rows[0]).toEqual({ subtotal_cents: 73950, tax_cents: 4437, total_cents: 78387 });
});

test("nobody can change a sent quote or invoice, not even the account that owns the tables", async () => {
  const job = await office.booked(1);
  const quote = await office.draftQuote(1, job, MOTOR);
  await office.sendQuote(1, quote);
  await office.answer(1, quote, true);
  await office.start(1, job);
  await office.finish(1, job, 60);
  const invoice = (await office.invoiceOf(job)).id;
  await office.sendInvoice(1, invoice);

  let tried = 0;
  for (const [table, id] of [["quote", quote], ["invoice", invoice]] as const) {
    const { rows: columns } = await db.admin.query(
      "select column_name as name, data_type as type from information_schema.columns where table_name = $1 and is_identity = 'NO' and column_name not in ('status', 'opened_at', 'answered_at', 'paid_at')", [table]);
    expect(columns.length).toBeGreaterThan(10);
    for (const { name, type } of columns) {
      const other = type === "text" ? `${name} || 'x'` : type.startsWith("timestamp") ? "now() + interval '1 day'" : type === "date" ? `${name} + 1` : `coalesce(${name}, 0) + 1`;
      await expect(db.admin.query(`update ${table} set ${name} = ${other} where id = $1`, [id]), `${table}.${name}`).rejects.toMatchObject({ code: "FS005" });
      tried += 1;
    }
    for (const sql of [
      `delete from ${table} where id = $1`,
      `delete from ${table}_line where ${table}_id = $1`,
      `update ${table}_line set price_cents = 1 where ${table}_id = $1`,
      `insert into ${table}_line (branch_id, ${table}_id, position, kind, what, units, price_cents) values (1, $1, 9, 'other', 'More', 1, 100)`,
    ]) {
      await expect(db.admin.query(sql, [id]), sql).rejects.toMatchObject({ code: "FS005" });
      tried += 1;
    }
  }
  report("quote", `Attempts to change a sent quote or invoice, one for each column and for the lines: ${tried}, refused ${tried}`);
});

test("a new version replaces the sent one, and only the last one can be accepted", async () => {
  const job = await office.booked(1);
  const first = await office.draftQuote(1, job, MOTOR);
  await expect(office.answer(1, first, true)).rejects.toMatchObject({ code: "FS004" });
  await office.sendQuote(1, first);
  const second = await office.draftQuote(1, job, LESS);
  expect(await states(job)).toEqual(["1 sent", "2 draft"]);
  await office.sendQuote(1, second);
  expect(await states(job)).toEqual(["1 replaced", "2 sent"]);
  await expect(office.answer(1, first, true)).rejects.toMatchObject({ code: "FS004" });
  await office.answer(1, second, true);
  await expect(office.answer(1, second, false)).rejects.toMatchObject({ code: "FS004" });

  // The customer keeps what was agreed until they accept something else.
  const third = await office.draftQuote(1, job, MOTOR);
  await office.sendQuote(1, third);
  expect(await states(job)).toEqual(["1 replaced", "2 accepted", "3 sent"]);
  await office.answer(1, third, false);
  expect(await states(job)).toEqual(["1 replaced", "2 accepted", "3 declined"]);

  const lines = await db.admin.query("select count(*) as n from quote_line where quote_id = $1", [first]);
  expect(lines.rows[0].n).toBe(MOTOR.length);
  const { rows } = await db.admin.query("select what from job_event where job_id = $1 and what like 'quote%' order by id", [job]);
  expect(rows.map((row) => row.what)).toEqual(["quote sent", "quote sent", "quote accepted", "quote sent", "quote declined"]);
});

test("the invoice takes the accepted quote as it is, whatever the work took", async () => {
  const job = await office.booked(4);
  const quote = await office.draftQuote(4, job, MOTOR);
  await office.sendQuote(4, quote);
  await office.answer(4, quote, true);
  await db.admin.query("update branch set tax_rate = 0.09, labor_cents_per_hour = 20000 where id = 4");
  await office.start(4, job);
  await office.finish(4, job, 400, [[10, 1]]);
  await db.admin.query("update branch set tax_rate = 0.07, labor_cents_per_hour = 10000 where id = 4");
  // 739.50 at 7 % = 51.765, half a cent goes up
  expect(await office.invoiceOf(job)).toMatchObject({ quoteId: quote, subtotal: 73950, tax: 5177, total: 79127, lines: 73950 });
});

test("a customer sees no draft and nothing of anyone else, and cannot answer for them", async () => {
  const job = await office.booked(1);
  const quote = await office.draftQuote(1, job, MOTOR);
  const seen = (name: string) => as(db.web, office.key(name), async (client) => (await client.query("select id from quote where id = $1", [quote])).rowCount);
  expect(await seen("customer.a1")).toBe(0);
  await expect(as(db.web, office.key("dispatcher.a2"), (client) => client.query("select app.send_quote($1, 0)", [quote]))).rejects.toMatchObject({ code: "FS004" });
  await office.sendQuote(1, quote);
  expect(await seen("customer.a1")).toBe(1);
  for (const name of ["customer.b1", "customer.a2", "dispatcher.a2", "technician.a1"]) expect(await seen(name), name).toBe(0);
  for (const name of ["customer.b1", "customer.a2"]) {
    await expect(as(db.web, office.key(name), (client) => client.query("select app.answer_quote($1, true)", [quote]))).rejects.toMatchObject({ code: "FS004" });
  }
  await expect(as(db.web, office.key("dispatcher.a1"), (client) => client.query("select app.answer_quote($1, true)", [quote]))).rejects.toMatchObject({ code: "42501" });
  await expect(as(db.web, office.key("customer.a1"), (client) => client.query("update quote set status = 'accepted' where id = $1", [quote]))).rejects.toMatchObject({ code: "42501" });
  expect(await states(job)).toEqual(["1 sent"]);
});

test("the technician sees what was agreed, without the prices", async () => {
  const job = await office.booked(1);
  const quote = await office.draftQuote(1, job, MOTOR);
  await office.sendQuote(1, quote);
  await office.answer(1, quote, true);
  const look = (sql: string) => as(db.web, office.key("technician.a1"), async (client) => (await client.query(sql, [quote])).rows);
  expect(await look("select what, units from quote_line where quote_id = $1 order by position")).toEqual([{ what: "Blower motor", units: 1 }, { what: "Labor", units: 180 }, { what: "Run capacitor", units: 1 }]);
  await expect(look("select price_cents from quote_line where quote_id = $1")).rejects.toMatchObject({ code: "42501" });
  await expect(look("select total_cents from quote where id = $1")).rejects.toMatchObject({ code: "42501" });
});

test("a draft that a colleague has changed is not sent by mistake", async () => {
  const quote = await office.draftQuote(1, await office.booked(1), MOTOR);
  await as(db.web, office.key("dispatcher.b1"), (client) => client.query("update quote set edits = edits + 1 where id = $1", [quote]));
  await expect(office.sendQuote(1, quote)).rejects.toMatchObject({ code: "FS004" });
});

test("a canceled job takes its open quote back, and a finished job takes no new one", async () => {
  const job = await office.booked(1);
  const quote = await office.draftQuote(1, job, MOTOR);
  await office.sendQuote(1, quote);
  await as(db.web, office.key("dispatcher.a1"), (client) => client.query("update job set status = 'canceled' where id = $1", [job]));
  expect(await states(job)).toEqual(["1 withdrawn"]);
  await expect(office.answer(1, quote, true)).rejects.toMatchObject({ code: "FS004" });

  const done = await office.booked(1);
  await office.start(1, done);
  await office.finish(1, done, 60);
  await expect(office.draftQuote(1, done, MOTOR)).rejects.toMatchObject({ code: "FS004" });
});

const ROUNDS = 200;

test("the customer accepts version 1 while the office sends version 2", async () => {
  const count = { accepted: 0, late: 0 };
  for (let round = 0; round < ROUNDS; round++) {
    const job = await office.booked(1);
    const first = await office.draftQuote(1, job, MOTOR);
    await office.sendQuote(1, first);
    const second = await office.draftQuote(1, job, LESS);
    const [accept, send] = await together(db.web, [
      { key: office.key("customer.a1"), act: async (client) => ((await client.query("select app.answer_quote($1, true)", [first])), true) },
      { key: office.key("dispatcher.a1"), act: async (client) => ((await client.query("select app.send_quote($1, 0)", [second])), true) },
    ], round);
    expect(send!.ok).toBe(true);
    if (accept!.ok) expect(await states(job)).toEqual(["1 accepted", "2 sent"]);
    else {
      expect(accept!.code).toBe("FS004");
      expect(await states(job)).toEqual(["1 replaced", "2 sent"]);
    }
    count[accept!.ok ? "accepted" : "late"] += 1;
  }
  expect(count.accepted).toBeGreaterThan(0);
  expect(count.late).toBeGreaterThan(0);
  report("quote", `Customer accepts version 1 while the office sends version 2, ${ROUNDS} rounds: accepted in time ${count.accepted}, told that it was replaced ${count.late}, anything else 0`);
}, 60_000);

test("the customer accepts while the technician finishes the job", async () => {
  const count = { quote: 0, work: 0 };
  for (let round = 0; round < ROUNDS; round++) {
    const job = await office.booked(1);
    const quote = await office.draftQuote(1, job, MOTOR);
    await office.sendQuote(1, quote);
    await office.start(1, job);
    const [accept, finish] = await together(db.web, [
      { key: office.key("customer.a1"), act: async (client) => ((await client.query("select app.answer_quote($1, true)", [quote])), true) },
      { key: office.key("technician.a1"), act: async (client) => (await client.query("update job set status = 'finished', finished_at = now(), worked_minutes = 60, work_notes = 'Done' where id = $1", [job])).rowCount === 1 },
    ], round);
    expect(finish!.ok).toBe(true);
    const invoice = await office.invoiceOf(job);
    // One hour at 110.00 and 6 % is 116.60. The quote is over 783.87.
    expect(invoice.total).toBe(accept!.ok ? 78387 : 11660);
    expect(await states(job)).toEqual([accept!.ok ? "1 accepted" : "1 withdrawn"]);
    count[accept!.ok ? "quote" : "work"] += 1;
  }
  expect(count.quote).toBeGreaterThan(0);
  expect(count.work).toBeGreaterThan(0);
  report("quote", `Customer accepts while the technician finishes, ${ROUNDS} rounds: invoice over the quote ${count.quote}, over the work done ${count.work}, accepted but billed otherwise 0`);
}, 60_000);

test("one dispatcher sends a draft while another one is changing it", async () => {
  const count = { sent: 0, changed: 0 };
  for (let round = 0; round < ROUNDS; round++) {
    const job = await office.booked(1);
    const quote = await office.draftQuote(1, job, MOTOR);
    const [change, send] = await together(db.web, [
      {
        key: office.key("dispatcher.b1"),
        act: async (client) => {
          const { rowCount } = await client.query("update quote set edits = edits + 1 where id = $1 and status = 'draft' and edits = 0", [quote]);
          if (!rowCount) return false;
          await client.query("delete from quote_line where quote_id = $1", [quote]);
          await office.addLines(client, "quote", 1, quote, LESS);
          return true;
        },
      },
      { key: office.key("dispatcher.a1"), act: async (client) => ((await client.query("select app.send_quote($1, 0)", [quote])), true) },
    ], round);
    expect([change!.ok, send!.ok].filter(Boolean)).toHaveLength(1);
    const { rows } = await db.admin.query("select status, total_cents as total from quote where id = $1", [quote]);
    // 385.00 + 2.5 h at 110.00 = 660.00. 6 % = 39.60
    expect(rows[0]).toEqual(send!.ok ? { status: "sent", total: 78387 } : { status: "draft", total: 69960 });
    count[send!.ok ? "sent" : "changed"] += 1;
  }
  report("quote", `One dispatcher sends a draft while another changes it, ${ROUNDS} rounds: sent as seen ${count.sent}, changed and not sent ${count.changed}, sent with other lines 0`);
}, 60_000);
