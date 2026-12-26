// Moving, taking back and canceling a booking, and what happens when two people do it at once.

import { afterAll, beforeAll, expect, inject, test } from "vitest";
import { moveBooking, saveBooking } from "../src/server/booking.ts";
import { as, newDatabase } from "./fixture.ts";
import { together } from "./race.ts";
import { report } from "./report.ts";

const ROUNDS = 300;
let db: Awaited<ReturnType<typeof newDatabase>>;
let first: number;
let second: number;
const key = (name: string) => db.people.find((person) => person.email === `${name}@example.com`)!.key;
const dayOf = (round: number) => new Date(Date.UTC(2030, 0, 1 + round)).toISOString().slice(0, 10);

beforeAll(async () => {
  db = await newDatabase(inject("adminUrl"), inject("webUrl"), "moving");
  const { rows } = await db.admin.query("select id from technician where branch_id = 1 order by id");
  [first, second] = rows.map((row) => row.id) as [number, number];
});
afterAll(() => db?.close());

/** A job in Louisville, booked at 10:00 for this technician. */
async function booked(technicianId: number, day: string, time = "10:00") {
  const { rows } = await db.admin.query("insert into job (branch_id, customer_id, kind_id) select 1, min(id), 1 from customer where branch_id = 1 returning id");
  const id = rows[0].id as number;
  await as(db.web, key("dispatcher.a1"), (client) => saveBooking(client, id, { technicianId, day, time }));
  return id;
}
const now = async (job: number) =>
  (await db.admin.query("select j.status, k.technician_id, k.version from job j left join booking k on k.job_id = j.id and k.state = 'active' where j.id = $1", [job])).rows[0];
const start = (job: number) => async (client: { query: (sql: string, values: unknown[]) => Promise<{ rowCount: number | null }> }) =>
  (await client.query("update job set status = 'started', started_at = now() where id = $1 and status = 'booked'", [job])).rowCount === 1;

test("two dispatchers move the same booking: the second is told, nothing is overwritten", async () => {
  for (let round = 0; round < ROUNDS; round++) {
    const day = dayOf(round);
    const job = await booked(first, day);
    const results = await together(db.web, ["dispatcher.a1", "dispatcher.b1"].map((name, i) => ({
      key: key(name),
      act: (client) => moveBooking(client, job, 1, { technicianId: i ? second : first, day, time: i ? "13:00" : "14:00" }),
    })), round);
    expect(results.map((result) => result.code)).toEqual(["", ""]);
    expect(results.filter((result) => result.ok)).toHaveLength(1);
    expect(await now(job)).toEqual({ status: "booked", technician_id: results[1]!.ok ? second : first, version: 2 });
  }
  report("moving", `Two dispatchers move the same booking at the same moment, ${ROUNDS} rounds: one move saved in each, the other told`);
});

test("two dispatchers swap two bookings at the same moment: no deadlock, no overlap", async () => {
  let slowest = 0;
  const codes: Record<string, number> = {};
  for (let round = 0; round < ROUNDS; round++) {
    const day = dayOf(ROUNDS + round);
    const [one, two] = [await booked(first, day), await booked(second, day)];
    const results = await together(db.web, [
      { key: key("dispatcher.a1"), act: (client) => moveBooking(client, one, 1, { technicianId: second, day, time: "10:00" }) },
      { key: key("dispatcher.b1"), act: (client) => moveBooking(client, two, 1, { technicianId: first, day, time: "10:00" }) },
    ], round);
    for (const result of results) {
      codes[result.code || "moved"] = (codes[result.code || "moved"] ?? 0) + 1;
      slowest = Math.max(slowest, result.ms);
    }
  }
  report("moving", `Two dispatchers swap two bookings at the same moment, ${ROUNDS} rounds: ${JSON.stringify(codes)}, slowest answer ${slowest.toFixed(0)} ms`);
  expect(codes).toEqual({ technician_held_once: ROUNDS * 2 });
  expect(slowest).toBeLessThan(1000);
});

