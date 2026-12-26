// A technician of Nashville is lent to Louisville. Both hard parts have to hold at the same time: the two
// branches cannot see each other's jobs, and still cannot book the same hour.

import type pg from "pg";
import { afterAll, beforeAll, describe, expect, inject, test } from "vitest";
import { as, newDatabase, type Role } from "./fixture.ts";
import { together } from "./race.ts";
import { report } from "./report.ts";

const ROUNDS = 1000;
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const LOUISVILLE = 1;
const NASHVILLE = 2;
const LEXINGTON = 3;

let db: Awaited<ReturnType<typeof newDatabase>>;
const lent: Record<string, number> = {};
const key = (role: Role, branch: number | null) => db.person(role, branch).key;
const run = <T>(role: Role, branch: number | null, act: (client: pg.PoolClient) => Promise<T>) => as(db.web, key(role, branch), act);

beforeAll(async () => {
  db = await newDatabase(inject("adminUrl"), inject("webUrl"), "lending");
  const { rows } = await db.admin.query("select id, name from technician where branch_id = 2");
  for (const { id, name } of rows) lent[name.at(-2)] = id;
});
afterAll(() => db?.close());

const lend = (technician: number, first: string, last: string, to = LOUISVILLE) =>
  run("owner", null, async (client) => {
    const { rows } = await client.query("insert into loan (technician_id, to_branch_id, first_day, last_day) values ($1, $2, $3, $4) returning id", [technician, to, first, last]);
    return rows[0].id as number;
  });

async function newJobs(branch: number, count: number): Promise<number[]> {
  const { rows } = await db.admin.query(
    "insert into job (branch_id, customer_id, kind_id) select $1, (select min(id) from customer where branch_id = $1), 4 from generate_series(1, $2) returning id",
    [branch, count],
  );
  return rows.map((row) => row.id);
}

const book = (branch: number, job: number, technician: number, start: number, minutes = 60) => async (client: pg.PoolClient) => {
  const { rowCount } = await client.query(
    "insert into booking (branch_id, job_id, technician_id, starts_at, ends_at) values ($1, $2, $3, $4, $5)",
    [branch, job, technician, new Date(start), new Date(start + minutes * MINUTE)],
  );
  return rowCount === 1;
};

