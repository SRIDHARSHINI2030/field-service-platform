// A finished job always has a draft invoice, right to the cent.

import { afterAll, beforeAll, expect, inject, test } from "vitest";
import { as, newDatabase } from "./fixture.ts";
import { jobs, type Line } from "./jobs.ts";
import { report } from "./report.ts";

let db: Awaited<ReturnType<typeof newDatabase>>;
let office: ReturnType<typeof jobs>;

beforeAll(async () => {
  db = await newDatabase(inject("adminUrl"), inject("webUrl"), "invoice");
  office = jobs(db);
});
afterAll(() => db?.close());

async function startedJob(branch: number) {
  const job = await office.booked(branch);
  await office.start(branch, job);
  return job;
}

const compare = (what: string, total: number, byHand: number) => report("invoice", `${what}: total ${(total / 100).toFixed(2)}, by hand ${(byHand / 100).toFixed(2)}`);

// Worked out by hand. Labor is minutes / 60 x the hourly rate, rounded to the cent. Tax is taken on the
// sum of labor and parts and rounded to the cent, half a cent upwards.
test.each([
  // 120 min at 110.00 = 220.00, part 48.00, sum 268.00, 6 % = 16.08
  { branch: 1, minutes: 120, parts: [[1, 1]], labor: 22000, subtotal: 26800, tax: 1608, total: 28408 },
  // 95 min at 110.00 = 174.1667, so 174.17. 6 % = 10.4502
  { branch: 1, minutes: 95, parts: [], labor: 17417, subtotal: 17417, tax: 1045, total: 18462 },
  // 13 min at 110.00 = 23.8333, so 23.83. Part 18.50, sum 42.33. 6 % = 2.5398
  { branch: 1, minutes: 13, parts: [[2, 1]], labor: 2383, subtotal: 4233, tax: 254, total: 4487 },
  // 1 min at 115.00 = 1.9167, so 1.92. 7 % = 0.1344
  { branch: 2, minutes: 1, parts: [], labor: 192, subtotal: 192, tax: 13, total: 205 },
  // 75 min at 115.00 = 143.75, part 67.00, sum 210.75. 7 % = 14.7525
  { branch: 2, minutes: 75, parts: [[4, 1]], labor: 14375, subtotal: 21075, tax: 1475, total: 22550 },
  // 7 min at 115.00 = 13.4167, so 13.42. Part 39.00, sum 52.42. 7 % = 3.6694
  { branch: 2, minutes: 7, parts: [[8, 1]], labor: 1342, subtotal: 5242, tax: 367, total: 5609 },
  // 37 min at 105.00 = 64.75, 2 x 18.50 = 37.00, sum 101.75. 6 % = 6.105, half a cent goes up
  { branch: 3, minutes: 37, parts: [[2, 2]], labor: 6475, subtotal: 10175, tax: 611, total: 10786 },
  // 52 min at 105.00 = 91.00, 2 x 18.50 + 24.50 = 61.50, sum 152.50. 6 % = 9.15
  { branch: 3, minutes: 52, parts: [[2, 2], [3, 1]], labor: 9100, subtotal: 15250, tax: 915, total: 16165 },
  // 11 min at 105.00 = 19.25. 6 % = 1.155, half a cent goes up
  { branch: 3, minutes: 11, parts: [], labor: 1925, subtotal: 1925, tax: 116, total: 2041 },
  // 24 h at 100.00 = 2400.00, 385.00 + 2 x 245.00 = 875.00, sum 3275.00. 7 % = 229.25
  { branch: 4, minutes: 1440, parts: [[5, 1], [10, 2]], labor: 240000, subtotal: 327500, tax: 22925, total: 350425 },
  // 35 min at 100.00 = 58.3333, so 58.33. Part 79.00, sum 137.33. 7 % = 9.6131
  { branch: 4, minutes: 35, parts: [[6, 1]], labor: 5833, subtotal: 13733, tax: 961, total: 14694 },
  // 100 min at 100.00 = 166.6667, so 166.67. 98.00 + 48.00 = 146.00, sum 312.67. 7 % = 21.8869
  { branch: 4, minutes: 100, parts: [[9, 1], [1, 1]], labor: 16667, subtotal: 31267, tax: 2189, total: 33456 },
  // 50 min at 98.00 = 81.6667, so 81.67. 189.00 + 3 x 24.50 = 262.50, sum 344.17. 6 % = 20.6502
  { branch: 5, minutes: 50, parts: [[7, 1], [3, 3]], labor: 8167, subtotal: 34417, tax: 2065, total: 36482 },
  // 65 min at 98.00 = 106.1667, so 106.17. 6 % = 6.3702
  { branch: 5, minutes: 65, parts: [], labor: 10617, subtotal: 10617, tax: 637, total: 11254 },
  // 440 min at 98.00 = 718.6667, so 718.67. 189.00 + 4 x 18.50 = 263.00, sum 981.67. 6 % = 58.9002
  { branch: 5, minutes: 440, parts: [[7, 1], [2, 4]], labor: 71867, subtotal: 98167, tax: 5890, total: 104057 },
] as { branch: number; minutes: number; parts: [number, number][]; labor: number; subtotal: number; tax: number; total: number }[])(
  "$minutes minutes in branch $branch come to $total cents",
  async ({ branch, minutes, parts, labor, ...expected }) => {
    const job = await startedJob(branch);
    await office.finish(branch, job, minutes, parts);
    const invoice = await office.invoiceOf(job);
    expect(invoice).toMatchObject({ status: "draft", quoteId: null, ...expected, lines: expected.subtotal });
    const first = await db.admin.query("select amount_cents as labor from invoice_line where invoice_id = $1 and position = 1", [invoice.id]);
    expect(first.rows[0].labor).toBe(labor);
    compare(`Branch ${branch}, ${minutes} min, ${parts.length} parts`, invoice.total, expected.total);
  },
);

