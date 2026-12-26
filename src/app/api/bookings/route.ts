import pg from "pg";
import * as z from "zod";
import { action, Refused } from "@/server/action";
import { showTime } from "@/lib/show";

const schema = z.object({
  jobId: z.number().int().positive(),
  technicianId: z.number().int().positive(),
  day: z.iso.date("Choose a day."),
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Choose a time."),
});

export const POST = action("POST /api/bookings", schema, async ({ input, work }) => {
  const { jobId, technicianId, day, time } = input;
  const job = await work(async (db) => {
    const { rows } = await db.query<{ minutes: number; status: string; technician: string }>(
      `select j.planned_minutes as minutes, j.status, t.name as technician
       from job j join technician t on t.branch_id = j.branch_id and t.id = $2 where j.id = $1`,
      [jobId, technicianId],
    );
    return rows[0];
  });
  if (!job) throw new Refused(404, "This job or technician was not found.");
  if (job.status !== "requested") throw new Refused(409, "This job is already booked.");

  try {
    await work((db) =>
      db.query(
        `insert into booking (branch_id, job_id, technician_id, starts_at, ends_at)
         select j.branch_id, j.id, $2, s.at, s.at + make_interval(mins => j.planned_minutes)
         from job j join branch b on b.id = j.branch_id
         cross join lateral (select ($3::date + $4::time) at time zone b.time_zone as at) s
         where j.id = $1`,
        [jobId, technicianId, day, time],
      ));
    return {};
  } catch (error) {
    if (!(error instanceof pg.DatabaseError)) throw error;
    // Another dispatcher booked this job between the check above and the save.
    if (error.code === "FS001" || error.constraint === "job_booked_once") {
      throw new Refused(409, "This job is already booked.");
    }
    if (error.constraint !== "technician_held_once") throw error;
  }

  const free = await work((db) =>
    db.query<{ day: string; time: string }>(
      "select day, to_char(starts, 'HH24:MI') as time from app.next_free($1, $2, $3, 3)",
      [technicianId, job.minutes, day],
    ));
  throw new Refused(409, `Not booked. ${job.technician} is taken at ${showTime(time)}.`, { free: free.rows });
});
