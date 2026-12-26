import * as z from "zod";
import { action } from "@/server/action";
import { stepJob } from "@/server/job-step";

export const POST = action("POST /api/jobs/[id]/start", z.unknown(), ({ id, work }) =>
  stepJob(work, "update job set status = 'started', started_at = now() where id = $1 and status = 'booked'", id,
    "This job is already started, or it is no longer yours."));
