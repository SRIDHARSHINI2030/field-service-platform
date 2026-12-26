import * as z from "zod";

/** Which technician, and when, on the clock of the branch. */
export const slot = z.object({
  technicianId: z.number().int().positive(),
  day: z.iso.date("Choose a day."),
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Choose a time."),
});
