import * as z from "zod";
import { slot } from "@/lib/slot";
import { action } from "@/server/action";
import { saveBooking } from "@/server/booking";
import { bookOrExplain } from "@/server/explain-booking";

const schema = slot.extend({ jobId: z.number().int().positive() });

export const POST = action("POST /api/bookings", schema, ({ input: { jobId, ...where }, work }) =>
  bookOrExplain(work, jobId, where, (db) => saveBooking(db, jobId, where), {
    not: "Not booked.",
    changed: "This job is already booked.",
    nothing: "This job was not found.",
  }));
