import * as z from "zod";
import { lines } from "@/lib/lines";
import { action, Refused } from "@/server/action";
import { CHANGED, step, writeLines } from "@/server/documents";

const schema = z.object({
  /** How often the draft had been saved when the dispatcher opened it, or null if there was none. */
  seen: z.number().int().min(0).nullable(),
  note: z.string().trim().max(1000, "Please keep it under 1,000 characters."),
  lines,
});

/** Saves the draft of the next quote for a job. */
export const POST = action("POST /api/jobs/[id]/quote", schema, async ({ id, input, work }) => {
  const saved = await step(work(async (db) => {
    const draft = input.seen === null
      ? await db.query<{ id: number }>("insert into quote (branch_id, job_id) select branch_id, id from job where id = $1 returning id", [id])
      : await db.query<{ id: number }>("select id from quote where job_id = $1 and status = 'draft' and edits = $2", [id, input.seen]);
    const quote = draft.rows[0]?.id;
    if (!quote) return false;
    const { rowCount } = await db.query("update quote set note = $2, edits = edits + 1 where id = $1 and status = 'draft' and edits = $3", [quote, input.note, input.seen ?? 0]);
    if (!rowCount) return false;
    await writeLines(db, "quote", quote, input.lines);
    return true;
  }), "This job is over, or a colleague has just started a quote for it. Load the page again to see it.");
  if (!saved) throw new Refused(409, CHANGED);
  return {};
});
