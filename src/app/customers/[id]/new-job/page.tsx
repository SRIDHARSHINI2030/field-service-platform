import type { Metadata } from "next";
import { randomUUID } from "node:crypto";
import { Header } from "@/components/header";
import { VisitForm } from "@/components/visit-form";
import { PHONES } from "@/server/phones";
import { forPage, toId } from "@/server/page";

export const metadata: Metadata = { title: "New job" };

export default async function NewJobPage({ params }: PageProps<"/customers/[id]/new-job">) {
  const id = toId((await params).id);
  const { me, data } = await forPage("PAGE /customers/[id]/new-job", async (db) => {
    const kinds = await db.query<{ id: number; name: string }>("select id, name from job_kind order by id");
    const customer = await db.query<{ id: number; today: string; name: string; street: string; city: string; phones: string[] }>(
      `select c.id, (now() at time zone b.time_zone)::date as today, c.name, c.street, c.city, ${PHONES} from customer c join branch b on b.id = c.branch_id where c.id = $1`, [id]);
    return customer.rows[0] ? { kinds: kinds.rows, customer: customer.rows[0] } : null;
  });
  const { kinds, customer } = data;

  return (
    <>
      <Header me={me} />
      <main className="narrow">
        <h1>New job for {customer.name}</h1>
        <p className="quiet">{customer.street}, {customer.city}, {customer.phones.join(" or ")}</p>
        <VisitForm to={`/api/customers/${customer.id}/jobs`} back={`/customers/${customer.id}`} kinds={kinds} today={customer.today} requestKey={randomUUID()}
          words={{ kind: "What is it about?", details: "What did the customer say?", day: "Which day suits the customer?", send: "Save job" }} />
      </main>
    </>
  );
}
