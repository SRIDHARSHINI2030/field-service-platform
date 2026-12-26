import * as z from "zod";
import { action } from "@/server/action";
import { stepJob } from "@/server/job-step";

export const POST = action("POST /api/jobs/[id]/take-back", z.unknown(), ({ id, work }) =>
  stepJob(work, "update job set status = 'requested' where id = $1 and status = 'booked'", id,
    "The work on this job has started, or someone else has already taken it back."));
