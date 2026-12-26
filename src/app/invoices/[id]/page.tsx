import type { Metadata } from "next";
import Link from "next/link";
import { Document } from "@/components/document";
import { Header } from "@/components/header";
import { KeepFresh } from "@/components/keep-fresh";
import { showDate, showMoney } from "@/lib/show";
import { askAboutPayment, checkoutToAskAbout } from "@/server/cards";
import type { Database } from "@/server/database";
import { invoiceById } from "@/server/documents";
import { forPage, toId } from "@/server/page";
import { PayButton } from "./pay-button";

export const metadata: Metadata = { title: "Invoice" };

export default async function InvoicePage({ params, searchParams }: PageProps<"/invoices/[id]">) {
  const id = toId((await params).id);
  const back = (await searchParams).back !== undefined;
  const load = async (db: Database) => {
    const invoice = await invoiceById(db, id);
    if (!invoice) return null;
    const { rows } = await db.query<{ job: string; street: string; doneOn: string }>(
      `select k.name as job, c.street, (j.finished_at at time zone b.time_zone)::date as "doneOn"
       from invoice i join job j on j.id = i.job_id join job_kind k on k.id = j.kind_id join customer c on c.id = i.customer_id join branch b on b.id = i.branch_id where i.id = $1`, [id]);
    return { invoice, checkout: await checkoutToAskAbout(db, invoice.id), ...rows[0]! };
  };
  let { me, data } = await forPage("PAGE /invoices/[id]", load);

  // The customer comes back from the payment page. The card company's message may still be on its way.
  if (back && data.invoice.status === "sent" && data.checkout) {
    await askAboutPayment(data.checkout);
    ({ me, data } = await forPage("PAGE /invoices/[id]", load));
  }
  const { invoice, job, street, doneOn } = data;
  const waiting = back && invoice.status === "sent";

  return (
    <>
      <Header me={me} />
      {waiting && <KeepFresh seconds={5} />}
      <main className="narrow">
        <p><Link href="/visits">Back to my visits</Link></p>
        <h1>Invoice {invoice.number}</h1>
        <p className="quiet">{job}, {street}<br />Finished {showDate(doneOn)}</p>
        {invoice.status === "paid" && <p role="status"><strong>Paid on {showDate(invoice.paidOn!)}. Thank you.</strong></p>}
        {invoice.status === "void" && <p><strong>This invoice was canceled. Please do not pay it.</strong> If something is still open, you will find a new invoice under My visits.</p>}
        {waiting && <p role="status" className="card"><strong>We have no confirmation of your payment yet.</strong> If you have paid, it can take a minute. This page looks again by itself, and paying twice is not possible.</p>}
        <Document {...invoice} totalName={invoice.status === "sent" ? "To pay" : "Total"} />
        {invoice.quoteVersion && <p style={{ marginTop: 12 }}>As agreed in quote {invoice.quoteVersion}.</p>}
        {invoice.status === "sent" && (
          <>
            <p style={{ marginTop: 16 }}>Please pay by {showDate(invoice.dueOn!)}.</p>
            <PayButton invoiceId={invoice.id}>Pay {showMoney(invoice.total)} by card</PayButton>
          </>
        )}
        <a className="button second" style={{ width: "100%", marginTop: 12 }} href={`/api/invoices/${invoice.id}/pdf`} target="_blank">Open as PDF</a>
        {invoice.status === "sent" && <p className="quiet" style={{ marginTop: 16 }}>Test mode. No real money moves. Pressing twice pays only once.</p>}
      </main>
    </>
  );
}
