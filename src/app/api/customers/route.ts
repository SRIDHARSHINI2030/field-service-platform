import { action } from "@/server/action";
import { customerForm } from "@/server/customers";
import { peopleStep } from "@/server/people";
import { savePhone } from "@/server/phones";

export const POST = action("POST /api/customers", customerForm, ({ input, work }) =>
  peopleStep(work(async (db, me) => {
    const { rows } = await db.query<{ id: number }>(
      "insert into customer (branch_id, name, street, city) values ($1, $2, $3, $4) returning id",
      [me.branchId, input.name, input.street, input.city],
    );
    await savePhone(db, rows[0]!.id, 1, input.phone);
    if (input.secondPhone) await savePhone(db, rows[0]!.id, 2, input.secondPhone);
    if (input.email) await db.query("select app.set_customer_email($1, $2)", [rows[0]!.id, input.email]);
    return rows[0]!;
  })));
