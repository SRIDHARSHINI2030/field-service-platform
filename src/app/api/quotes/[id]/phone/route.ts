import * as z from "zod";
import { action } from "@/server/action";
import { step } from "@/server/documents";

/** What the customer said on the phone about a quote. */
export const POST = action("POST /api/quotes/[id]/phone", z.object({ accept: z.boolean() }), async ({ id, input, work }) => {
  await step(work((db) => db.query("select app.answer_by_phone($1, $2)", [id, input.accept])), "This quote was answered or replaced in the meantime. Load the page again to see it.");
  return {};
});