test("the technician starts while the dispatcher gives the job to someone else: never both", async () => {
  const count = { started: 0, moved: 0 };
  for (let round = 0; round < ROUNDS; round++) {
    const day = dayOf(2 * ROUNDS + round);
    const job = await booked(first, day);
    const [begin, move] = await together(db.web, [
      { key: key("technician.a1"), act: start(job) },
      { key: key("dispatcher.a1"), act: (client) => moveBooking(client, job, 1, { technicianId: second, day, time: "10:00" }) },
    ], round);
    const state = await now(job);
    expect([begin!.ok, move!.ok].filter(Boolean), JSON.stringify([begin, move])).toHaveLength(1);
    expect(state).toMatchObject(begin!.ok ? { status: "started", technician_id: first } : { status: "booked", technician_id: second });
    count.started += Number(begin!.ok);
    count.moved += Number(move!.ok);
  }
  report("moving", `The technician starts while the dispatcher moves the job to someone else, ${ROUNDS} rounds: started ${count.started}, moved ${count.moved}, both 0`);
});

test("the technician starts while the dispatcher cancels: never both", async () => {
  const count = { started: 0, canceled: 0 };
  for (let round = 0; round < ROUNDS; round++) {
    const job = await booked(first, dayOf(3 * ROUNDS + round));
    const [begin, cancel] = await together(db.web, [
      { key: key("technician.a1"), act: start(job) },
      { key: key("dispatcher.a1"), act: async (client) => (await client.query("update job set status = 'canceled' where id = $1 and status = 'booked'", [job])).rowCount === 1 },
    ], round);
    expect([begin!.ok, cancel!.ok].filter(Boolean), JSON.stringify([begin, cancel])).toHaveLength(1);
    expect(await now(job)).toMatchObject(begin!.ok ? { status: "started", technician_id: first } : { status: "canceled", technician_id: null });
    count.started += Number(begin!.ok);
    count.canceled += Number(cancel!.ok);
  }
  report("moving", `The technician starts while the dispatcher cancels, ${ROUNDS} rounds: started ${count.started}, canceled ${count.canceled}, both 0`);
});

test("taking back and canceling free the time, and the history keeps every step", async () => {
  const day = "2034-01-10";
  const job = await booked(first, day);
  const other = await booked(first, day, "14:00");
  const office = <T>(run: Parameters<typeof as<T>>[2]) => as(db.web, key("dispatcher.a1"), run);

  await office((client) => moveBooking(client, job, 1, { technicianId: second, day, time: "08:30" }));
  await office((client) => client.query("update job set status = 'requested' where id = $1", [job]));
  await office((client) => client.query("update job set status = 'canceled' where id = $1", [other]));
  // Both times are free again.
  await office((client) => saveBooking(client, job, { technicianId: first, day, time: "14:00" }));
  await office((client) => client.query("update job set status = 'requested' where id = $1", [other]));

  const { rows } = await db.admin.query("select what, note, who from job_event where job_id = $1 order by id", [job]);
  expect(rows).toEqual([
    { what: "requested", note: "", who: "System" },
    { what: "booked", note: "Technician A1, Tue, Jan 10, 10:00 AM", who: "Dispatcher A1" },
    { what: "moved", note: "Technician B1, Tue, Jan 10, 8:30 AM", who: "Dispatcher A1" },
    { what: "back", note: "", who: "Dispatcher A1" },
    { what: "booked", note: "Technician A1, Tue, Jan 10, 2:00 PM", who: "Dispatcher A1" },
  ]);
  expect(await now(other)).toMatchObject({ status: "requested", technician_id: null });
});

test("a dispatcher cannot start or finish a job, move one that has started, or book outside opening hours", async () => {
  const job = await booked(first, "2034-02-01");
  const office = <T>(run: Parameters<typeof as<T>>[2]) => as(db.web, key("dispatcher.a1"), run);
  await expect(office((client) => client.query("update job set status = 'started' where id = $1", [job]))).rejects.toMatchObject({ code: "42501" });
  expect(await office((client) => moveBooking(client, job, 1, { technicianId: first, day: "2034-02-01", time: "17:00" }))).toBe(false);
  expect(await office((client) => moveBooking(client, job, 1, { technicianId: first, day: "2034-02-01", time: "07:30" }))).toBe(false);
  await as(db.web, key("technician.a1"), start(job));
  await expect(office((client) => moveBooking(client, job, 1, { technicianId: second, day: "2034-02-01", time: "10:00" }))).rejects.toMatchObject({ code: "FS001" });
  await expect(office((client) => client.query("update job set status = 'canceled' where id = $1", [job]))).rejects.toMatchObject({ code: "FS001" });
});