describe("two branches, one technician", () => {
  test("Louisville and Nashville book at the same moment, 1,000 rounds: one booking saved in each", async () => {
    const technician = lent.A!;
    await lend(technician, "2030-03-01", "2030-05-30");
    const jobs = { [LOUISVILLE]: await newJobs(LOUISVILLE, ROUNDS), [NASHVILLE]: await newJobs(NASHVILLE, ROUNDS) };
    const saved = { [LOUISVILLE]: 0, [NASHVILLE]: 0 };
    const refusals = new Set<string>();
    let refused = 0;
    let slowest = 0;

    for (let round = 0; round < ROUNDS; round++) {
      // Every round has two hours of its own. The two bookings start up to half an hour apart.
      const start = Date.UTC(2030, 2, 3) + Math.floor(round / 12) * DAY + (round % 12) * 2 * HOUR;
      const results = await together(db.web, [LOUISVILLE, NASHVILLE].map((branch, i) => ({
        key: key("dispatcher", branch),
        act: book(branch, jobs[branch as 1 | 2][round]!, technician, start + i * (round % 4) * 10 * MINUTE),
      })), round);
      for (const [i, result] of results.entries()) {
        if (result.ok) saved[(i + 1) as 1 | 2] += 1;
        else if (result.code === "technician_held_once") refused += 1;
        refusals.add(result.code);
        // The refusal must not say what the other branch has booked.
        if (!result.ok) expect(result.message).not.toMatch(/\d/);
        slowest = Math.max(slowest, result.ms);
      }
    }
    const { rows } = await db.admin.query(
      `select count(*) as n from booking a join booking b on a.technician_id = b.technician_id and a.id < b.id
        and a.state = 'active' and b.state = 'active' and a.held && b.held`);
    report("lending", `Louisville and Nashville book the same lent technician at the same moment, ${ROUNDS} rounds: saved ${saved[1] + saved[2]} (Louisville ${saved[1]}, Nashville ${saved[2]}), refused as taken ${refused}, overlapping bookings ${rows[0].n}, slowest answer ${slowest.toFixed(0)} ms`);
    expect([...refusals].sort()).toEqual(["", "technician_held_once"]);
    expect(saved[1] + saved[2]).toBe(ROUNDS);
    expect(refused).toBe(ROUNDS);
    expect(rows[0].n).toBe(0);
    expect(slowest).toBeLessThan(1000);
  });

  test("each branch sees when the technician is busy for the other one, and nothing else", async () => {
    const [here] = await newJobs(LOUISVILLE, 1);
    const [there] = await newJobs(NASHVILLE, 1);
    const technician = lent.B!;
    await lend(technician, "2030-06-10", "2030-06-12");
    // Monday 10 June 2030, 8:00 in Nashville is 9:00 in Louisville.
    await run("dispatcher", NASHVILLE, book(NASHVILLE, there!, technician, Date.UTC(2030, 5, 10, 13)));
    await run("dispatcher", LOUISVILLE, book(LOUISVILLE, here!, technician, Date.UTC(2030, 5, 10, 18)));

    for (const [branch, otherStart, ownJob, otherJob] of [[LOUISVILLE, 13, here, there], [NASHVILLE, 18, there, here]] as const) {
      const seen = await run("dispatcher", branch, async (client) => ({
        busy: await client.query("select * from app.busy_elsewhere($1::smallint, '2030-06-10')", [branch]),
        bookings: await client.query("select job_id from booking where technician_id = $1 and starts_at > '2030-06-01'", [technician]),
        job: await client.query("select from job where id = $1", [otherJob]),
        others: await client.query("select from job where branch_id <> $1", [branch]),
        customers: await client.query("select from customer where branch_id <> $1", [branch]),
        events: await client.query("select from job_event where branch_id <> $1", [branch]),
      }));
      expect(seen.busy.fields.map((field) => field.name)).toEqual(["technician_id", "starts_at", "free_at"]);
      expect(seen.busy.rows).toEqual([{ technician_id: technician, starts_at: new Date(Date.UTC(2030, 5, 10, otherStart)), free_at: new Date(Date.UTC(2030, 5, 10, otherStart + 1, 30)) }]);
      expect(seen.bookings.rows).toEqual([{ job_id: ownJob }]);
      expect([seen.job.rowCount, seen.others.rowCount, seen.customers.rowCount, seen.events.rowCount]).toEqual([0, 0, 0, 0]);
    }
    report("lending", "Each branch sees of the other's booking: technician, start, end. Jobs, customers and history of the other branch: 0 rows");
  });

  test("a third branch sees nothing of it", async () => {
    const seen = await run("dispatcher", LEXINGTON, async (client) => [
      await client.query("select from loan"),
      await client.query("select from technician where branch_id <> 3"),
      await client.query("select from app.busy_elsewhere(1::smallint, '2030-06-10')"),
      await client.query("select from app.loans_on(1::smallint, '2030-06-10')"),
      await client.query("select from app.next_free(1::smallint, $1, 60, '2030-06-10', 3)", [lent.B]),
    ]);
    expect(seen.map((result) => result.rowCount)).toEqual([0, 0, 0, 0, 0]);
    // The borrowing branch may ask about itself, but not about the lending one.
    const other = await run("dispatcher", LOUISVILLE, (client) => client.query("select from app.busy_elsewhere(2::smallint, '2030-06-10')"));
    expect(other.rowCount).toBe(0);
  });
});

