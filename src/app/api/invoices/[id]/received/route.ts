import pg from "pg";
import * as z from "zod";
import { action, Refused } from "@/server/action";
import { checkoutToAskAbout, closeCheckout } from "@/server/cards";
import { step } from "@/server/documents";

const schema = z.object({ how: z.enum(["check", "cash", "bank transfer"], "Choose how it was paid."), day: z.iso.date("Choose the day.") });

/** Writes down a payment that did not come by card. */
export const POST = action("POST /api/invoices/[id]/received", schema, async ({ id, input, work }) => {
  const received = work(async (db) => {
    await db.query("select app.receive_payment($1, $2, $3)", [id, input.how, input.day]);
    return checkoutToAskAbout(db, id);
  }).catch((error: unknown) => {
    if (error instanceof pg.DatabaseError && error.code === "FS007") {
      throw new Refused(400, "Please check the marked fields.", { fields: { day: ["Choose a day between the day it was sent and today."] } });
    }
    throw error;
  });
  const checkout = await step(received, "This invoice was paid or canceled in the meantime. Load the page again to see it.");
  // The customer may still have the card company's page open and must not pay a second time.
  if (checkout) await closeCheckout(checkout);
  return {};
});
