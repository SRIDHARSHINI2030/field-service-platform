import { action, Refused } from "@/server/action";
import { customerForm } from "@/server/customers";
import { peopleStep } from "@/server/people";
import { savePhone } from "@/server/phones";

export const POST = action("POST /api/customers/[id]", customerForm, ({ id, input, work }) =>
  peopleStep(work(async (db) => {
    const { rows } = await db.query<{ account: number | null }>(
      `update customer set name = $2, street = $3, city = $4 where id = $1 returning user_id as account`,
      [id, input.name, input.street, input.city],
    );
    if (!rows[0]) throw new Refused(404, "This customer was not found.");
    await savePhone(db, id, 1, input.phone);
    if (input.secondPhone !== undefined) await savePhone(db, id, 2, input.secondPhone);
    if (input.email) await db.query("select app.set_customer_email($1, $2)", [id, input.email]);
    else if (rows[0].account) throw new Refused(400, "Please check the marked fields.", { fields: { email: ["This customer signs in with an address. It can be changed, but not taken away."] } });
    return {};
  })));
