import * as z from "zod";
import { action, Refused } from "@/server/action";
import { notInDemo } from "@/server/demo";
import { emailAddress, peopleStep, personName } from "@/server/people";

const schema = z.object({ name: personName, email: emailAddress });

export const POST = action("POST /api/people/[id]", schema, async ({ id, input, work }) => {
  notInDemo();
  const { rows } = await peopleStep(work((db) => db.query<{ done: boolean }>("select app.change_person($1, $2, $3) as done", [id, input.name, input.email])));
  if (!rows[0]!.done) throw new Refused(404, "This account was not found.");
  return {};
});
