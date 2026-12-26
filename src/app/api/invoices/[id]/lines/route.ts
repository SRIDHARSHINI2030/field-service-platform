import * as z from "zod";
import { lines } from "@/lib/lines";
import { action, Refused } from "@/server/action";
import { CHANGED, step, writeLines } from "@/server/documents";

/** Corrects an invoice that has not been sent yet. */
export const POST = action("POST /api/invoices/[id]/lines", z.object({ seen: z.number().int().min(0), lines }), async ({ id, input, work }) => {
  const saved = await step(work(async (db) => {
    const { rowCount } = await db.query("update invoice set edits = edits + 1 where id = $1 and status = 'draft' and edits = $2", [id, input.seen]);
    if (rowCount) await writeLines(db, "invoice", id, input.lines);
    return rowCount === 1;
  }), CHANGED);
  if (!saved) throw new Refused(409, CHANGED);
  return {};
});
