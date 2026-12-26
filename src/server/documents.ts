import "server-only";
import type pg from "pg";
import type { Line } from "@/lib/lines";
import { Refused } from "./action";
import type { Database } from "./database";

export interface Totals { taxRate: string; subtotal: number; tax: number; total: number }
export type ShownLine = Line & { amount: number };

export interface Quote extends Totals {
  id: number; version: number; status: "draft" | "sent" | "accepted" | "declined" | "replaced" | "withdrawn"; note: string; edits: number;
  sentOn: string | null; openedOn: string | null; answeredOn: string | null; lines: ShownLine[];
}
export interface Invoice extends Totals {
  id: number; number: string; status: "draft" | "sent" | "paid" | "void"; edits: number; quoteVersion: number | null; quoteTotal: number | null;
  sentOn: string | null; dueOn: string | null; paidOn: string | null; lines: ShownLine[];
}

const linesOf = (table: "quote" | "invoice", id: string) => `
  (select coalesce(json_agg(json_build_object('kind', l.kind, 'partId', l.part_id, 'what', l.what, 'units', l.units, 'price', l.price_cents, 'amount', l.amount_cents) order by l.position), '[]')
   from ${table}_line l where l.${table}_id = ${id})`;

const QUOTES = `
  select q.id, q.version, q.status, q.note, q.edits, q.tax_rate as "taxRate", q.subtotal_cents as subtotal, q.tax_cents as tax, q.total_cents as total,
         (q.sent_at at time zone b.time_zone)::date as "sentOn", (q.opened_at at time zone b.time_zone)::date as "openedOn",
         (q.answered_at at time zone b.time_zone)::date as "answeredOn", ${linesOf("quote", "q.id")} as lines
  from quote q join branch b on b.id = q.branch_id`;

const INVOICES = `
  select i.id, b.code || '-' || i.number as number, i.status, i.edits, i.tax_rate as "taxRate", i.subtotal_cents as subtotal, i.tax_cents as tax, i.total_cents as total,
         q.version as "quoteVersion", q.total_cents as "quoteTotal",
         (i.sent_at at time zone b.time_zone)::date as "sentOn", i.due_on as "dueOn", (i.paid_at at time zone b.time_zone)::date as "paidOn", ${linesOf("invoice", "i.id")} as lines
  from invoice i join branch b on b.id = i.branch_id left join quote q on q.id = i.quote_id`;

/** The last one first. */
export const quotesOfJob = async (db: Database, job: number) => (await db.query<Quote>(`${QUOTES} where q.job_id = $1 order by q.version desc`, [job])).rows;
export const invoicesOfJob = async (db: Database, job: number) => (await db.query<Invoice>(`${INVOICES} where i.job_id = $1 order by i.id desc`, [job])).rows;
export const quoteById = async (db: Database, id: number | null) => (await db.query<Quote>(`${QUOTES} where q.id = $1`, [id])).rows[0];
export const invoiceById = async (db: Database, id: number | null) => (await db.query<Invoice>(`${INVOICES} where i.id = $1`, [id])).rows[0];

/** Puts these lines in the place of the old ones. The database works out the amounts, the tax and the total. */
export async function writeLines(db: Database, table: "quote" | "invoice", id: number, lines: Line[]) {
  await db.query(`delete from ${table}_line where ${table}_id = $1`, [id]);
  await db.query(
    `insert into ${table}_line (branch_id, ${table}_id, position, kind, part_id, what, units, price_cents)
     select d.branch_id, d.id, l.position, (l.line ->> 'kind')::line_kind, (l.line ->> 'partId')::integer, l.line ->> 'what', (l.line ->> 'units')::integer, (l.line ->> 'price')::integer
     from ${table} d, jsonb_array_elements($2::jsonb) with ordinality l(line, position) where d.id = $1`,
    [id, JSON.stringify(lines)],
  );
}

// What the database answers when somebody else was faster: the job is over, the document has been sent or
// answered, or a second draft was started.
const TOO_LATE = ["FS001", "FS004", "FS005", "23505"];

/** Runs one step and turns "somebody else was faster" into an answer in plain words. */
export async function step<T>(run: Promise<T>, tooLate: string): Promise<T> {
  return run.catch((error: pg.DatabaseError) => {
    throw TOO_LATE.includes(error.code ?? "") ? new Refused(409, tooLate) : error;
  });
}

export const CHANGED = "Somebody else has changed this in the meantime. Load the page again to see it.";
