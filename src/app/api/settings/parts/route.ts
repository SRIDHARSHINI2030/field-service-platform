import { action } from "@/server/action";
import { partForm, partStep } from "@/server/parts";

export const POST = action("POST /api/settings/parts", partForm, async ({ input, work }) => {
  await partStep(work((db) => db.query("insert into part (name, price_cents) values ($1, $2)", [input.name, input.price])));
  return {};
});
