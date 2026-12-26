import type { Metadata } from "next";
import Link from "next/link";
import { Header } from "@/components/header";
import { showDay, showMinutes, showMoney, showTime } from "@/lib/show";
import { STATUS } from "@/lib/status";
import { forPage, toId } from "@/server/page";
import { Reopen } from "./reopen";

export const metadata: Metadata = { title: "Job" };

interface Job {
  id: number; branchId: number; number: number; kind: string; status: string; details: string; workNotes: string | null; workedMinutes: number | null;
  customer: string; phone: string; street: string; city: string;
  technician: string | null; bookedDay: string | null; starts: string | null; ends: string | null;
}
interface Invoice { id: number; number: string; status: string; taxRate: string; subtotal: number; tax: number; total: number }

const STEP: Record<string, string> = {
  requested: "Request came in", booked: "Booked", moved: "Moved", back: "Back in “To book”", started: "Work started", finished: "Work finished", canceled: "Canceled",
};

export default async function JobPage({ params }: PageProps<"/jobs/[id]">) {
  const id = toId((await params).id);
  const { me, data } = await forPage("PAGE /jobs/[id]", async (db) => {
    const job = await db.query<Job>(
      `select j.id, j.branch_id as "branchId", j.number, k.name as kind, j.status, j.details, j.work_notes as "workNotes", j.worked_minutes as "workedMinutes",
              c.name as customer, c.phone, c.street, c.city, t.name as technician,
              (b.starts_at at time zone r.time_zone)::date as "bookedDay",
              to_char(b.starts_at at time zone r.time_zone, 'HH24:MI') as starts, to_char(b.ends_at at time zone r.time_zone, 'HH24:MI') as ends
       from job j
       join job_kind k on k.id = j.kind_id
       join customer c on c.id = j.customer_id
       join branch r on r.id = j.branch_id
       left join booking b on b.job_id = j.id and b.state = 'active'
       left join technician t on t.id = b.technician_id
       where j.id = $1`,
      [id],
    );
    if (!job.rows[0]) return null;
    const history = await db.query<{ id: number; day: string; time: string; who: string; what: string; note: string }>(
      `select e.id, (e.at at time zone r.time_zone)::date as day, to_char(e.at at time zone r.time_zone, 'HH24:MI') as time, e.who, e.what, e.note
       from job_event e join branch r on r.id = e.branch_id where e.job_id = $1 order by e.id`,
      [id],
    );
    const invoice = await db.query<Invoice>(
      `select i.id, r.code || '-' || i.number as number, i.status, i.tax_rate as "taxRate", i.subtotal_cents as subtotal, i.tax_cents as tax, i.total_cents as total
       from invoice i join branch r on r.id = i.branch_id where i.job_id = $1`,
      [id],
    );
    const lines = await db.query<{ position: number; what: string; quantity: string; price: number; amount: number }>(
      "select position, what, quantity, price_cents as price, amount_cents as amount from invoice_line where invoice_id = $1 order by position",
      [invoice.rows[0]?.id],
    );
    return { job: job.rows[0], history: history.rows, invoice: invoice.rows[0], lines: lines.rows };
  });
  const { job, history, invoice, lines } = data;

  return (
    <>
      <Header me={me} />
      <main style={{ maxWidth: 760 }}>
        <h1>J-{job.number}, {job.kind}</h1>
        <p className="quiet">{STATUS[job.status]}</p>
        <div className="chips">
          {(job.technician || job.status === "requested") && (
            <Link className="button second" href={`/board?branch=${job.branchId}${job.bookedDay ? `&day=${job.bookedDay}` : ""}&job=${job.id}`}>Show on the board</Link>
          )}
          {job.status === "canceled" && me.role === "dispatcher" && <Reopen jobId={job.id} />}
        </div>

        <h2>Customer</h2>
        <p>{job.customer}<br />{job.street}, {job.city}<br />{job.phone}</p>
        {job.details && <p>“{job.details}”</p>}

        {job.technician && (
          <>
            <h2>Booked</h2>
            <p>{job.technician}<br />{showDay(job.bookedDay!)}, {showTime(job.starts!)} to {showTime(job.ends!)}</p>
          </>
        )}

        {job.workNotes && (
          <>
            <h2>What was done</h2>
            <p>{job.workNotes}<br /><span className="quiet">{showMinutes(job.workedMinutes!)} of work</span></p>
          </>
        )}

        {invoice && (
          <section aria-labelledby="invoice">
            <h2 id="invoice">Invoice {invoice.number}{invoice.status === "draft" && ", draft"}</h2>
            <table>
              <thead>
                <tr><th scope="col">Item</th><th scope="col" className="number">Quantity</th><th scope="col" className="number">Price</th><th scope="col" className="number">Amount</th></tr>
              </thead>
              <tbody>
                {lines.map((line) => (
                  <tr key={line.position}>
                    <td>{line.what}</td>
                    <td className="number">{line.quantity}</td>
                    <td className="number">{showMoney(line.price)}{line.position === 1 && " / h"}</td>
                    <td className="number">{showMoney(line.amount)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr><td colSpan={3}>Subtotal</td><td className="number">{showMoney(invoice.subtotal)}</td></tr>
                <tr><td colSpan={3}>Tax, {(Number(invoice.taxRate) * 100).toFixed(2)} %</td><td className="number">{showMoney(invoice.tax)}</td></tr>
                <tr><th scope="row" colSpan={3}>Total</th><td className="number"><strong>{showMoney(invoice.total)}</strong></td></tr>
              </tfoot>
            </table>
          </section>
        )}

        <h2>History</h2>
        {history.length === 0 && <p className="quiet">This job is older than the history.</p>}
        <table>
          <tbody>
            {history.map((step) => (
              <tr key={step.id}><td className="quiet">{showDay(step.day)}, {showTime(step.time)}</td><td>{STEP[step.what]}{step.note && <><br /><span className="quiet">{step.note}</span></>}</td><td>{step.who}</td></tr>
            ))}
          </tbody>
        </table>
      </main>
    </>
  );
}
