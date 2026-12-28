import type { Metadata } from "next";
import Link from "next/link";
import { Header } from "@/components/header";
import { showDay, showMinutes, showTime } from "@/lib/show";
import { STATUS } from "@/lib/status";
import { invoicesOfJob, quotesOfJob } from "@/server/documents";
import { PHONES } from "@/server/phones";
import { forPage, toId } from "@/server/page";
import { Invoices, Quotes } from "./papers";
import { Reopen } from "./reopen";

export const metadata: Metadata = { title: "Job" };

interface Job {
  id: number; branchId: number; number: number; kind: string; status: string; details: string; workNotes: string | null; workedMinutes: number | null;
  customerId: number; customer: string; phones: string[]; street: string; city: string;
  technician: string | null; bookedDay: string | null; starts: string | null; ends: string | null;
}

const STEP: Record<string, string> = {
  requested: "Request came in", booked: "Booked", moved: "Moved", back: "Back in “To book”", started: "Work started", finished: "Work finished", canceled: "Canceled",
  "quote sent": "Quote sent", "quote opened": "Customer opened the quote", "quote accepted": "Customer accepted the quote", "quote declined": "Customer declined the quote",
  "invoice sent": "Invoice sent", "invoice paid": "Invoice paid", "payment taken back": "Payment taken back, it was a mistake", "invoice canceled": "Invoice canceled", "payment to check": "Payment to check",
};

export default async function JobPage({ params }: PageProps<"/jobs/[id]">) {
  const id = toId((await params).id);
  const { me, data } = await forPage("PAGE /jobs/[id]", async (db) => {
    const job = await db.query<Job>(
      `select j.id, j.branch_id as "branchId", j.number, k.name as kind, j.status, j.details, j.work_notes as "workNotes", j.worked_minutes as "workedMinutes",
              c.id as "customerId", c.name as customer, ${PHONES}, c.street, c.city, t.name as technician,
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
    const used = await db.query<{ name: string; quantity: number }>("select name, quantity from job_part where job_id = $1 order by id", [id]);
    const paid = await db.query<{ way: string }>("select p.way from payment p join invoice i on i.id = p.invoice_id where i.job_id = $1 and i.status = 'paid' and p.problem = ''", [id]);
    const trouble = await db.query<{ problem: string }>("select p.problem from payment p join invoice i on i.id = p.invoice_id where i.job_id = $1 and p.problem <> '' order by p.id", [id]);
    const parts = await db.query<{ id: number; name: string; price: number; offered: boolean }>("select id, name, price_cents as price, offered from part order by name");
    const branch = await db.query<{ laborPrice: number; taxRate: string; today: string }>(`select labor_cents_per_hour as "laborPrice", tax_rate as "taxRate", (now() at time zone time_zone)::date as today from branch where id = $1`, [job.rows[0].branchId]);
    return {
      job: job.rows[0], history: history.rows, used: used.rows, trouble: trouble.rows, quotes: await quotesOfJob(db, job.rows[0].id), invoices: await invoicesOfJob(db, job.rows[0].id),
      prices: { parts: parts.rows, ...branch.rows[0]! }, today: branch.rows[0]!.today, way: paid.rows[0]?.way,
    };
  });
  const { job, history, used, trouble, quotes, invoices, prices, today, way } = data;
  const canWrite = me.role === "dispatcher";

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
        <p><Link href={`/customers/${job.customerId}`}>{job.customer}</Link><br />{job.street}, {job.city}<br />{job.phones.join(" or ")}</p>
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
            <p>{job.workNotes}<br /><span className="quiet">{showMinutes(job.workedMinutes!)} of work{used.length > 0 && `, parts used: ${used.map((part) => `${part.quantity} x ${part.name}`).join(", ")}`}</span></p>
          </>
        )}

        {trouble.map(({ problem }, i) => <p key={i} className="notice" role="alert"><strong>A payment needs a look.</strong> {problem}. Give the money back on the card company’s website if it is not owed.</p>)}
        <Invoices key={`i${invoices[0]?.id}`} invoices={invoices} way={way} today={today} prices={prices} canWrite={canWrite} />
        <Quotes key={`q${quotes[0]?.id}`} jobId={job.id} quotes={quotes} prices={prices} canWrite={canWrite} open={["requested", "booked", "started"].includes(job.status)} />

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
