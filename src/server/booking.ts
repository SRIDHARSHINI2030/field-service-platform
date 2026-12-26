import "server-only";
import pg from "pg";
import type { Database } from "./database";

export interface Slot {
  technicianId: number;
  /** Day and time on the clock of the branch the job belongs to. */
  day: string;
  time: string;
}

/** Works out the moment a local time stands for, and the end of the job. $1 to $4 as in the calls below. */
const AT = `
  from job j join branch b on b.id = j.branch_id
  cross join lateral (select ($3::date + $4::time) at time zone b.time_zone as at) s
  where j.id = $1 and $4::time >= b.opens_at and $4::time < b.closes_at`;

/** Gives false if the job is not there for this person, or the branch is closed at that time. */
export async function saveBooking(db: Database, jobId: number, slot: Slot) {
  const { rowCount } = await db.query(
    `insert into booking (branch_id, job_id, technician_id, starts_at, ends_at)
     select j.branch_id, j.id, $2, s.at, s.at + make_interval(mins => j.planned_minutes) ${AT}`,
    [jobId, slot.technicianId, slot.day, slot.time],
  );
  return rowCount === 1;
}

/**
 * Moves the booking of a job. The version is the one the dispatcher saw. If somebody else has moved the
 * booking since, nothing happens and the answer is false.
 */
export async function moveBooking(db: Database, jobId: number, version: number, slot: Slot) {
  const { rowCount } = await db.query(
    `update booking set technician_id = $2, starts_at = n.at, ends_at = n.until
     from (select s.at, s.at + make_interval(mins => j.planned_minutes) as until ${AT}) n
     where job_id = $1 and state = 'active' and version = $5`,
    [jobId, slot.technicianId, slot.day, slot.time, version],
  );
  return rowCount === 1;
}

/** What the database says when it refuses a booking, or null if the error is something else. */
export function whyRefused(error: unknown): "taken" | "not here" | "job changed" | null {
  if (!(error instanceof pg.DatabaseError)) return null;
  if (error.constraint === "technician_held_once") return "taken";
  if (error.code === "FS002") return "not here";
  if (error.code === "FS001" || error.constraint === "job_booked_once") return "job changed";
  return null;
}

export async function freeTimes(db: Database, jobId: number, { technicianId, day }: Slot) {
  const { rows } = await db.query<{ day: string; time: string }>(
    `select f.day::text, to_char(f.starts, 'HH24:MI') as time
     from job j left join booking b on b.job_id = j.id and b.state = 'active'
     cross join lateral app.next_free(j.branch_id, $2, j.planned_minutes, $3, 3, b.id) f
     where j.id = $1`,
    [jobId, technicianId, day],
  );
  return rows;
}
