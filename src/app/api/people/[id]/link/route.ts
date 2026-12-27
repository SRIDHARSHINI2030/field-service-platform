import * as z from "zod";
import { action } from "@/server/action";
import { notInDemo } from "@/server/demo";
import { makeLink } from "@/server/people";

export const POST = action("POST /api/people/[id]/link", z.unknown(), ({ id, origin, work }) => {
  notInDemo();
  return work((db) => makeLink(db, id, origin));
});
