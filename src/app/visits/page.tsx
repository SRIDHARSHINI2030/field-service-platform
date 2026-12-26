import type { Metadata } from "next";
import Link from "next/link";
import { Header } from "@/components/header";
import { KeepFresh } from "@/components/keep-fresh";
import { showDate, showDay, showMoney, showTime } from "@/lib/show";
import { forPage } from "@/server/page";

export const metadata: Metadata = { title: "My visits" };

interface Visit { id: number; number: number; kind: string; status: string; wantedOn: string | null; day: string | null; starts: string | null; doneOn: string | null;   quotes: { id: number; version: number; status: string; total: number }[]; invoices: { id: number; number: string; status: string; total: number; dueOn: string }[] }

function say(visit: Visit) {
  if (visit.status === "requested") return "We have your request and will find a time.";
  if (visit.status === "booked") return `Booked for ${showDay(visit.day!)} at ${showTime(visit.starts!)}`;
  if (visit.status === "started") return "The technician is working on it.";
  if (visit.status === "finished") return `Done on ${showDay(visit.doneOn!)}, ${visit.doneOn!.slice(0, 4)}`;
  return "Canceled";
}

export default async function VisitsPage() {
  const { me, data: visits } = await forPage("PAGE /visits", async (db) => {
    const { rows } = await db.query<Visit>(`
      select j.id, j.number, k.name as kind, j.status, j.wanted_on as "wantedOn",
             (b.starts_at at time zone r.time_zone)::date as day, to_char(b.starts_at at time zone r.time_zone, 'HH24:MI') as starts,
             (j.finished_at at time zone r.time_zone)::date as "doneOn",
             (select coalesce(json_agg(json_build_object('id', q.id, 'version', q.version, 'status', q.status, 'total', q.total_cents) order by q.version desc), '[]')
              from quote q where q.job_id = j.id and q.status in ('sent', 'accepted')) as quotes,
             (select coalesce(json_agg(json_build_object('id', i.id, 'number', r.code || '-' || i.number, 'status', i.status, 'total', i.total_cents, 'dueOn', i.due_on)), '[]')
              from invoice i where i.job_id = j.id and i.status <> 'void') as invoices
      from job j join job_kind k on k.id = j.kind_id join branch r on r.id = j.branch_id
      left join booking b on b.job_id = j.id
      order by j.requested_at desc limit 50`);
    return rows;
  });

  return (
    <>
      <Header me={me} />
      <KeepFresh />
      <main className="narrow">
        <div className="top">
          <h1>My visits</h1>
          <Link className="button" href="/visits/new">Ask for a visit</Link>
        </div>
        {visits.length === 0 && <p style={{ marginTop: 16 }}>You have not asked for a visit yet.</p>}
        <ul className="cards">
          {visits.map((visit) => (
            <li key={visit.id} className="card">
              <strong>{visit.kind}</strong> <span className="quiet">J-{visit.number}</span>
              <br />{say(visit)}
              {visit.quotes.map((quote) => (
                <p key={quote.id} style={{ margin: "8px 0 0" }}>
                  <Link href={`/quotes/${quote.id}`}>Quote {quote.version}, {showMoney(quote.total)}</Link>{quote.status === "sent" ? ": please answer" : ": accepted"}
                </p>
              ))}
              {visit.invoices.map((invoice) => (
                <p key={invoice.id} style={{ margin: "8px 0 0" }}>
                  <Link href={`/invoices/${invoice.id}`}>Invoice {invoice.number}, {showMoney(invoice.total)}</Link>{invoice.status === "paid" ? ": paid" : `: to pay by ${showDate(invoice.dueOn)}`}
                </p>
              ))}
            </li>
          ))}
        </ul>
      </main>
    </>
  );
}
