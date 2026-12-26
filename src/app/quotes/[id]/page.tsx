import type { Metadata } from "next";
import Link from "next/link";
import { Document } from "@/components/document";
import { Header } from "@/components/header";
import { StepButton } from "@/components/step-button";
import { showDate } from "@/lib/show";
import { quoteById } from "@/server/documents";
import { forPage, toId } from "@/server/page";
import { Opened } from "./opened";

export const metadata: Metadata = { title: "Quote" };

export default async function QuotePage({ params }: PageProps<"/quotes/[id]">) {
  const id = toId((await params).id);
  const { me, data } = await forPage("PAGE /quotes/[id]", async (db) => {
    const quote = await quoteById(db, id);
    if (!quote) return null;
    const { rows } = await db.query<{ job: string; newer: number | null }>(
      `select 'J-' || j.number || ', ' || k.name as job, (select n.id from quote n where n.job_id = j.id and n.version > q.version order by n.version desc limit 1) as newer
       from quote q join job j on j.id = q.job_id join job_kind k on k.id = j.kind_id where q.id = $1`, [id]);
    return { quote, ...rows[0]! };
  });
  const { quote, job, newer } = data;

  return (
    <>
      <Header me={me} />
      <main className="narrow">
        <p><Link href="/visits">Back to my visits</Link></p>
        <h1>Quote {quote.version}</h1>
        <p className="quiet">{job}, sent {showDate(quote.sentOn!)}</p>
        {quote.status === "sent" && <Opened quoteId={quote.id} />}
        {quote.status === "accepted" && <p><strong>You accepted this quote on {showDate(quote.answeredOn!)}.</strong> We will bill what it says.</p>}
        {quote.status === "declined" && <p><strong>You declined this quote on {showDate(quote.answeredOn!)}.</strong></p>}
        {quote.status === "withdrawn" && <p><strong>This quote is no longer valid.</strong></p>}
        {quote.status === "replaced" && <p><strong>There is a newer quote for this visit.</strong> {newer && <Link href={`/quotes/${newer}`}>Open it</Link>}</p>}
        <Document {...quote} />
        {quote.note && <p style={{ whiteSpace: "pre-line", marginTop: 12 }}>{quote.note}</p>}
        <div className="chips" style={{ marginTop: 20 }}>
          {quote.status === "sent" && (
            <>
              <StepButton to={`/api/quotes/${quote.id}/answer`} body={{ accept: true }}>Accept</StepButton>
              <StepButton second to={`/api/quotes/${quote.id}/answer`} body={{ accept: false }}>Decline</StepButton>
            </>
          )}
          <a className="button second" href={`/api/quotes/${quote.id}/pdf`} target="_blank">Open as PDF</a>
        </div>
      </main>
    </>
  );
}
