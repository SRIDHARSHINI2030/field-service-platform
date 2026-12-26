import "server-only";
import type { Database } from "./database";

/** A job is late when nobody has started it this long after the booked time, or when it runs past its booked end. */
export const LATE_AFTER_MINUTES = 15;
/** Unpaid invoices are old when they were sent more than this many days ago. */
export const OLD_AFTER_DAYS = 30;
const LATE_SHOWN = 20;

// Starts from the few jobs that are not finished and looks up the booking of each. "limit 1" keeps
// PostgreSQL to that order. As a plain join it read all bookings of four years, once for every branch.
const LATE_JOBS = `
  from job j cross join lateral (select starts_at, ends_at, technician_id from booking where job_id = j.id and state = 'active' limit 1) b
  where j.status in ('booked', 'started') and (j.status = 'booked' and b.starts_at < $1 or j.status = 'started' and b.ends_at < $2)`;

interface Money { billed: number; bills: number; unpaid: number; unpaidBills: number; old: number; oldBills: number }
interface Today { jobs: number; late: number }
interface LateJob { id: number; number: number; branch: string; kind: string; technician: string; started: boolean; day: string; time: string }
export interface Overview {
  /** The first day of the month that is shown, and of the month we are in. */
  month: string;
  thisMonth: string;
  today: string;
  branches: ({ id: number; name: string } & Money & Today)[];
  total: Money & Today;
  lateJobs: LateJob[];
}

/**
 * What the owner wants to know at a glance. "Billed" is what was sent to customers in the month, with tax
 * and without canceled invoices. Everything else is as of now.
 *
 * The month and the day begin at midnight on the clock of each branch. As on the board, these moments are
 * worked out first and passed on as plain values, so that the row rules do not get in the way of the
 * indexes. "at" is only there for tests.
 */
export async function loadOverview(db: Database, wanted: { month?: string | undefined; at?: Date | undefined } = {}): Promise<Overview> {
  const frame = await db.query<{ id: number; name: string; at: Date; today: string; month: string; thisMonth: string; from: Date; to: Date; dayFrom: Date; dayTo: Date; oldBefore: Date }>(
    `with clock as (
       select b.id, b.name, b.time_zone, m.at, (m.at at time zone b.time_zone)::date as today
       from branch b cross join (select coalesce($2::timestamptz, now()) as at) m
     ), head as (
       select date_trunc('month', today)::date as this_month from clock order by id limit 1
     ), chosen as (
       select this_month, coalesce($1::date, this_month) as month from head
     )
     select c.id, c.name, c.at, c.today, h.month, h.this_month as "thisMonth",
            h.month::timestamp at time zone c.time_zone as from, (h.month + interval '1 month') at time zone c.time_zone as to,
            c.today::timestamp at time zone c.time_zone as "dayFrom", (c.today + 1)::timestamp at time zone c.time_zone as "dayTo",
            (c.today - $3::integer)::timestamp at time zone c.time_zone as "oldBefore"
     from clock c cross join chosen h order by c.id`,
    [wanted.month ?? null, wanted.at ?? null, OLD_AFTER_DAYS],
  );
  const { at, today, month, thisMonth } = frame.rows[0]!;
  const lateBefore = new Date(at.getTime() - LATE_AFTER_MINUTES * 60_000);
  const each = <Key extends keyof (typeof frame.rows)[number]>(key: Key) => frame.rows.map((row) => row[key]);

  const figures = await db.query<{ id: number } & Money & Omit<Today, "late">>(
    `select p.id, m.*, u.*, d.jobs
     from unnest($1::smallint[], $2::timestamptz[], $3::timestamptz[], $4::timestamptz[], $5::timestamptz[], $6::timestamptz[]) p(id, month_from, month_to, day_from, day_to, old_before)
     cross join lateral (
       select coalesce(sum(total_cents), 0)::bigint as billed, count(*) as bills from invoice
       where branch_id = p.id and status in ('sent', 'paid') and sent_at >= p.month_from and sent_at < p.month_to) m
     cross join lateral (
       select coalesce(sum(total_cents), 0)::bigint as unpaid, count(*) as "unpaidBills",
              coalesce(sum(total_cents) filter (where sent_at < p.old_before), 0)::bigint as old, count(*) filter (where sent_at < p.old_before) as "oldBills"
       from invoice where branch_id = p.id and status = 'sent') u
     cross join lateral (
       select count(*) as jobs from booking where branch_id = p.id and state = 'active' and starts_at >= p.day_from and starts_at < p.day_to) d`,
    [each("id"), each("from"), each("to"), each("dayFrom"), each("dayTo"), each("oldBefore")],
  );
  const late = await db.query<{ id: number; late: number }>(`select j.branch_id as id, count(*) as late ${LATE_JOBS} group by j.branch_id`, [lateBefore, at]);
  const lateJobs = await db.query<LateJob>(
    `select l.id, l.number, r.name as branch, k.name as kind, t.name as technician, l.started,
            (l.starts_at at time zone r.time_zone)::date as day, to_char(case when l.started then l.ends_at else l.starts_at end at time zone r.time_zone, 'HH24:MI') as time
     from (select j.id, j.number, j.branch_id, j.kind_id, j.status = 'started' as started, b.* ${LATE_JOBS} order by b.starts_at, j.id limit ${LATE_SHOWN}) l
     join branch r on r.id = l.branch_id join job_kind k on k.id = l.kind_id join technician t on t.id = l.technician_id
     order by l.starts_at, l.id`,
    [lateBefore, at],
  );

  const total: Money & Today = { billed: 0, bills: 0, unpaid: 0, unpaidBills: 0, old: 0, oldBills: 0, jobs: 0, late: 0 };
  const branches = frame.rows.map(({ id, name }) => {
    const row = { ...figures.rows.find((figure) => figure.id === id)!, late: late.rows.find((figure) => figure.id === id)?.late ?? 0 };
    for (const key of Object.keys(total) as (keyof typeof total)[]) total[key] += row[key];
    return { ...row, id, name };
  });
  return { month, thisMonth, today, branches, total, lateJobs: lateJobs.rows };
}
