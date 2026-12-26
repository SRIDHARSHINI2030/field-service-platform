import * as z from "zod";
import { action, Refused } from "@/server/action";
import { withoutPerson } from "@/server/database";
import { hashPassword, newPassword } from "@/server/passwords";
import { hash, openSession } from "@/server/session";

export const POST = action("POST /api/start", z.object({ code: z.string().max(100), password: newPassword }), async ({ input }) => {
  const code = hash(input.code);
  const known = await withoutPerson("select from app.look_at_link($1)", [code]);
  // Working out a hash takes a third of a second on purpose, so it is only done for a link that is good.
  const person = known.rowCount ? (await withoutPerson<{ id: number | null }>("select app.use_link($1, $2) as id", [code, await hashPassword(input.password)])).rows[0]!.id : null;
  if (!person) throw new Refused(404, "This link does not work any more. It was used already, or it is older than seven days. Please ask for a new one.");
  await openSession(person);
  return {};
});
