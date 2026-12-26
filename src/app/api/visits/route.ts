import * as z from "zod";
import { action, Refused } from "@/server/action";

const schema = z.object({
  kindId: z.number("Choose what is wrong.").int().positive(),
  details: z.string().trim().max(1000, "Please keep it under 1,000 characters."),
  wantedOn: z.iso.date("Choose a day."),
  wantedPart: z.enum(["morning", "afternoon", "any"]),
  requestKey: z.uuid(),
});

export const POST = action("POST /api/visits", schema, async ({ input, work }) => {
  const saved = await work(async (db, me) => {
    const kind = await db.query("select from job_kind where id = $1 and customers_pick", [input.kindId]);
    const day = await db.query("select from branch where $1::date >= (now() at time zone time_zone)::date", [input.wantedOn]);
    if (!kind.rowCount) return "kind";
    if (!day.rowCount) return "day";
    // The key is made when the form opens. Sending the form twice, after a lost connection for
    // example, does not make a second job.
    await db.query(
      `insert into job (branch_id, customer_id, kind_id, details, wanted_on, wanted_part, request_key)
       values ($1, $2, $3, $4, $5, $6, $7) on conflict (customer_id, request_key) do nothing`,
      [me.branchId, me.customerId, input.kindId, input.details, input.wantedOn, input.wantedPart, input.requestKey],
    );
    return "saved";
  });
  if (saved === "kind") throw new Refused(400, "Please check the marked fields.", { fields: { kindId: ["Choose what is wrong."] } });
  if (saved === "day") throw new Refused(400, "Please check the marked fields.", { fields: { wantedOn: ["Choose today or a later day."] } });
  return {};
});
