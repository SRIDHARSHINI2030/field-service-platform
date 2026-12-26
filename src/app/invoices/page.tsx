import type { Metadata } from "next";
import Link from "next/link";
import { Header } from "@/components/header";
import { StepButton } from "@/components/step-button";
import { showDate, showMoney } from "@/lib/show";
import { forPage, toId } from "@/server/page";
import styles from "./invoices.module.css";

export const metadata: Metadata = { title: "Invoices" };

const MOST = 100;
const LISTS = {
  draft: { name: "To send", day: "Finished", order: "i.created_at, i.id", first: "oldest", at: "(i.created_at at time zone b.time_zone)::date" },
  sent: { name: "Not paid", day: "To pay by", order: "i.due_on, i.id", first: "oldest", at: "i.due_on" },
  paid: { name: "Paid", day: "Paid", order: "i.paid_at desc, i.id", first: "latest", at: "(i.paid_at at time zone b.time_zone)::date" },
};
type List = keyof typeof LISTS;
interface Row { id: number; number: string; jobId: number; job: string; customer: string; day: string; late: boolean; total: number; edits: number }

export default async function InvoicesPage({ searchParams }: PageProps<"/invoices">) {
  const { list: given, branch: only } = await searchParams;
  const branchId = typeof only === "string" ? toId(only) : null;
  const list: List = typeof given === "string" && Object.hasOwn(LISTS, given) ? (given as List) : "draft";
  const { name, day, order, at, first } = LISTS[list];

  const { me, data } = await forPage("PAGE /invoices", async (db) => {
    // Each branch is read on its own, so that every list can use its index, however many invoices there are.
    const { rows } = await db.query<Row>(
      `select x.* from branch b cross join lateral (
         select i.id, b.code || '-' || i.number as number, j.id as "jobId", 'J-' || j.number || ', ' || k.name as job, c.name as customer, ${at} as day,
                i.status = 'sent' and i.due_on < (now() at time zone b.time_zone)::date as late, i.total_cents as total, i.edits
         from invoice i join job j on j.id = i.job_id join job_kind k on k.id = j.kind_id join customer c on c.id = i.customer_id
         where i.branch_id = b.id and i.status = $1 order by ${order} limit ${MOST}
       ) x where b.id = coalesce($2, b.id) order by x.day ${list === "paid" ? "desc" : ""}, x.id limit ${MOST}`, [list, branchId]);
    const all = await db.query<{ n: number; total: number }>("select count(*) as n, coalesce(sum(total_cents), 0)::bigint as total from invoice where status = $1 and branch_id = coalesce($2, branch_id)", [list === "paid" ? "sent" : list, branchId]);
    const branch = await db.query<{ name: string }>("select name from branch where id = $1", [branchId]);
    const check = await db.query<{ jobId: number; problem: string }>(`select i.job_id as "jobId", p.problem from payment p join invoice i on i.id = p.invoice_id where p.problem <> '' order by p.id desc limit 20`);
    return { rows, all: all.rows[0]!, check: check.rows, branch: branch.rows[0]?.name };
  });
  const { rows, all, check, branch } = data;

  return (
    <>
      <Header me={me} />
      <main style={{ maxWidth: 960 }}>
        <h1>Invoices{branch && `, ${branch}`}</h1>
        <nav aria-label="Lists of invoices" className="chips" style={{ margin: "12px 0 16px" }}>
          {(Object.keys(LISTS) as List[]).map((key) => (
            <Link key={key} href={`/invoices?list=${key}${branch ? `&branch=${branchId}` : ""}`} className={`button${key === list ? "" : " second"}`} aria-current={key === list ? "page" : undefined}>{LISTS[key].name}</Link>
          ))}
        </nav>
        {check.map(({ jobId, problem }, i) => <p key={i} className="notice"><strong>A payment needs a look.</strong> {problem}. <Link href={`/jobs/${jobId}`}>Open job</Link></p>)}
        <p className="quiet">
          {list === "paid" ? `The latest ${rows.length}` : all.n === 0 ? "None" : `${all.n.toLocaleString("en-US")} ${all.n === 1 ? "invoice" : "invoices"}, ${showMoney(all.total)} in all${all.n > MOST ? `. The ${first} ${MOST} are shown.` : ""}`}
        </p>
        <ul className={styles.list} aria-label={name}>
          {rows.map((row) => (
            <li key={row.id}>
              <span><Link href={`/jobs/${row.jobId}`}>{row.number}</Link><br /><span className="quiet">{row.job}</span></span>
              <span>{row.customer}</span>
              <span><span className="quiet">{day} </span>{showDate(row.day)}{row.late && <strong className={styles.late}> late</strong>}</span>
              <strong className="number">{showMoney(row.total)}</strong>
              {list === "draft" && me.role === "dispatcher" && <span className={styles.step}><StepButton second to={`/api/invoices/${row.id}/send`} body={{ seen: row.edits }}>Send<span className="only-read"> {row.number}</span></StepButton></span>}
            </li>
          ))}
        </ul>
      </main>
    </>
  );
}
