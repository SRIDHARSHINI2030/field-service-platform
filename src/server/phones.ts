import "server-only";
import type { Database } from "./database";

/** For a query in which the customer is called c. The first number is the one to try first. */
export const PHONES = "array(select number from customer_phone where customer_id = c.id order by place) as phones";

/** Writes a number to its place, or takes it away if it is empty. Always after the customer, never before: see db/015_second_phone_add.sql. */
export async function savePhone(db: Database, customer: number, place: 1 | 2, number: string) {
  if (!number) return db.query("delete from customer_phone where customer_id = $1 and place = $2", [customer, place]);
  return db.query(
    `insert into customer_phone (branch_id, customer_id, place, number) select branch_id, id, $2, $3 from customer where id = $1
     on conflict (customer_id, place) do update set number = excluded.number`,
    [customer, place, number],
  );
}
