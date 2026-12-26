import * as z from "zod";
import { action } from "@/server/action";
import { step } from "@/server/documents";

/** Takes back a payment that the office has written down by mistake. Card payments stay. */
export const POST = action("POST /api/invoices/[id]/not-paid", z.unknown(), async ({ id, work }) => {
  await step(work((db) => db.query("select app.take_back_payment($1)", [id])), "Only a payment that the office wrote down can be taken back.");
  return {};
});
