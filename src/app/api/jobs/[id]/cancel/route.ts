import * as z from "zod";
import { action } from "@/server/action";
import { stepJob } from "@/server/job-step";

export const POST = action("POST /api/jobs/[id]/cancel", z.unknown(), ({ id, work }) =>
  stepJob(work, "update job set status = 'canceled' where id = $1 and status in ('requested', 'booked')", id,
    "The work on this job has started, or it is already canceled."));
