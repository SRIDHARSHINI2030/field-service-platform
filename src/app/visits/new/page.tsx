import type { Metadata } from "next";
import { randomUUID } from "node:crypto";
import { Header } from "@/components/header";
import { VisitForm } from "@/components/visit-form";
import { PHONES } from "@/server/phones";
import { forPage } from "@/server/page";

export const metadata: Metadata = { title: "Ask for a visit" };

export default async function NewVisitPage() {
  const { me, data } = await forPage("PAGE /visits/new", async (db) => {
    const kinds = await db.query<{ id: number; name: string }>("select id, name from job_kind where customers_pick order by id");
    const here = await db.query<{ today: string; street: string; city: string; phones: string[] }>(
      `select (now() at time zone b.time_zone)::date as today, c.street, c.city, ${PHONES} from customer c join branch b on b.id = c.branch_id`);
    return here.rows[0] ? { kinds: kinds.rows, here: here.rows[0] } : null;
  });

  return (
    <>
      <Header me={me} />
      <main className="narrow">
        <h1>Ask for a visit</h1>
        <p className="quiet">We come to {data.here.street}, {data.here.city}, and call {data.here.phones.join(" or ")} if there is a question.</p>
        <VisitForm to="/api/visits" back="/visits" kinds={data.kinds} today={data.here.today} requestKey={randomUUID()}
          words={{ kind: "What is wrong?", details: "Tell us more", day: "Which day suits you?", send: "Send request" }} />
      </main>
    </>
  );
}
