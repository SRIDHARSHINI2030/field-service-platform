import * as z from "zod";
import { action, Refused } from "@/server/action";
import { loadBoard } from "@/server/board";

const schema = z.object({ branch: z.coerce.number().int().positive().max(32767).optional(), day: z.iso.date().optional(), job: z.coerce.number().int().positive().optional() });

export const GET = action("GET /api/board", schema, async ({ input, work }) => {
  const board = await work((db) => loadBoard(db, input));
  if (!board) throw new Refused(404, "This branch was not found.");
  return board;
});
