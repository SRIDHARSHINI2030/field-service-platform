// Hard part 2: two bookings of one technician can never overlap, even when saved in the same second.

import type pg from "pg";
import { afterAll, beforeAll, describe, expect, inject, test } from "vitest";
import { as, newDatabase } from "./fixture.ts";
import { report } from "./report.ts";

type Database = Awaited<ReturnType<typeof newDatabase>>;

const ROUNDS = Number(process.env.ROUNDS ?? 1000);
const HOUR = 3_600_000;
const FIRST_DAY = Date.UTC(2030, 0, 7, 14);
const INSERT = "insert into booking (branch_id, job_id, technician_id, starts_at, ends_at) values (1, $1, $2, $3, $4)";
const OVERLAPS = `
  select count(*) as n from booking a join booking b
    on a.technician_id = b.technician_id and a.id < b.id
   and a.state = 'active' and b.state = 'active' and a.starts_at < b.free_at and b.starts_at < a.free_at`;

let db: Database;
let technicians: number[];

beforeAll(async () => {
  db = await newDatabase(inject("adminUrl"), inject("webUrl"), "booking");
  technicians = await firstTechnicians(db);
});
afterAll(() => db?.close());

async function firstTechnicians(from: Database) {
  const { rows } = await from.admin.query("select id from technician where branch_id = 1 order by id");
  return rows.map((row) => row.id as number);
}

async function newJobs(where: Database, count: number): Promise<number[]> {
  const { rows } = await where.admin.query(
    `insert into job (branch_id, customer_id, kind_id)
     select 1, (select min(id) from customer where branch_id = 1), 1 from generate_series(1, $1) returning id`,
    [count],
  );
  return rows.map((row) => row.id);
}

/** A small fixed random sequence, so that a failing round can be repeated. */
function sequence(seed: number) {
  let state = seed;
  return () => (state = (state * 48271) % 2147483647) / 2147483647;
}

const slot = (start: number, hours = 2) => [new Date(start), new Date(start + hours * HOUR)] as const;
const key = (who: "a" | "b") => db.people.find((p) => p.email === `dispatcher.${who}1@example.com`)!.key;

