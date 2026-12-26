import * as z from "zod";
import { action, Refused } from "@/server/action";
import { partForm, partStep } from "@/server/parts";

export const POST = action("POST /api/settings/parts/[id]", partForm.extend({ offered: z.boolean() }), async ({ id, input, work }) => {
  const { rowCount } = await partStep(work((db) => db.query("update part set name = $2, price_cents = $3, offered = $4 where id = $1", [id, input.name, input.price, input.offered])));
  if (!rowCount) throw new Refused(404, "This part was not found.");
  return {};
});
