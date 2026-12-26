import * as z from "zod";
import { action, Refused } from "@/server/action";
import { withoutPerson } from "@/server/database";
import { hash } from "@/server/session";

/** Whose link this is, so that the page can greet the person before a password is chosen. */
export const POST = action("POST /api/start/look", z.object({ code: z.string().max(100) }), async ({ input }) => {
  const { rows } = await withoutPerson<{ name: string; email: string }>("select name, email from app.look_at_link($1)", [hash(input.code)]);
  if (!rows[0]) throw new Refused(404, "This link does not work any more. It was used already, or it is older than seven days. Please ask for a new one.");
  return rows[0];
});
