import * as z from "zod";
import { action, Refused } from "@/server/action";
import { notInDemo } from "@/server/demo";
import { makeLink } from "@/server/people";

export const POST = action("POST /api/customers/[id]/link", z.unknown(), ({ id, origin, work }) => {
  notInDemo();
  return work(async (db) => {
    const { rows } = await db.query<{ account: number | null }>("select user_id as account from customer where id = $1", [id]);
    if (!rows[0]?.account) throw new Refused(404, "This customer has no email address yet.");
    return makeLink(db, rows[0].account, origin);
  });
});
