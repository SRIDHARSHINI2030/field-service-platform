import * as z from "zod";
import { action, Refused } from "@/server/action";
import { CHANGED } from "@/server/documents";

/** Throws a draft away. What was sent stays. */
export const POST = action("POST /api/quotes/[id]/drop", z.object({ seen: z.number().int().min(0) }), async ({ id, input, work }) => {
  const { rowCount } = await work((db) => db.query("delete from quote where id = $1 and status = 'draft' and edits = $2", [id, input.seen]));
  if (!rowCount) throw new Refused(409, CHANGED);
  return {};
});