test.each([
  // 385.00 + 3 h at 110.00 = 330.00 + 24.50 = 739.50. 6 % = 44.37
  { branch: 1, lines: [["part", "Blower motor", 1, 38500], ["labor", 180, 11000], ["part", "Run capacitor", 1, 2450]], subtotal: 73950, tax: 4437, total: 78387 },
  // 4850.00 + 7 h at 115.00 = 805.00 + 189.00 = 5844.00. 7 % = 409.08
  { branch: 2, lines: [["other", "Gas furnace, 80,000 BTU", 1, 485000], ["labor", 420, 11500], ["part", "Thermostat, wireless", 1, 18900]], subtotal: 584400, tax: 40908, total: 625308 },
  // 17 x 12.35 = 209.95, 50 min at 95.00 = 79.1667, so 79.17. Sum 289.12. 7 % = 20.2384
  { branch: 4, lines: [["other", "New duct, per foot", 17, 1235], ["labor", 50, 9500]], subtotal: 28912, tax: 2024, total: 30936 },
  // 3 x 0.75 = 2.25, 20 min at 98.00 = 32.6667, so 32.67. Sum 34.92. 6 % = 2.0952
  { branch: 5, lines: [["other", "Seal", 3, 75], ["labor", 20, 9800]], subtotal: 3492, tax: 210, total: 3702 },
] as { branch: number; lines: Line[]; subtotal: number; tax: number; total: number }[])(
  "an accepted quote in branch $branch is billed with $total cents",
  async ({ branch, lines, ...expected }) => {
    const job = await office.booked(branch);
    const quote = await office.draftQuote(branch, job, lines);
    await office.sendQuote(branch, quote);
    await office.answer(branch, quote, true);
    await office.start(branch, job);
    await office.finish(branch, job, 33, [[1, 1]]);
    const invoice = await office.invoiceOf(job);
    expect(invoice).toMatchObject({ status: "draft", quoteId: quote, ...expected, lines: expected.subtotal });
    compare(`Branch ${branch}, accepted quote with ${lines.length} lines`, invoice.total, expected.total);
  },
);

