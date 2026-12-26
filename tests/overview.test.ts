// The owner's figures at the edges: midnight in two time zones, just late or not yet, canceled invoices.
// The sums over all data are compared in data/check_overview.py.

import pg from "pg";
import { afterAll, beforeAll, expect, inject, test } from "vitest";
import { loadOverview, type Overview } from "../src/server/overview.ts";
import { as, newDatabase } from "./fixture.ts";
import { jobs } from "./jobs.ts";
import { report } from "./report.ts";

// As in src/server/database.ts: a calendar day has no time zone and stays text.
pg.types.setTypeParser(pg.types.builtins.DATE, (value) => value);

let db: Awaited<ReturnType<typeof newDatabase>>;
let office: ReturnType<typeof jobs>;
let number = 90_000;

beforeAll(async () => {
  db = await newDatabase(inject("adminUrl"), inject("webUrl"), "overview");
  office = jobs(db);
});
afterAll(() => db?.close());

const look = (at: string, month?: string, who = "olive.owner") => as(db.web, office.key(who), (client) => loadOverview(client, { at: new Date(at), month }));
const branch = (view: Overview, id: number) => view.branches.find((row) => row.id === id)!;

/** An invoice as it stands in the database after it was sent, over 100.00 plus this many cents. */
async function invoice(branchId: number, sentAt: string, cents: number, status = "sent") {
  number += 1;
  await db.admin.query(
    `insert into invoice (branch_id, number, job_id, customer_id, status, tax_rate, subtotal_cents, tax_cents, total_cents, sent_at)
     select $1, $2, id, customer_id, $3, 0, $4, 0, $4, $5 from job where id = $6`,
    [branchId, number, status, 10_000 + cents, sentAt, await office.booked(branchId)],
  );
}

test("a month begins and ends at midnight of each branch", async () => {
  // Louisville is on Eastern time, Nashville one hour behind.
  await invoice(1, "2031-01-01T04:59:59Z", 1); // December 31, 11:59:59 PM in Louisville
  await invoice(1, "2031-01-01T05:00:00Z", 2); // January 1, 12:00 AM
  await invoice(2, "2031-01-01T05:30:00Z", 4); // still December 31, 11:30 PM in Nashville
  await invoice(2, "2031-01-01T06:00:00Z", 8); // January 1, 12:00 AM
  await invoice(1, "2031-02-01T04:59:59Z", 16, "paid"); // January 31, 11:59:59 PM
  await invoice(1, "2031-02-01T05:00:00Z", 32); // February 1
  await invoice(1, "2031-01-20T17:00:00Z", 64, "void"); // canceled, counts nowhere
  await invoice(1, "2031-01-20T17:00:00Z", 128, "draft"); // not sent yet

  const january = await look("2031-02-10T17:00:00Z", "2031-01-01");
  expect(branch(january, 1)).toMatchObject({ billed: 20_018, bills: 2 });
  expect(branch(january, 2)).toMatchObject({ billed: 10_008, bills: 1 });
  expect(january.total).toMatchObject({ billed: 30_026, bills: 3 });
  const december = await look("2031-02-10T17:00:00Z", "2030-12-01");
  expect([branch(december, 1).billed, branch(december, 2).billed]).toEqual([10_001, 10_004]);
  // Without a month, it is the one the head office in Louisville is in.
  expect((await look("2031-02-01T04:30:00Z")).month).toBe("2031-01-01");
  expect((await look("2031-02-01T05:30:00Z")).month).toBe("2031-02-01");
  report("overview", "Months at midnight in two time zones, canceled and unsent invoices: 8 invoices, all counted where they belong");
});

test("an unpaid invoice is old from the 31st day on", async () => {
  await invoice(4, "2031-03-01T05:59:59Z", 1); // February 28, 11:59:59 PM in Evansville
  await invoice(4, "2031-03-01T06:00:00Z", 2); // March 1
  await invoice(4, "2031-03-01T06:00:00Z", 4, "paid");
  // March 30 is 30 days after February 28, and the clocks went forward in between.
  expect(branch(await look("2031-03-31T04:59:59Z"), 4)).toMatchObject({ unpaid: 20_003, unpaidBills: 2, old: 0, oldBills: 0 });
  expect(branch(await look("2031-03-31T05:00:00Z"), 4)).toMatchObject({ unpaid: 20_003, old: 10_001, oldBills: 1 });
  expect(branch(await look("2031-04-01T05:00:00Z"), 4)).toMatchObject({ unpaid: 20_003, old: 20_003, oldBills: 2 });
});

test("a job is late 15 minutes after its time, or when it runs past its end", async () => {
  // The bookings of this helper are two hours long, from 12:00 to 14:00 UTC.
  const job = await office.booked(5);
  const { rows } = await db.admin.query("select to_char(starts_at at time zone 'UTC', 'YYYY-MM-DD') as day from booking where job_id = $1", [job]);
  const at = (time: string) => `${rows[0].day}T${time}Z`;
  const late = async (time: string) => {
    const view = await look(at(time));
    return view.lateJobs.some((row) => row.id === job) || (view.total.late > view.lateJobs.length ? undefined : false);
  };
  // What other tests left behind is out of the way.
  await db.admin.query("update job set status = 'canceled' where id <> $1 and status in ('requested', 'booked')", [job]);
  expect(await late("12:15:00")).toBe(false);
  expect(await late("12:15:01")).toBe(true);
  expect((await look(at("12:15:01"))).lateJobs[0]).toMatchObject({ id: job, branch: "Bowling Green", technician: "Technician A5", started: false, time: "06:00" });
  expect(branch(await look(at("12:30:00")), 5)).toMatchObject({ jobs: 1, late: 1 });
  await office.start(5, job);
  expect(await late("13:59:00")).toBe(false);
  expect(await late("14:00:01")).toBe(true);
  expect((await look(at("14:00:01"))).lateJobs[0]).toMatchObject({ started: true, time: "08:00" });
  await office.finish(5, job, 130);
  expect(await late("20:00:00")).toBe(false);
});

test("only the owner gets figures of all branches out of it", async () => {
  await invoice(1, "2031-05-05T17:00:00Z", 0);
  await invoice(2, "2031-05-05T17:00:00Z", 0);
  expect((await look("2031-05-06T17:00:00Z")).total.billed).toBe(20_000);
  // The page is closed to everyone else. Even without that, the row rules would leave them only their own.
  const dispatcher = await look("2031-05-06T17:00:00Z", undefined, "dispatcher.a1");
  expect(dispatcher.branches.map((row) => row.id)).toEqual([1]);
  expect(dispatcher.total.billed).toBe(10_000);
  await expect(look("2031-05-06T17:00:00Z", undefined, "technician.a1")).rejects.toMatchObject({ code: "42501" } satisfies Partial<pg.DatabaseError>);
});
