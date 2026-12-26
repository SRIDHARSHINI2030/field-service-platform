import type { Metadata } from "next";
import { randomUUID } from "node:crypto";
import { Header } from "@/components/header";
import { forPage } from "@/server/page";
import { VisitForm } from "./visit-form";

export const metadata: Metadata = { title: "Ask for a visit" };

export default async function NewVisitPage() {
  const { me, data } = await forPage("PAGE /visits/new", async (db) => {
    const kinds = await db.query<{ id: number; name: string }>("select id, name from job_kind where customers_pick order by id");
    const here = await db.query<{ today: string; street: string; city: string; phone: string }>(
      "select (now() at time zone b.time_zone)::date as today, c.street, c.city, c.phone from customer c join branch b on b.id = c.branch_id");
    return here.rows[0] ? { kinds: kinds.rows, here: here.rows[0] } : null;
  });

  return (
    <>
      <Header me={me} />
      <main className="narrow">
        <h1>Ask for a visit</h1>
        <p className="quiet">We come to {data.here.street}, {data.here.city}, and call {data.here.phone} if there is a question.</p>
        <VisitForm kinds={data.kinds} today={data.here.today} requestKey={randomUUID()} />
      </main>
    </>
  );
}
