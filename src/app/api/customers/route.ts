import { action } from "@/server/action";
import { customerForm } from "@/server/customers";
import { peopleStep } from "@/server/people";

export const POST = action("POST /api/customers", customerForm, ({ input, work }) =>
  peopleStep(work(async (db, me) => {
    const { rows } = await db.query<{ id: number }>(
      "insert into customer (branch_id, name, phone, street, city) values ($1, $2, $3, $4, $5) returning id",
      [me.branchId, input.name, input.phone, input.street, input.city],
    );
    if (input.email) await db.query("select app.set_customer_email($1, $2)", [rows[0]!.id, input.email]);
    return rows[0]!;
  })));