describe("the days of a loan", () => {
  test("the borrowing branch can book from the first to the last day, and not outside", async () => {
    const technician = lent.C!;
    await lend(technician, "2030-07-09", "2030-07-10");
    const results: Record<string, string> = {};
    // Local Louisville times, four hours behind UTC in July.
    for (const [label, start] of [
      ["day before, 4 PM", Date.UTC(2030, 6, 8, 20)], ["first day, 8 AM", Date.UTC(2030, 6, 9, 12)],
      ["last day, 4 PM", Date.UTC(2030, 6, 10, 20)], ["day after, 8 AM", Date.UTC(2030, 6, 11, 12)],
    ] as const) {
      const [job] = await newJobs(LOUISVILLE, 1);
      results[label] = await run("dispatcher", LOUISVILLE, book(LOUISVILLE, job!, technician, start)).then(() => "booked", (error) => error.code);
    }
    expect(results).toEqual({ "day before, 4 PM": "FS002", "first day, 8 AM": "booked", "last day, 4 PM": "booked", "day after, 8 AM": "FS002" });

    const offers = await run("dispatcher", LOUISVILLE, (client) =>
      client.query("select distinct day::text from app.next_free(1::smallint, $1, 60, '2030-07-08', 200)", [technician]));
    expect(offers.rows.map((row) => row.day).sort()).toEqual(["2030-07-09", "2030-07-10"]);
    // The lending branch keeps its own right to book on all days.
    const [own] = await newJobs(NASHVILLE, 1);
    await run("dispatcher", NASHVILLE, book(NASHVILLE, own!, technician, Date.UTC(2030, 6, 9, 16)));
  });

  test("a branch without a loan cannot book the technician at all", async () => {
    const [job] = await newJobs(LEXINGTON, 1);
    await expect(run("dispatcher", LEXINGTON, book(LEXINGTON, job!, lent.C!, Date.UTC(2030, 6, 9, 18)))).rejects.toMatchObject({ code: "FS002" });
  });

  test("only the owner lends, to another branch, once at a time, for 90 days at most", async () => {
    const insert = "insert into loan (technician_id, to_branch_id, first_day, last_day) values ($1, 1, '2031-01-01', '2031-01-02')";
    for (const role of ["dispatcher", "technician", "customer"] as const) {
      await expect(run(role, NASHVILLE, (client) => client.query(insert, [lent.C]))).rejects.toMatchObject({ code: "42501" });
    }
    await expect(lend(lent.C!, "2031-01-01", "2031-01-02", NASHVILLE)).rejects.toMatchObject({ code: "23514" });
    await expect(lend(lent.C!, "2031-01-02", "2031-01-01")).rejects.toMatchObject({ code: expect.stringMatching(/23514|22000/) });
    await expect(lend(lent.C!, "2031-01-01", "2031-04-30")).rejects.toMatchObject({ code: "23514" });
    await lend(lent.C!, "2031-01-01", "2031-01-05");
    await expect(lend(lent.C!, "2031-01-05", "2031-01-08", LEXINGTON)).rejects.toMatchObject({ constraint: "technician_lent_once" });
  });

  test("a loan cannot end while jobs are booked on it", async () => {
    const loan = await lend(lent.C!, "2031-02-03", "2031-02-07");
    const [job] = await newJobs(LOUISVILLE, 1);
    await run("dispatcher", LOUISVILLE, book(LOUISVILLE, job!, lent.C!, Date.UTC(2031, 1, 5, 15)));
    const end = (last: string) => run("owner", null, (client) => client.query("update loan set last_day = $2 where id = $1", [loan, last]));
    await expect(end("2031-02-04")).rejects.toMatchObject({ code: "FS003" });
    await expect(run("owner", null, (client) => client.query("update loan set canceled = true where id = $1", [loan]))).rejects.toMatchObject({ code: "FS003" });
    await end("2031-02-05");
    await run("dispatcher", LOUISVILLE, (client) => client.query("update job set status = 'requested' where id = $1", [job]));
    await end("2031-02-04");
  });

  test("ending a loan and booking on it at the same moment, 200 rounds: never both", async () => {
    let ended = 0;
    let booked = 0;
    const jobs = await newJobs(LOUISVILLE, 200);
    for (let round = 0; round < 200; round++) {
      const start = Date.UTC(2032, 0, 1, 15) + round * DAY;
      const day = new Date(start).toISOString().slice(0, 10);
      const loan = await lend(lent.B!, day, day);
      const [end, booking] = await together(db.web, [
        { key: key("owner", null), act: async (client) => (await client.query("update loan set canceled = true where id = $1", [loan])).rowCount === 1 },
        { key: key("dispatcher", LOUISVILLE), act: book(LOUISVILLE, jobs[round]!, lent.B!, start) },
      ], round);
      expect([end!.ok, booking!.ok].filter(Boolean)).toHaveLength(1);
      if (end!.ok) expect(booking!.code).toBe("FS002");
      else expect(end!.code).toBe("FS003");
      ended += Number(end!.ok);
      booked += Number(booking!.ok);
    }
    report("lending", `Ending a loan and booking on it at the same moment, 200 rounds: loan ended ${ended}, booked ${booked}, both 0`);
  });
});

test("the lent technician does the job in Louisville, and the invoice has Louisville's prices", async () => {
  const technician = db.people.find((person) => person.email === "technician.c2@example.com")!.key;
  const [job] = await newJobs(LOUISVILLE, 1);
  await lend(lent.C!, "2033-05-02", "2033-05-02");
  await run("dispatcher", LOUISVILLE, book(LOUISVILLE, job!, lent.C!, Date.UTC(2033, 4, 2, 14)));
  await as(db.web, technician, async (client) => {
    expect((await client.query("select from job where id = $1", [job])).rowCount).toBe(1);
    expect((await client.query("select name from branch order by id")).rows.map((row) => row.name)).toContain("Louisville");
    await client.query("update job set status = 'started', started_at = now() where id = $1", [job]);
    await client.query("update job set status = 'finished', finished_at = now(), worked_minutes = 60, work_notes = 'Done' where id = $1", [job]);
  });
  const { rows } = await db.admin.query("select i.branch_id, i.total_cents, l.price_cents from invoice i join invoice_line l on l.invoice_id = i.id where job_id = $1", [job]);
  // One hour at 110.00 and 6 % tax. In Nashville it would be 115.00 and 7 %.
  expect(rows).toEqual([{ branch_id: LOUISVILLE, price_cents: 11000, total_cents: 11660 }]);
});
