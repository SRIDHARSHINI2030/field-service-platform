import { action } from "@/server/action";
import { customerForm } from "@/server/customers";
import { peopleStep } from "@/server/people";
import { savePhone } from "@/server/phones";

export const POST = action("POST /api/customers", customerForm, ({ input, work }) =>
  peopleStep(work(async (db, me) => {
    const { rows } = await db.query<{ id: number }>(
      "insert into customer (branch_id, name, phone, street, city) values ($1, $2, $3, $4, $5) returning id",
      [me.branchId, input.name, input.phone, input.street, input.city],
    );
    if (input.secondPhone) await savePhone(db, rows[0]!.id, 2, input.secondPhone);
    if (input.email) await db.query("select app.set_customer_email($1, $2)", [rows[0]!.id, input.email]);
    return rows[0]!;
  })));
