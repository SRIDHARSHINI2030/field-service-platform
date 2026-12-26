import * as z from "zod";
import { action } from "@/server/action";

/** The customer is looking at the quote. The first time is kept, so that the office knows it has arrived. */
export const POST = action("POST /api/quotes/[id]/open", z.unknown(), async ({ id, work }) => {
  await work((db) => db.query("select app.open_quote($1)", [id]));
  return {};
});
