// Two time zones, and the days in 2027 on which the clocks change: March 14 and November 7.

import type pg from "pg";
import { afterAll, beforeAll, describe, expect, inject, test } from "vitest";
import { loadBoard } from "../src/server/board.ts";
import { moveBooking, saveBooking } from "../src/server/booking.ts";
import { as, newDatabase } from "./fixture.ts";
import { report } from "./report.ts";

let db: Awaited<ReturnType<typeof newDatabase>>;
beforeAll(async () => {
  db = await newDatabase(inject("adminUrl"), inject("webUrl"), "clock");
  // Open around the clock, so that the hour of the change itself can be tested.
  await db.admin.query("update branch set opens_at = '00:00', closes_at = '23:59'");
});
afterAll(() => db?.close());

const office = <T>(branch: number, run: (client: pg.PoolClient) => Promise<T>) => as(db.web, db.person("dispatcher", branch).key, run);
const board = async (branch: number, day: string) => (await office(branch, (client) => loadBoard(client, { day })))!;

async function newJob(branch: number, minutes = 120): Promise<number> {
  const { rows } = await db.admin.query("insert into job (branch_id, customer_id, kind_id) select $1, min(id), 1 from customer where branch_id = $1 returning id", [branch]);
  await db.admin.query("update job set planned_minutes = $2 where id = $1", [rows[0].id, minutes]);
  return rows[0].id;
}
const technicianOf = async (branch: number, letter: string): Promise<number> =>
  (await db.admin.query("select id from technician where name = $1", [`Technician ${letter}${branch}`])).rows[0].id;

// 10 AM on the clock of the branch, and the same moment in UTC, worked out by hand. Eastern time is five
// hours behind UTC in winter and four in summer, Central time six and five.
const TEN_O_CLOCK = [
  { branch: 1, day: "2027-03-13", utc: "15:00" }, { branch: 1, day: "2027-03-14", utc: "14:00" }, { branch: 1, day: "2027-03-15", utc: "14:00" },
  { branch: 1, day: "2027-11-06", utc: "14:00" }, { branch: 1, day: "2027-11-07", utc: "15:00" }, { branch: 1, day: "2027-11-08", utc: "15:00" },
  { branch: 2, day: "2027-03-13", utc: "16:00" }, { branch: 2, day: "2027-03-14", utc: "15:00" }, { branch: 2, day: "2027-03-15", utc: "15:00" },
  { branch: 2, day: "2027-11-06", utc: "15:00" }, { branch: 2, day: "2027-11-07", utc: "16:00" }, { branch: 2, day: "2027-11-08", utc: "16:00" },
];

describe("a booking stands where the dispatcher put it", () => {
  test.each(TEN_O_CLOCK)("branch $branch, $day: 10 AM is $utc UTC", async ({ branch, day, utc }) => {
    const job = await newJob(branch);
    const technicianId = await technicianOf(branch, "A");
    await office(branch, (client) => saveBooking(client, job, { technicianId, day, time: "10:00" }));
    const { rows } = await db.admin.query("select starts_at, ends_at from booking where job_id = $1", [job]);
    expect(rows[0].starts_at.toISOString()).toBe(`${day}T${utc}:00.000Z`);
    expect(rows[0].ends_at - rows[0].starts_at).toBe(2 * 3_600_000);
    const shown = (await board(branch, day)).bookings.find((booking) => booking.jobId === job);
    expect(shown).toMatchObject({ starts: "10:00", ends: "12:00", free: "12:30" });
  });

  test("moving a booking over the change keeps the time on the clock", async () => {
    const job = await newJob(1);
    const technicianId = await technicianOf(1, "B");
    await office(1, (client) => saveBooking(client, job, { technicianId, day: "2027-03-12", time: "15:00" }));
    await office(1, (client) => moveBooking(client, job, 1, { technicianId, day: "2027-03-15", time: "15:00" }));
    const { rows } = await db.admin.query("select starts_at from booking where job_id = $1", [job]);
    // 3 PM was 20:00 UTC on Friday and is 19:00 UTC on Monday.
    expect(rows[0].starts_at.toISOString()).toBe("2027-03-15T19:00:00.000Z");
  });
});

test("the board shows the whole day, also when it has 23 or 25 hours", async () => {
  const technicianId = await technicianOf(1, "C");
  for (const day of ["2027-03-14", "2027-11-07"]) {
    const [early, late] = [await newJob(1, 30), await newJob(1, 30)];
    await office(1, (client) => saveBooking(client, early, { technicianId, day, time: "00:00" }));
    await office(1, (client) => saveBooking(client, late, { technicianId, day, time: "23:00" }));
    const ids = async (of: string) => (await board(1, of)).bookings.map((booking) => booking.jobId);
    const [before, on, after] = [new Date(Date.parse(day) - 86_400_000), new Date(day), new Date(Date.parse(day) + 86_400_000)].map((date) => date.toISOString().slice(0, 10)) as [string, string, string];
    expect(await ids(on)).toEqual(expect.arrayContaining([early, late]));
    for (const other of [before, after]) {
      const seen = await ids(other);
      expect(seen).not.toContain(early);
      expect(seen).not.toContain(late);
    }
  }
});

test("a job across the change takes as long as planned", async () => {
  const technicianId = await technicianOf(1, "B");
  // In March the clock jumps from 2 to 3 AM, in November it goes back from 2 to 1 AM. The jobs start at
  // 12:30 AM, because 1 AM comes twice in November and says nothing clear.
  for (const [day, ends] of [["2027-03-14", "03:30"], ["2027-11-07", "01:30"]] as const) {
    const job = await newJob(1, 120);
    await office(1, (client) => saveBooking(client, job, { technicianId, day, time: "00:30" }));
    const shown = (await board(1, day)).bookings.find((booking) => booking.jobId === job);
    expect(shown).toMatchObject({ starts: "00:30", ends });
    const { rows } = await db.admin.query("select ends_at - starts_at = interval '2 hours' as right from booking where job_id = $1", [job]);
    expect(rows[0].right).toBe(true);
  }
});

test("9 AM in Nashville is 10 AM in Louisville, on every one of these days", async () => {
  const technicianId = await technicianOf(2, "C");
  for (const day of [...new Set(TEN_O_CLOCK.map((line) => line.day))]) {
    await as(db.web, db.person("owner", null).key, (client) =>
      client.query("insert into loan (technician_id, to_branch_id, first_day, last_day) values ($1, 1, $2, $2)", [technicianId, day]));
    const [here, clash, fits] = [await newJob(1), await newJob(2, 60), await newJob(2, 60)];
    // Louisville has him from 10 to 12 and for the drive until 12:30. That is 11:30 in Nashville.
    await office(1, (client) => saveBooking(client, here, { technicianId, day, time: "10:00" }));
    await expect(office(2, (client) => saveBooking(client, clash, { technicianId, day, time: "11:00" }))).rejects.toMatchObject({ constraint: "technician_held_once" });
    await office(2, (client) => saveBooking(client, fits, { technicianId, day, time: "11:30" }));
    expect((await board(2, day)).busy).toEqual([{ technicianId, starts: "09:00", free: "11:30" }]);
    expect((await board(1, day)).busy).toEqual([{ technicianId, starts: "12:30", free: "14:00" }]);
  }
  report("clock", "Bookings in two time zones around March 14 and November 7, 2027: 12 compared with values worked out by hand, 0 different");
  report("clock", "A job of two hours across the change: two hours both times");
  report("clock", "Lent technician, same moment on both clocks, on 6 days: overlap refused, next free minute accepted");
});
