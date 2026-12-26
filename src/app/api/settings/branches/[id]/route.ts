import * as z from "zod";
import { action, Refused } from "@/server/action";

const schema = z.object({
  /** In percent with up to three digits after the point, for example 8.875. */
  tax: z.number("Enter the tax in percent.").min(0, "Enter the tax in percent.").max(25, "This is too high for a sales tax.").multipleOf(0.001, "Use three digits after the point at most."),
  labor: z.number("Enter the price of an hour.").int().min(1, "Enter the price of an hour.").max(100_000, "This price is too high."),
  travel: z.number("Enter the minutes.").int("Enter whole minutes.").min(0, "Enter the minutes.").max(240, "Please keep it under 4 hours."),
});

export const POST = action("POST /api/settings/branches/[id]", schema, async ({ id, input, work }) => {
  const { rowCount } = await work((db) =>
    db.query("update branch set tax_rate = $2::numeric / 100, labor_cents_per_hour = $3, travel_minutes = $4 where id = $1", [id, input.tax, input.labor, input.travel]));
  if (!rowCount) throw new Refused(404, "This branch was not found.");
  return {};
});
