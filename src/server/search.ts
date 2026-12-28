import "server-only";
import type { Database } from "./database";
import { PHONES } from "./phones.ts";

export interface Found {
  customerId: number;
  name: string;
  phones: string[];
  street: string;
  city: string;
  jobs: { id: number; number: number; kind: string; status: string; day: string | null }[];
}

const CUSTOMERS_SHOWN = 20;
const JOBS_SHOWN = 5;

/**
 * Finds jobs by their number and customers by name, street or phone. The words may come in any order,
 * and all of them must match. The row rules keep the search inside the person's own branch.
 */
export async function search(db: Database, text: string): Promise<{ found: Found[]; more: boolean }> {
  const number = /^(?:[a-z]-?)?(\d{5,9})$/i.exec(text.trim())?.[1];
  // A phone number is found however it is written, here and on the customer's card.
  const digits = /^[\d ()+.-]+$/.test(text) ? text.replace(/\D/g, "") : "";
  const words = text.trim().split(/\s+/).slice(0, 6).map((word) => `%${word.replace(/[\\%_]/g, "\\$&")}%`);
  const { rows } = await db.query<Found>(
    `with hit as (
       select c.id, 1 as rank from job j join customer c on c.id = j.customer_id where j.number = $2::integer
       union all
       select c.id, 1 from invoice i join customer c on c.id = i.customer_id where i.number = $2::integer
       union all
       select customer_id, 2 from customer_phone where $3::text <> '' and translate(number, ' ()+.-', '') like '%' || $3 || '%'
       union all
       select c.id, 2 from customer c
       left join (select customer_id, string_agg(number || ' ' || replace(number, ' ', ''), ' ') as numbers from customer_phone group by customer_id) p on p.customer_id = c.id
       where concat_ws(' ', c.name, c.street, p.numbers) ilike all ($1::text[])
     ), best as (
       select id, min(rank) as rank from hit group by id
     )
     select c.id as "customerId", c.name, ${PHONES}, c.street, c.city, coalesce(j.list, '[]') as jobs
     from best join customer c on c.id = best.id
     left join lateral (
       select json_agg(one) as list from (
         select j.id, j.number, k.name as kind, j.status, coalesce((j.finished_at at time zone b.time_zone)::date, j.wanted_on) as day
         from job j join job_kind k on k.id = j.kind_id join branch b on b.id = j.branch_id
         where j.customer_id = c.id
         order by j.number = $2::integer desc nulls last, j.requested_at desc limit ${JOBS_SHOWN}
       ) one
     ) j on true
     order by best.rank, c.name, c.id limit ${CUSTOMERS_SHOWN + 1}`,
    [words, number ?? null, digits.length < 4 ? "" : digits],
  );
  return { found: rows.slice(0, CUSTOMERS_SHOWN), more: rows.length > CUSTOMERS_SHOWN };
}