describe("in the same second", () => {
  test("two dispatchers, round after round: one booking saved in each", async () => {
    const jobs = await newJobs(db, ROUNDS * 2);
    const random = sequence(20261226);
    let saved = 0;
    let refused = 0;
    let waited = 0;
    let slowest = 0;
    const otherErrors: string[] = [];

    for (let round = 0; round < ROUNDS; round++) {
      const start = FIRST_DAY + round * 24 * HOUR;
      const shift = (Math.floor(random() * 9) - 4) * HOUR / 2;
      const [first, second] = [await db.web.connect(), await db.web.connect()];
      const finished: string[] = [];

      // Both transactions are open before either of them saves.
      for (const [client, who] of [[first, "a"], [second, "b"]] as const) {
        await client.query("begin");
        await client.query("select app.begin_work($1)", [key(who)]);
      }
      const save = async (client: pg.PoolClient, job: number, at: number) => {
        const sent = performance.now();
        try {
          await client.query(INSERT, [job, technicians[0], ...slot(at)]);
          finished.push("saved");
          await client.query("commit");
          saved += 1;
        } catch (error) {
          const { code, constraint } = error as pg.DatabaseError;
          if (code === "23P01" && constraint === "technician_held_once") refused += 1;
          else otherErrors.push(code ?? String(error));
          finished.push("refused");
          await client.query("rollback");
          slowest = Math.max(slowest, performance.now() - sent);
        }
      };
      await Promise.all([save(first, jobs[round * 2]!, start), save(second, jobs[round * 2 + 1]!, start + shift)]);
      if (finished[1] === "refused") waited += 1;
      first.release();
      second.release();
    }

    const overlaps = (await db.admin.query(OVERLAPS)).rows[0].n;
    const { rows } = await db.admin.query(
      `select count(*) filter (where j.status = 'booked') as booked, count(*) filter (where j.status = 'requested') as waiting,
              (select count(*) from booking where job_id = any ($1)) as bookings,
              (select count(*) from job_event where job_id = any ($1) and what = 'booked') as noted
       from job j where j.id = any ($1)`,
      [jobs],
    );
    report("booking", `Two dispatchers at the same moment, ${ROUNDS} rounds: saved ${saved}, refused as taken ${refused}, stopped by the deadlock check ${otherErrors.filter((code) => code === "40P01").length}, overlapping bookings ${overlaps}`);
    report("booking", `  Slowest refusal ${slowest.toFixed(0)} ms. In ${waited} rounds the second save had to wait for the first.`);
    expect(otherErrors).toEqual([]);
    expect({ saved, refused, overlaps }).toEqual({ saved: ROUNDS, refused: ROUNDS, overlaps: 0 });
    // Nothing is half saved: the refused job still waits, and its history says nothing about a booking.
    expect(rows[0]).toEqual({ booked: ROUNDS, waiting: ROUNDS, bookings: ROUNDS, noted: ROUNDS });
    report("booking", `  Refused jobs left half saved: ${rows[0].noted - rows[0].booked}`);
    expect(slowest).toBeLessThan(1000);
  });

  test("50 saves at once: one booking", async () => {
    const jobs = await newJobs(db, 50);
    const start = FIRST_DAY + ROUNDS * 24 * HOUR;
    const clients = await Promise.all(jobs.map(() => db.web.connect()));
    for (const [i, client] of clients.entries()) {
      await client.query("begin");
      await client.query("select app.begin_work($1)", [key(i % 2 ? "a" : "b")]);
    }
    const results = await Promise.all(clients.map(async (client, i) => {
      try {
        await client.query(INSERT, [jobs[i], technicians[0], ...slot(start + (i % 4) * HOUR / 2)]);
        await client.query("commit");
        return "saved";
      } catch (error) {
        await client.query("rollback");
        return (error as pg.DatabaseError).code;
      } finally {
        client.release();
      }
    }));
    const count = (what: string) => results.filter((result) => result === what).length;
    const overlaps = (await db.admin.query(OVERLAPS)).rows[0].n;
    report("booking", `50 saves at once: saved ${count("saved")}, refused as taken ${count("23P01")}, stopped by the deadlock check ${count("40P01")}, overlapping bookings ${overlaps}`);
    expect(count("saved")).toBe(1);
    expect(count("23P01") + count("40P01")).toBe(49);
    expect(overlaps).toBe(0);
  });

  test("one job, two technicians: the job is booked once", async () => {
    const jobs = await newJobs(db, 100);
    for (const [i, job] of jobs.entries()) {
      const start = FIRST_DAY + (ROUNDS + 1 + i) * 24 * HOUR;
      const results = await Promise.allSettled([1, 2].map((n) =>
        as(db.web, key(n === 1 ? "a" : "b"), (client) => client.query(INSERT, [job, technicians[n], ...slot(start)]))));
      expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    }
    const { rows } = await db.admin.query("select count(*) as n from booking where job_id = any ($1)", [jobs]);
    expect(rows[0].n).toBe(100);
    report("booking", "One job given to two technicians at the same moment, 100 rounds: booked once in each");
  });

  test("for comparison: looking first and then saving, without the rule", async () => {
    const plain = await newDatabase(inject("adminUrl"), inject("webUrl"), "booking_without_rule");
    await plain.admin.query("alter table booking drop constraint technician_held_once");
    const technician = (await firstTechnicians(plain))[0];
    const jobs = await newJobs(plain, ROUNDS * 2);
    const save = (who: "a" | "b", job: number, at: number) =>
      as(plain.web, key(who), async (client) => {
        const [from, to] = slot(at);
        const { rows } = await client.query(
          "select exists (select from booking where technician_id = $1 and state = 'active' and starts_at < $3 and free_at > $2) as taken",
          [technician, from, to],
        );
        if (!rows[0].taken) await client.query(INSERT, [job, technician, from, to]);
      });
    for (let round = 0; round < ROUNDS; round++) {
      const start = FIRST_DAY + round * 24 * HOUR;
      await Promise.all([save("a", jobs[round * 2]!, start), save("b", jobs[round * 2 + 1]!, start)]);
    }
    const doubles = (await plain.admin.query(OVERLAPS)).rows[0].n;
    await plain.close();
    report("booking", `Comparison without the rule, looking first and then saving, ${ROUNDS} rounds: technician booked twice in ${doubles}`);
    expect(doubles).toBeGreaterThan(0);
  });
});

