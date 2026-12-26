import "server-only";
import type { Database } from "./database";

export interface Board {
  branch: { id: number; name: string; opens: string; closes: string; travelMinutes: number };
  branches: { id: number; name: string }[];
  day: string;
  today: string;
  /** Everyone who works for this branch on this day. "loan" says with which other branch they are shared. */
  technicians: { id: number; name: string; loan: { borrowed: boolean; branch: string; lastDay: string } | null }[];
  bookings: { id: number; jobId: number; number: number; kind: string; customer: string; technicianId: number; starts: string; ends: string; free: string; minutes: number; status: string; version: number }[];
  /** When shared technicians work for the other branch. More than the time is not known here. */
  busy: { technicianId: number; starts: string; free: string }[];
  waiting: { id: number; number: number; kind: string; minutes: number; urgent: boolean; customer: string; street: string; details: string; wantedOn: string | null; wantedPart: string }[];
  waitingCount: number;
}

const WAITING_SHOWN = 50;

/**
 * One day of one branch. Without a branch, the first one this person may see.
 *
 * The start and the end of the day are worked out first and then passed on as plain values. Inside the
 * search for bookings PostgreSQL would have to check the row rule before it may call the time zone
 * function, and would read every booking of the branch to find those of one day.
 */
export async function loadBoard(db: Database, wanted: { branch?: number | undefined; day?: string | undefined; job?: number | undefined }): Promise<Board | null> {
  const branches = await db.query<Board["branch"] & { timeZone: string; today: string; day: string; from: Date; to: Date }>(
    `select b.id, b.name, to_char(b.opens_at, 'HH24:MI') as opens, to_char(b.closes_at, 'HH24:MI') as closes,
            b.travel_minutes as "travelMinutes", b.time_zone as "timeZone", l.today, d.day,
            d.day::timestamp at time zone b.time_zone as from, (d.day + 1)::timestamp at time zone b.time_zone as to
     from branch b
     cross join lateral (select (now() at time zone b.time_zone)::date as today) l
     cross join lateral (select coalesce($1::date, l.today) as day) d
     order by b.id`,
    [wanted.day ?? null],
  );
  const branch = wanted.branch ? branches.rows.find((row) => row.id === wanted.branch) : branches.rows[0];
  if (!branch) return null;
  const { id, name, opens, closes, travelMinutes, timeZone, today, day, from, to } = branch;

  const technicians = await db.query<Board["technicians"][number]>(
    `select coalesce(t.id, l.technician_id) as id, coalesce(t.name, l.name) as name,
            case when l.technician_id is not null then json_build_object('borrowed', l.borrowed, 'branch', l.other_branch, 'lastDay', l.last_day) end as loan
     from (
       select id, name from technician x where branch_id = $1
         and (works or exists (select from booking where technician_id = x.id and state = 'active' and starts_at >= $3 and starts_at < $4))
     ) t
     full join app.loans_on($1::smallint, $2::date) l on l.technician_id = t.id
     order by l.borrowed is true, name`,
    [id, day, from, to],
  );
  const busy = await db.query<Board["busy"][number]>(
    `select technician_id as "technicianId", to_char(greatest(starts_at, $3) at time zone $4, 'HH24:MI') as starts,
            to_char(free_at at time zone $4, 'HH24:MI') as free
     from app.busy_elsewhere($1::smallint, $2::date) order by starts_at`,
    [id, day, from, timeZone],
  );
  const bookings = await db.query<Board["bookings"][number]>(
    `select b.id, b.job_id as "jobId", j.number, k.name as kind, c.name as customer, b.technician_id as "technicianId", j.status, b.version,
            j.planned_minutes as minutes,
            to_char(b.starts_at at time zone $4, 'HH24:MI') as starts,
            to_char(b.ends_at at time zone $4, 'HH24:MI') as ends,
            to_char(b.free_at at time zone $4, 'HH24:MI') as free
     from booking b
     join job j on j.id = b.job_id
     join job_kind k on k.id = j.kind_id
     join customer c on c.id = j.customer_id
     where b.branch_id = $1 and b.state = 'active' and b.starts_at >= $2 and b.starts_at < $3
     order by b.starts_at`,
    [id, from, to, timeZone],
  );
  const waiting = await db.query<Board["waiting"][number]>(
    `select j.id, j.number, k.name as kind, j.planned_minutes as minutes, j.urgent, c.name as customer, c.street, j.details,
            j.wanted_on as "wantedOn", j.wanted_part as "wantedPart"
     from job j join job_kind k on k.id = j.kind_id join customer c on c.id = j.customer_id
     where j.status = 'requested' and j.branch_id = $1 and j.id = any (array(
       select id from job where branch_id = $1 and status = 'requested' order by urgent desc, requested_at limit ${WAITING_SHOWN}
     ) || $2::bigint)
     order by j.id = $2 desc, j.urgent desc, j.requested_at`,
    [id, wanted.job ?? 0],
  );
  const count = await db.query<{ n: number }>("select count(*) as n from job where branch_id = $1 and status = 'requested'", [id]);

  return {
    branch: { id, name, opens, closes, travelMinutes },
    branches: branches.rows.map((row) => ({ id: row.id, name: row.name })),
    day,
    today,
    technicians: technicians.rows,
    bookings: bookings.rows,
    busy: busy.rows,
    waiting: waiting.rows,
    waitingCount: count.rows[0]!.n,
  };
}
