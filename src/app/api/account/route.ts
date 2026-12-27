import * as z from "zod";
import { action, Refused } from "@/server/action";
import { notInDemo } from "@/server/demo";
import { hashPassword, newPassword } from "@/server/passwords";
import { tryPassword } from "@/server/session";

const schema = z.object({ current: z.string().min(1, "Enter the password you have now.").max(200), password: newPassword });

export const POST = action("POST /api/account", schema, async ({ input, address, work }) => {
  notInDemo();
  const mine = (await work((db) => db.query<{ email: string; password_hash: string }>("select * from app.my_login()"))).rows[0]!;
  if (!(await tryPassword(mine.email, address, input.current, async () => mine.password_hash))) {
    throw new Refused(400, "Please check the marked fields.", { fields: { current: ["This is not the password you have now."] } });
  }
  const changed = await hashPassword(input.password);
  await work((db) => db.query("select app.change_password($1)", [changed]));
  return {};
});
