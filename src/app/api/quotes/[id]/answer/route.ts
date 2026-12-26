import * as z from "zod";
import { action } from "@/server/action";
import { step } from "@/server/documents";

export const POST = action("POST /api/quotes/[id]/answer", z.object({ accept: z.boolean() }), async ({ id, input, work }) => {
  await step(work((db) => db.query("select app.answer_quote($1, $2)", [id, input.accept])),
    "This quote can no longer be answered. There may be a newer one. Please look under My visits.");
  return {};
});
