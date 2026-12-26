"use client";

// The quotes and the invoice of a job, as the office sees them.

import { useState } from "react";
import { Document } from "@/components/document";
import { LineEditor, type Prices } from "@/components/line-editor";
import { StepButton } from "@/components/step-button";
import { showDate, showDay, showMoney } from "@/lib/show";
import type { Invoice, Quote } from "@/server/documents";
import { Received } from "./received";

const pdf = (kind: "quotes" | "invoices", id: number, title = "PDF") => <a className="button second" href={`/api/${kind}/${id}/pdf`} target="_blank">{title}</a>;

function sayQuote(quote: Quote) {
  switch (quote.status) {
    case "draft": return "Draft, only the office can see it";
    case "sent": return `Sent ${showDay(quote.sentOn!)}, ${quote.openedOn ? `opened by the customer ${showDay(quote.openedOn)}` : "not opened yet"}`;
    case "accepted": return `Accepted ${showDay(quote.answeredOn!)}`;
    case "declined": return `Declined ${showDay(quote.answeredOn!)}`;
    case "replaced": return "Replaced by a newer one";
    case "withdrawn": return "No longer valid, the job was over before an answer came";
  }
}

const list = (kind: "quotes" | "invoices", title: string, rows: { id: number; name: string; state: string; total: number }[]) => rows.length > 0 && (
  <table style={{ marginTop: 16 }}>
    <caption className="only-read">{title}</caption>
    <tbody>
      {rows.map(({ id, name, state, total }) => (
        <tr key={id}><td><a href={`/api/${kind}/${id}/pdf`} target="_blank">{name}</a></td><td>{state}</td><td className="number">{showMoney(total)}</td></tr>
      ))}
    </tbody>
  </table>
);
const toRow = (quote: Quote) => ({ id: quote.id, name: `Quote ${quote.version}`, state: sayQuote(quote), total: quote.total });

export function Quotes({ jobId, quotes, prices, canWrite, open }: { jobId: number; quotes: Quote[]; prices: Prices; canWrite: boolean; open: boolean }) {
  const [writing, setWriting] = useState(false);
  const [last, ...older] = quotes;
  const draft = last?.status === "draft" ? last : undefined;
  if (!last && !(canWrite && open)) return null;
  // Once the job is over, the invoice says it all, and the quotes are only a list to look things up.
  if (!open) {
    return (
      <section aria-labelledby="quote">
        <h2 id="quote">Quotes</h2>
        {list("quotes", "All quotes", quotes.map(toRow))}
      </section>
    );
  }

  return (
    <section aria-labelledby="quote">
      <h2 id="quote">{last ? `Quote ${last.version}` : "Quote"}</h2>
      {writing ? (
        <LineEditor to={`/api/jobs/${jobId}/quote`} body={{ seen: draft?.edits ?? null }} start={last?.lines ?? [{ kind: "labor", partId: null, what: "Labor", units: 60, price: prices.laborPrice }]}
          note={last?.note ?? ""} prices={draft ? { ...prices, taxRate: draft.taxRate } : prices} done={() => setWriting(false)} />
      ) : (
        <>
          {last && <p className="quiet">{sayQuote(last)}</p>}
          {last && <Document {...last} />}
          {last?.note && <p style={{ whiteSpace: "pre-line", marginTop: 12 }}>{last.note}</p>}
          <div className="chips" style={{ marginTop: 12 }}>
            {draft && canWrite && <StepButton to={`/api/quotes/${draft.id}/send`} body={{ seen: draft.edits }}>Send to customer</StepButton>}
            {canWrite && <button className="second" onClick={() => setWriting(true)}>{draft ? "Change" : last ? "Make a new version" : "Make a quote"}</button>}
            {last && pdf("quotes", last.id)}
            {last?.status === "sent" && canWrite && (
              <>
                <StepButton second to={`/api/quotes/${last.id}/phone`} body={{ accept: true }}>Accepted on the phone</StepButton>
                <StepButton second to={`/api/quotes/${last.id}/phone`} body={{ accept: false }}>Declined on the phone</StepButton>
              </>
            )}
            {draft && canWrite && <StepButton second to={`/api/quotes/${draft.id}/drop`} body={{ seen: draft.edits }}>Delete draft</StepButton>}
          </div>
          {last && canWrite && !draft && <p className="quiet" style={{ marginTop: 12 }}>A sent quote cannot be changed. A correction makes a new version, and the customer can only accept the last one.</p>}
        </>
      )}
      {list("quotes", "Earlier quotes", older.map(toRow))}
    </section>
  );
}

function sayInvoice(invoice: Invoice, way?: string) {
  switch (invoice.status) {
    case "draft": return "Only the office can see it";
    case "sent": return `Sent ${showDay(invoice.sentOn!)}, to pay by ${showDate(invoice.dueOn!)}`;
    case "paid": return `Paid ${showDay(invoice.paidOn!)}${way ? `, ${way}` : ""}`;
    case "void": return "Canceled";
  }
}

interface InvoicesProps {
  invoices: Invoice[];
  /** How the last one was paid. */
  way: string | undefined;
  today: string;
  prices: Prices;
  canWrite: boolean;
}

export function Invoices({ invoices, way, today, prices, canWrite }: InvoicesProps) {
  const [writing, setWriting] = useState(false);
  const [last, ...older] = invoices;
  if (!last) return null;

  return (
    <section aria-labelledby="invoice">
      <h2 id="invoice">Invoice {last.number}{last.status === "draft" && ", draft"}</h2>
      {writing && last.status === "draft" ? (
        <LineEditor to={`/api/invoices/${last.id}/lines`} body={{ seen: last.edits }} start={last.lines} prices={{ ...prices, taxRate: last.taxRate }} done={() => setWriting(false)} />
      ) : (
        <>
          <p className="quiet">{sayInvoice(last, way)}</p>
          {last.quoteVersion && (
            <p>
              {last.quoteTotal === last.total ? `As agreed in quote ${last.quoteVersion}.` : <strong>The customer agreed to {showMoney(last.quoteTotal!)} in quote {last.quoteVersion}. This invoice comes to {showMoney(last.total)}.</strong>}
            </p>
          )}
          <Document {...last} />
          <div className="chips" style={{ marginTop: 12 }}>
            {last.status === "draft" && canWrite && <StepButton to={`/api/invoices/${last.id}/send`} body={{ seen: last.edits }}>Send to customer</StepButton>}
            {last.status === "draft" && canWrite && <button className="second" onClick={() => setWriting(true)}>Change</button>}
            {pdf("invoices", last.id)}
            {last.status === "sent" && canWrite && <Received invoice={last.id} today={today} />}
            {last.status === "sent" && canWrite && <StepButton second to={`/api/invoices/${last.id}/replace`}>Cancel and correct</StepButton>}
            {last.status === "paid" && way && way !== "card" && canWrite && <StepButton second to={`/api/invoices/${last.id}/not-paid`}>Not paid after all</StepButton>}
          </div>
        </>
      )}
      {list("invoices", "Canceled invoices", older.map((invoice) => ({ id: invoice.id, name: invoice.number, state: sayInvoice(invoice), total: invoice.total })))}
    </section>
  );
}
