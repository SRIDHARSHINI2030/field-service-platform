import * as z from "zod";
import { action, Refused } from "@/server/action";

const schema = z.object({
  notes: z.string().trim().min(1, "Write what you did.").max(4000, "Please keep it under 4,000 characters."),
  minutes: z.number("Enter the time you worked.").int().min(1, "Enter the time you worked.").max(1440, "This is more than a day."),
  parts: z
    .array(z.object({ partId: z.number().int().positive(), quantity: z.number().int().min(1).max(999) }))
    .max(50)
    .refine((parts) => new Set(parts.map((part) => part.partId)).size === parts.length, "Each part can be on the list once."),
});

export const POST = action("POST /api/jobs/[id]/finish", schema, async ({ id, input, work }) => {
  await work(async (db) => {
    const { rows } = await db.query<{ branch_id: number }>("select branch_id from job where id = $1 and status = 'started' for no key update", [id]);
    if (!rows[0]) throw new Refused(409, "This job is already finished, or it is no longer yours.");
    for (const { partId, quantity } of input.parts) {
      const { rowCount } = await db.query(
        "insert into job_part (branch_id, job_id, part_id, quantity) select $1, $2, id, $4 from part where id = $3 and offered",
        [rows[0].branch_id, id, partId, quantity],
      );
      if (!rowCount) throw new Refused(400, "Please check the marked fields.", { fields: { parts: ["This part is not on the price list."] } });
    }
    await db.query("update job set status = 'finished', finished_at = now(), worked_minutes = $2, work_notes = $3 where id = $1", [id, input.minutes, input.notes]);
  });
  return {};
});
