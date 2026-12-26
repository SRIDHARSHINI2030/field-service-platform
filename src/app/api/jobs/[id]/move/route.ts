import * as z from "zod";
import { slot } from "@/lib/slot";
import { action } from "@/server/action";
import { moveBooking } from "@/server/booking";
import { bookOrExplain } from "@/server/explain-booking";

const schema = slot.extend({ version: z.number().int().positive() });

export const POST = action("POST /api/jobs/[id]/move", schema, ({ id, input: { version, ...where }, work }) =>
  bookOrExplain(work, id, where, (db) => moveBooking(db, id, version, where), {
    not: "Not moved.",
    changed: "Not moved. The work on this job has started.",
    nothing: "Not moved. Someone else has changed this booking. The board shows where it is now.",
  }));
