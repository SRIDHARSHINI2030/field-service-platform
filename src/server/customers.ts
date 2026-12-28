import "server-only";
import * as z from "zod";
import { Refused } from "./action";
import type { Database } from "./database";
import { emailAddress, personName } from "./people";

const phoneNumber = z.string().trim().regex(/^[\d ()+.-]{7,25}$/, "Enter a phone number.");

export const customerForm = z.object({
  name: personName,
  phone: phoneNumber,
  // The form of the next version sends this one. It may arrive here while both versions are in use.
  secondPhone: z.union([z.literal(""), phoneNumber]).optional(),
  street: z.string().trim().min(1, "Enter the street and number.").max(200, "Please keep it under 200 characters."),
  city: z.string().trim().min(1, "Enter the city.").max(100, "Please keep it under 100 characters."),
  email: z.union([z.literal(""), emailAddress]),
});

export const visitForm = z.object({
  kindId: z.number("Choose what is wrong.").int().positive(),
  details: z.string().trim().max(1000, "Please keep it under 1,000 characters."),
  wantedOn: z.iso.date("Choose a day."),
  wantedPart: z.enum(["morning", "afternoon", "any"]),
  requestKey: z.uuid(),
});

const wrong = (field: string, message: string) => new Refused(400, "Please check the marked fields.", { fields: { [field]: [message] } });

/** Saves a request for a visit and gives its number. Used by customers for themselves and by the office for a phone call. */
export async function askForVisit(db: Database, customer: number, input: z.infer<typeof visitForm>, byOffice: boolean) {
  const place = (await db.query<{ branch: number; late: boolean }>(
    `select c.branch_id as branch, $2::date < (now() at time zone b.time_zone)::date as late from customer c join branch b on b.id = c.branch_id where c.id = $1`,
    [customer, input.wantedOn],
  )).rows[0];
  if (!place) throw new Refused(404, "This customer was not found.");
  if (place.late) throw wrong("wantedOn", "Choose today or a later day.");
  const kind = await db.query("select from job_kind where id = $1 and (customers_pick or $2)", [input.kindId, byOffice]);
  if (!kind.rowCount) throw wrong("kindId", "Choose what is wrong.");
  // The key is made when the form opens. Sending the form twice, after a lost connection for example, does
  // not make a second job.
  await db.query(
    `insert into job (branch_id, customer_id, kind_id, details, wanted_on, wanted_part, request_key)
     values ($1, $2, $3, $4, $5, $6, $7) on conflict (customer_id, request_key) do nothing`,
    [place.branch, customer, input.kindId, input.details, input.wantedOn, input.wantedPart, input.requestKey],
  );
  return (await db.query<{ id: number }>("select id from job where customer_id = $1 and request_key = $2", [customer, input.requestKey])).rows[0]!;
}
