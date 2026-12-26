import type pg from "pg";
import { as, type newDatabase } from "./fixture.ts";

type Database = Awaited<ReturnType<typeof newDatabase>>;
export type Line = ["labor", minutes: number, price: number] | ["part", name: string, count: number, price: number] | ["other", name: string, count: number, price: number];

/** The steps in the life of a job, each done by the person who does it in real life. */
export function jobs(db: Database) {
  const key = (name: string) => db.people.find((person) => person.email === `${name}@example.com`)!.key;
  const run = <T extends pg.QueryResultRow>(name: string, sql: string, values: unknown[]) => as(db.web, key(name), async (client) => (await client.query<T>(sql, values)).rows);

  async function addLines(client: pg.ClientBase, table: "quote" | "invoice", branch: number, id: number, lines: Line[]) {
    for (const [i, line] of lines.entries()) {
      const [kind, what, units, price] = line[0] === "labor" ? ["labor", "Labor", line[1], line[2]] : line;
      await client.query(
        `insert into ${table}_line (branch_id, ${table}_id, position, kind, part_id, what, units, price_cents)
         values ($1, $2, $3, $4::line_kind, (select id from part where name = $5::text and $4::line_kind = 'part'), $5::text, $6, $7)`,
        [branch, id, i + 1, kind, what, units, price],
      );
    }
  }

  return {
    key,

    /** A job for customer A of the branch, booked for technician A on the day after their last one, from 2031 on. */
    async booked(branch: number) {
      const { rows } = await db.admin.query("insert into job (branch_id, customer_id, kind_id) select $1, min(id), 1 from customer where branch_id = $1 returning id", [branch]);
      const id = rows[0].id as number;
      await db.admin.query(
        `insert into booking (branch_id, job_id, technician_id, starts_at, ends_at)
         select $1, $2, t.id, d.at, d.at + interval '2 hours' from (select min(id) as id from technician where branch_id = $1) t
         cross join lateral (select greatest(max(starts_at), '2031-01-01 12:00Z') + interval '1 day' as at from booking where technician_id = t.id) d`,
        [branch, id],
      );
      return id;
    },

    start: (branch: number, job: number) => run(`technician.a${branch}`, "update job set status = 'started', started_at = now() where id = $1", [job]),

    finish: (branch: number, job: number, minutes: number, parts: [part: number, quantity: number][] = [], notes = "Done") =>
      as(db.web, key(`technician.a${branch}`), async (client) => {
        for (const [part, quantity] of parts) await client.query("insert into job_part (branch_id, job_id, part_id, quantity) values ($1, $2, $3, $4)", [branch, job, part, quantity]);
        return (await client.query("update job set status = 'finished', finished_at = now(), worked_minutes = $2, work_notes = $3 where id = $1", [job, minutes, notes])).rowCount;
      }),

    draftQuote: (branch: number, job: number, lines: Line[]) =>
      as(db.web, key(`dispatcher.a${branch}`), async (client) => {
        const { rows } = await client.query("insert into quote (branch_id, job_id) values ($1, $2) returning id", [branch, job]);
        await addLines(client, "quote", branch, rows[0].id, lines);
        return rows[0].id as number;
      }),

    sendQuote: (branch: number, quote: number) => run(`dispatcher.b${branch}`, "select app.send_quote($1, 0)", [quote]),
    answer: (branch: number, quote: number, accept: boolean) => run(`customer.a${branch}`, "select app.answer_quote($1, $2)", [quote, accept]),

    async invoiceOf(job: number) {
      const { rows } = await db.admin.query(
        `select id, status, quote_id as "quoteId", subtotal_cents as subtotal, tax_cents as tax, total_cents as total,
                (select sum(amount_cents) from invoice_line where invoice_id = invoice.id) as lines
         from invoice where job_id = $1 and status <> 'void'`, [job]);
      return rows[0] as { id: number; status: string; quoteId: number | null; subtotal: number; tax: number; total: number; lines: number };
    },

    sendInvoice: (branch: number, invoice: number) => run(`dispatcher.a${branch}`, "select app.send_invoice($1, (select edits from invoice where id = $1))", [invoice]),
    addLines,
  };
}