describe("the edges of a booking", () => {
  const day = FIRST_DAY + 2000 * 24 * HOUR;
  const book = (job: number, from: number, to: number) =>
    as(db.web, key("a"), (client) => client.query(INSERT, [job, technicians[1], new Date(from), new Date(to)]));

  test("the next booking may start when the drive is over, and not a minute before", async () => {
    const [first, early, onTime] = await newJobs(db, 3);
    await book(first!, day, day + 2 * HOUR);
    await expect(book(early!, day + 2.5 * HOUR - 60_000, day + 4 * HOUR)).rejects.toMatchObject({ code: "23P01" });
    await book(onTime!, day + 2.5 * HOUR, day + 4 * HOUR);
  });

  test("a canceled booking frees the time", async () => {
    const [first, second] = await newJobs(db, 2);
    const at = day + 24 * HOUR;
    await book(first!, at, at + HOUR);
    await expect(book(second!, at, at + HOUR)).rejects.toMatchObject({ code: "23P01" });
    await db.admin.query("update booking set state = 'canceled' where job_id = $1", [first]);
    await book(second!, at, at + HOUR);
  });

  test("moving a booking on top of another one is refused too", async () => {
    const [first, second] = await newJobs(db, 2);
    const at = day + 48 * HOUR;
    await book(first!, at, at + HOUR);
    await book(second!, at + 3 * HOUR, at + 4 * HOUR);
    const move = db.admin.query("update booking set starts_at = $2, ends_at = $3 where job_id = $1", [second, new Date(at), new Date(at + HOUR)]);
    await expect(move).rejects.toMatchObject({ code: "23P01" });
  });

  test("the free times that are offered can really be booked, and no earlier one is left out", async () => {
    const [busy, ...others] = await newJobs(db, 6);
    // Monday 5 January 2032. Louisville opens at 8:00 and is five hours behind UTC in January.
    const local = (time: number) => Date.UTC(2032, 0, 5, 5) + time * HOUR;
    await as(db.web, key("a"), (client) => client.query(INSERT, [busy, technicians[2], new Date(local(10)), new Date(local(12))]));
    const offers = await as(db.web, key("a"), (client) =>
      client.query("select day::text, starts::text from app.next_free(1::smallint, $1, 120, '2032-01-05', 5)", [technicians[2]]));
    // 8:00 would run into 10:00 with the drive. After the job and the drive he is free from 12:30.
    expect(offers.rows.map((row) => `${row.day} ${row.starts}`)).toEqual([
      "2032-01-05 12:30:00", "2032-01-05 13:00:00", "2032-01-05 13:30:00", "2032-01-05 14:00:00", "2032-01-05 14:30:00",
    ]);
    await as(db.web, key("a"), (client) => client.query(INSERT, [others[0], technicians[2], new Date(local(12.5)), new Date(local(14.5))]));
    const later = await as(db.web, key("a"), (client) =>
      client.query("select day::text, starts::text from app.next_free(1::smallint, $1, 120, '2032-01-05', 2)", [technicians[2]]));
    expect(later.rows.map((row) => `${row.day} ${row.starts}`)).toEqual(["2032-01-05 15:00:00", "2032-01-06 08:00:00"]);
  });
});
