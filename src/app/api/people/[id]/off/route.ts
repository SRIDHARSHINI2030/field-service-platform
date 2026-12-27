import * as z from "zod";
import { action, Refused } from "@/server/action";
import { notInDemo } from "@/server/demo";
import { peopleStep } from "@/server/people";

export const POST = action("POST /api/people/[id]/off", z.unknown(), async ({ id, work }) => {
  notInDemo();
  const { rows } = await peopleStep(work((db) => db.query<{ done: boolean }>("select app.turn_account($1, false) as done", [id])));
  if (!rows[0]!.done) throw new Refused(404, "This account was not found.");
  return {};
});
