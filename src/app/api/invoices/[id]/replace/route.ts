import * as z from "zod";
import { action } from "@/server/action";
import { checkoutToAskAbout, closeCheckout } from "@/server/cards";
import { step } from "@/server/documents";

/** Cancels a sent invoice and makes a copy of it that can be corrected. */
export const POST = action("POST /api/invoices/[id]/replace", z.unknown(), async ({ id, work }) => {
  const checkout = await step(work(async (db) => {
    await db.query("select app.replace_invoice($1)", [id]);
    return checkoutToAskAbout(db, id);
  }), "This invoice was paid or canceled in the meantime. Load the page again to see it.");
  if (checkout) await closeCheckout(checkout);
  return {};
});
