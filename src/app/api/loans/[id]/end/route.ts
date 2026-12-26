import pg from "pg";
import * as z from "zod";
import { action, Refused } from "@/server/action";

// A loan that has not begun is canceled. One that is running ends with today.
export const POST = action("POST /api/loans/[id]/end", z.unknown(), async ({ id, work }) => {
  try {
    const { rowCount } = await work((db) =>
      db.query(
        `update loan l set canceled = l.first_day > d.today, last_day = case when l.first_day > d.today then l.last_day else d.today end
         from (select id, (now() at time zone time_zone)::date as today from branch) d
         where l.id = $1 and d.id = l.to_branch_id and not l.canceled and l.last_day > d.today`,
        [id],
      ));
    if (!rowCount) throw new Refused(409, "This loan has already ended.");
    return {};
  } catch (error) {
    if (error instanceof pg.DatabaseError && error.code === "FS003") {
      throw new Refused(409, "The branch still has jobs booked for this technician on the days after. They have to be moved or taken back first.");
    }
    throw error;
  }
});
