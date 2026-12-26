import * as z from "zod";
import { action, Refused } from "@/server/action";

export const POST = action("POST /api/jobs/[id]/start", z.unknown(), async ({ id, work }) => {
  const { rowCount } = await work((db) => db.query("update job set status = 'started', started_at = now() where id = $1 and status = 'booked'", [id]));
  if (!rowCount) throw new Refused(409, "This job is already started, or it is no longer yours.");
  return {};
});
