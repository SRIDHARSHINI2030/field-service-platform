import * as z from "zod";
import { action } from "@/server/action";
import { stepJob } from "@/server/job-step";

export const POST = action("POST /api/jobs/[id]/reopen", z.unknown(), ({ id, work }) =>
  stepJob(work, "update job set status = 'requested' where id = $1 and status = 'canceled'", id, "This job is already open again."));
