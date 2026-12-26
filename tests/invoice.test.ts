// A finished job always has a draft invoice, right to the cent.

import { afterAll, beforeAll, expect, inject, test } from "vitest";
import { as, newDatabase } from "./fixture.ts";
import { report } from "./report.ts";

let db: Awaited<ReturnType<typeof newDatabase>>;
let day = 0;

beforeAll(async () => {
  db = await newDatabase(inject("adminUrl"), inject("webUrl"), "invoice");
});
afterAll(() => db?.close());

/** A started job for technician A of the branch, on a day of its own. */
async function startedJob(branch: number) {
  day += 1;
  const { rows } = await db.admin.query(
    "insert into job (branch_id, customer_id, kind_id) select $1, min(id), 1 from customer where branch_id = $1 returning id",
    [branch],
  );
  const id = rows[0].id as number;
  await db.admin.query(
    `insert into booking (branch_id, job_id, technician_id, starts_at, ends_at)
     select $1, $2, min(id), timestamptz '2031-01-01 12:00Z' + $3 * interval '1 day', timestamptz '2031-01-01 14:00Z' + $3 * interval '1 day'
     from technician where branch_id = $1`,
    [branch, id, day],
  );
  await as(db.web, technician(branch), (client) => client.query("update job set status = 'started', started_at = now() where id = $1", [id]));
  return id;
}

const technician = (branch: number) => db.people.find((p) => p.email === `technician.a${branch}@example.com`)!.key;

const finish = (branch: number, job: number, minutes: number, notes = "Done", parts: [part: number, quantity: number][] = []) =>
  as(db.web, technician(branch), async (client) => {
    for (const [part, quantity] of parts) {
      await client.query("insert into job_part (branch_id, job_id, part_id, quantity) values ($1, $2, $3, $4)", [branch, job, part, quantity]);
    }
    const { rowCount } = await client.query(
      "update job set status = 'finished', finished_at = now(), worked_minutes = $2, work_notes = $3 where id = $1",
      [job, minutes, notes],
    );
    return rowCount;
  });

// Worked out by hand. Labor is minutes / 60 x the hourly rate, rounded to the cent. Tax is taken on the
// sum of labor and parts and rounded to the cent, half a cent upwards.
test.each([
  // 120 min at 110.00 = 220.00, part 48.00, sum 268.00, 6 % = 16.08
  { branch: 1, minutes: 120, parts: [[1, 1]], labor: 22000, subtotal: 26800, tax: 1608, total: 28408 },
  // 95 min at 110.00 = 174.1667, so 174.17. 6 % = 10.4502
  { branch: 1, minutes: 95, parts: [], labor: 17417, subtotal: 17417, tax: 1045, total: 18462 },
  // 1 min at 115.00 = 1.9167, so 1.92. 7 % = 0.1344
  { branch: 2, minutes: 1, parts: [], labor: 192, subtotal: 192, tax: 13, total: 205 },
  // 37 min at 105.00 = 64.75, 2 x 18.50 = 37.00, sum 101.75. 6 % = 6.105, half a cent goes up
  { branch: 3, minutes: 37, parts: [[2, 2]], labor: 6475, subtotal: 10175, tax: 611, total: 10786 },
  // 24 h at 100.00 = 2400.00, 385.00 + 2 x 245.00 = 875.00, sum 3275.00. 7 % = 229.25
  { branch: 4, minutes: 1440, parts: [[5, 1], [10, 2]], labor: 240000, subtotal: 327500, tax: 22925, total: 350425 },
  // 50 min at 98.00 = 81.6667, so 81.67. 189.00 + 3 x 24.50 = 262.50, sum 344.17. 6 % = 20.6502
  { branch: 5, minutes: 50, parts: [[7, 1], [3, 3]], labor: 8167, subtotal: 34417, tax: 2065, total: 36482 },
] as { branch: number; minutes: number; parts: [number, number][]; labor: number; subtotal: number; tax: number; total: number }[])(
  "$minutes minutes in branch $branch come to $total cents",
  async ({ branch, minutes, parts, ...expected }) => {
    const job = await startedJob(branch);
    await finish(branch, job, minutes, "Done", parts);
    const { rows } = await db.admin.query(
      `select i.status, i.subtotal_cents as subtotal, i.tax_cents as tax, i.total_cents as total,
              (select amount_cents from invoice_line where invoice_id = i.id and position = 1) as labor,
              (select sum(amount_cents) from invoice_line where invoice_id = i.id) as lines
       from invoice i where job_id = $1`,
      [job],
    );
    expect(rows).toEqual([{ status: "draft", ...expected, lines: expected.subtotal }]);
    report("invoice", `Branch ${branch}, ${minutes} min, ${parts.length} parts: total ${(rows[0].total / 100).toFixed(2)}, by hand ${(expected.total / 100).toFixed(2)}`);
  },
);

test("finishing twice makes one invoice", async () => {
  const job = await startedJob(1);
  await finish(1, job, 60);
  await expect(finish(1, job, 60)).rejects.toMatchObject({ code: "FS001" });
  const { rows } = await db.admin.query("select count(*) as n from invoice where job_id = $1", [job]);
  expect(rows[0].n).toBe(1);
});

test("a job cannot be finished without notes, without being started, or by someone else", async () => {
  const job = await startedJob(1);
  await expect(finish(1, job, 60, "")).rejects.toMatchObject({ code: "23514" });
  expect(await finish(2, job, 60)).toBe(0);
  const { rows } = await db.admin.query("select j.id from job j join booking b on b.job_id = j.id join technician t on t.id = b.technician_id where j.status = 'booked' and t.name = 'Technician A1'");
  await expect(finish(1, rows[0].id, 60)).rejects.toMatchObject({ code: expect.stringMatching(/FS001|23514/) });
});

test("a technician cannot set a price or add a part after the job is finished", async () => {
  const job = await startedJob(1);
  const cheap = as(db.web, technician(1), (client) =>
    client.query("insert into job_part (branch_id, job_id, part_id, quantity, price_cents) values (1, $1, 5, 1, 1)", [job]));
  await expect(cheap).rejects.toMatchObject({ code: "42501" });
  await finish(1, job, 60);
  await expect(finish(1, job, 60, "Done", [[5, 1]])).rejects.toMatchObject({ code: "42501" });
});

test("no finished job is without an invoice", async () => {
  const { rows } = await db.admin.query(
    "select count(*) as finished, count(*) filter (where i.id is null) as missing from job j left join invoice i on i.job_id = j.id where j.status = 'finished'");
  expect(rows[0].finished).toBeGreaterThan(0);
  expect(rows[0].missing).toBe(0);
  report("invoice", `Finished jobs ${rows[0].finished}, without an invoice ${rows[0].missing}`);
});
