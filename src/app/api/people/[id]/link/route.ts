import * as z from "zod";
import { action } from "@/server/action";
import { makeLink } from "@/server/people";

export const POST = action("POST /api/people/[id]/link", z.unknown(), ({ id, origin, work }) => work((db) => makeLink(db, id, origin)));
