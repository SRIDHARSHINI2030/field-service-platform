import { action, Refused } from "@/server/action";
import { customerForm } from "@/server/customers";
import { isDemo, notInDemo } from "@/server/demo";
import { peopleStep } from "@/server/people";

export const POST = action("POST /api/customers/[id]", customerForm, ({ id, input, work }) =>
  peopleStep(work(async (db) => {
    const { rows } = await db.query<{ account: number | null }>(
      `update customer set name = $2, phone = $3, street = $4, city = $5 where id = $1 returning user_id as account`,
      [id, input.name, input.phone, input.street, input.city],
    );
    if (!rows[0]) throw new Refused(404, "This customer was not found.");
    if (isDemo && rows[0].account && input.email) {
      const same = await db.query("select from app_user where id = $1 and email = lower($2)", [rows[0].account, input.email]);
      if (!same.rowCount) notInDemo();
    }
    if (input.email) await db.query("select app.set_customer_email($1, $2)", [id, input.email]);
    else if (rows[0].account) throw new Refused(400, "Please check the marked fields.", { fields: { email: ["This customer signs in with an address. It can be changed, but not taken away."] } });
    return {};
  })));
