import { action } from "@/server/action";
import { askForVisit, visitForm } from "@/server/customers";

export const POST = action("POST /api/visits", visitForm, async ({ input, work }) => {
  await work((db, me) => askForVisit(db, me.customerId!, input, false));
  return {};
});
