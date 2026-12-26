import * as z from "zod";
import { action } from "@/server/action";
import { emailAddress, makeLink, peopleStep, personName } from "@/server/people";

const schema = z.object({
  name: personName,
  email: emailAddress,
  role: z.enum(["dispatcher", "technician"], "Choose what the person does."),
  branchId: z.number("Choose a branch.").int().positive().max(32767),
});

export const POST = action("POST /api/people", schema, ({ input, origin, work }) =>
  peopleStep(work(async (db) => {
    const { rows } = await db.query<{ id: number }>("select app.add_staff($1, $2, $3, $4::smallint) as id", [input.name, input.email, input.role, input.branchId]);
    return makeLink(db, rows[0]!.id, origin);
  })));
