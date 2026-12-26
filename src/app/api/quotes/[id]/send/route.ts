import * as z from "zod";
import { action } from "@/server/action";
import { CHANGED, step } from "@/server/documents";

export const POST = action("POST /api/quotes/[id]/send", z.object({ seen: z.number().int().min(0) }), async ({ id, input, work }) => {
  await step(work((db) => db.query("select app.send_quote($1, $2)", [id, input.seen])), `${CHANGED} A quote over nothing cannot be sent.`);
  return {};
});