test("a wrong invoice is canceled and corrected, and the old one stays as it was", async () => {
  // The technician typed 10 h instead of 1 h.
  const job = await startedJob(3);
  await office.finish(3, job, 600, [[4, 1]]);
  const wrong = await office.invoiceOf(job);
  await office.sendInvoice(3, wrong.id);
  await as(db.web, office.key("dispatcher.a3"), (client) => client.query("select app.replace_invoice($1)", [wrong.id]));

  const draft = await office.invoiceOf(job);
  expect(draft).toMatchObject({ status: "draft", total: wrong.total, lines: wrong.lines });
  await as(db.web, office.key("dispatcher.a3"), async (client) => {
    await client.query("delete from invoice_line where invoice_id = $1", [draft.id]);
    await office.addLines(client, "invoice", 3, draft.id, [["labor", 60, 10500], ["part", "Hot surface igniter", 1, 6700]]);
  });
  // 1 h at 105.00, part 67.00, sum 172.00. 6 % = 10.32
  const right = await office.invoiceOf(job);
  expect(right).toMatchObject({ subtotal: 17200, tax: 1032, total: 18232, lines: 17200 });
  compare("Branch 3, corrected invoice", right.total, 18232);
  const { rows } = await db.admin.query("select status, total_cents as total, (select replaces from invoice where id = $2) = id as linked from invoice where id = $1", [wrong.id, draft.id]);
  expect(rows).toEqual([{ status: "void", total: wrong.total, linked: true }]);
});

test("an invoice over nothing is settled when it is sent", async () => {
  const job = await startedJob(1);
  await office.finish(1, job, 60);
  const { id } = await office.invoiceOf(job);
  await as(db.web, office.key("dispatcher.a1"), async (client) => {
    await client.query("delete from invoice_line where invoice_id = $1", [id]);
    await office.addLines(client, "invoice", 1, id, [["other", "Repair under warranty", 1, 0]]);
  });
  await office.sendInvoice(1, id);
  expect(await office.invoiceOf(job)).toMatchObject({ status: "paid", total: 0 });
});

test("finishing twice makes one invoice", async () => {
  const job = await startedJob(1);
  await office.finish(1, job, 60);
  await expect(office.finish(1, job, 60)).rejects.toMatchObject({ code: "FS001" });
  const { rows } = await db.admin.query("select count(*) as n from invoice where job_id = $1", [job]);
  expect(rows[0].n).toBe(1);
});

test("a job cannot be finished without notes, without being started, or by someone else", async () => {
  const job = await startedJob(1);
  await expect(office.finish(1, job, 60, [], "")).rejects.toMatchObject({ code: "23514" });
  expect(await office.finish(2, job, 60)).toBe(0);
  await expect(office.finish(1, await office.booked(1), 60)).rejects.toMatchObject({ code: expect.stringMatching(/FS001|23514/) });
});

test("a technician cannot set a price or add a part after the job is finished", async () => {
  const job = await startedJob(1);
  const cheap = as(db.web, office.key("technician.a1"), (client) =>
    client.query("insert into job_part (branch_id, job_id, part_id, quantity, price_cents) values (1, $1, 5, 1, 1)", [job]));
  await expect(cheap).rejects.toMatchObject({ code: "42501" });
  await office.finish(1, job, 60);
  await expect(office.finish(1, job, 60, [[5, 1]])).rejects.toMatchObject({ code: "42501" });
});

test("no finished job is without an invoice", async () => {
  const { rows } = await db.admin.query(
    "select count(*) as finished, count(*) filter (where i.id is null) as missing from job j left join invoice i on i.job_id = j.id and i.status <> 'void' where j.status = 'finished'");
  expect(rows[0].finished).toBeGreaterThan(0);
  expect(rows[0].missing).toBe(0);
  report("invoice", `Finished jobs ${rows[0].finished}, without an invoice ${rows[0].missing}`);
});
