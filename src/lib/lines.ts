// The lines of a quote or an invoice. "units" are minutes for labor and pieces for everything else, and
// prices are whole cents. For labor the price is for one hour.

import * as z from "zod";
import { showMinutes, showMoney } from "./show";

export const line = z.object({
  kind: z.enum(["labor", "part", "other"]),
  partId: z.number().int().positive().nullable(),
  what: z.string().trim().min(1, "Write what it is.").max(200, "Please keep it under 200 characters."),
  units: z.number("Enter how much.").int("Enter whole numbers.").min(1, "Enter how much.").max(100_000, "This is too much."),
  price: z.number("Enter a price.").int().min(0, "Enter a price.").max(10_000_000, "This price is too high."),
});
export const lines = z.array(line).min(1, "Add at least one line.").max(50, "Please keep it under 50 lines.");

export type Line = z.infer<typeof line>;

/** "1 h 35 min at $110.00 an hour" or "2 at $18.50" */
export const showUnits = ({ kind, units, price }: Pick<Line, "kind" | "units" | "price">) =>
  kind === "labor" ? `${showMinutes(units)} at ${showMoney(price)} an hour` : `${units.toLocaleString("en-US")} at ${showMoney(price)}`;

/** The amounts while somebody is typing. What counts is what the database works out when it is saved. */
export function addUp(items: Pick<Line, "kind" | "units" | "price">[], taxRate: number) {
  const amounts = items.map(({ kind, units, price }) => (kind === "labor" ? Math.round((units * price) / 60) : units * price));
  const subtotal = amounts.reduce((sum, amount) => sum + amount, 0);
  // Whole numbers all the way, because 0.06 has no exact value in the computer.
  const tax = Math.floor((subtotal * Math.round(taxRate * 100_000) + 50_000) / 100_000);
  return { amounts, subtotal, tax, total: subtotal + tax };
}
