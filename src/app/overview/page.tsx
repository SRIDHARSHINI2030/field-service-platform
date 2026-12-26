import type { Metadata } from "next";
import Link from "next/link";
import * as z from "zod";
import { Header } from "@/components/header";
import { KeepFresh } from "@/components/keep-fresh";
import { LoanList } from "@/components/loan-list";
import { addMonths, showDay, showDollars, showLongDay, showMoney, showMonth, showTime } from "@/lib/show";
import { currentLoans } from "@/server/loans";
import { LATE_AFTER_MINUTES, loadOverview, OLD_AFTER_DAYS } from "@/server/overview";
import { forPage } from "@/server/page";
import styles from "./overview.module.css";

export const metadata: Metadata = { title: "Overview" };

const search = z.object({ month: z.string().regex(/^20\d\d-(0[1-9]|1[0-2])$/).optional().catch(undefined) });
const count = (n: number) => n.toLocaleString("en-US");

export default async function OverviewPage({ searchParams }: PageProps<"/overview">) {
  const wanted = search.parse(await searchParams).month;
  const { me, data } = await forPage("PAGE /overview", async (db) => ({ ...(await loadOverview(db, { month: wanted && `${wanted}-01` })), loans: await currentLoans(db) }));
  const { month, thisMonth, today, branches, total, lateJobs, loans } = data;
  const name = showMonth(month);
  const most = Math.max(...branches.map((branch) => branch.billed), 1);
  const to = (day: string) => `/overview${day === thisMonth ? "" : `?month=${day.slice(0, 7)}`}`;

  return (
    <>
      <Header me={me} />
      <KeepFresh />
      <main>
        <div className="top">
          <div>
            <h1>All five branches</h1>
            <span className="quiet">{showLongDay(today)}</span>
          </div>
          <Link className="button second" href="/loans">Lend a technician</Link>
        </div>

        <ul className={styles.tiles}>
          <li><strong>{showDollars(total.billed)}</strong> billed in {name}</li>
          <li><strong>{showDollars(total.old)}</strong> unpaid for over {OLD_AFTER_DAYS} days</li>
          <li><strong>{count(total.late)}</strong> {total.late === 1 ? "job" : "jobs"} late now</li>
          <li><strong>{count(total.jobs)}</strong> {total.jobs === 1 ? "job" : "jobs"} booked for today</li>
        </ul>

        <div className={styles.halves}>
          <section aria-labelledby="billed">
            <h2 id="billed">Billed in {name}</h2>
            {/* The same numbers stand in the table below, so the bars are only for the eye. */}
            <div className={styles.chart} aria-hidden="true">
              {branches.map((branch) => (
                <div key={branch.id} className={styles.row} title={`${branch.name}: ${showMoney(branch.billed)}, ${count(branch.bills)} invoices`}>
                  <span className={styles.name}>{branch.name}</span>
                  <span className={styles.track}>
                    <span className={styles.bar} style={{ width: `${(branch.billed / most) * 100}%` }} />
                    <span className={styles.value}>{showDollars(branch.billed)}</span>
                  </span>
                </div>
              ))}
            </div>
            <nav className="chips" aria-label="Month" style={{ marginTop: 12 }}>
              <Link className="button second" href={to(addMonths(month, -1))}>Month before</Link>
              {month < thisMonth && <Link className="button second" href={to(addMonths(month, 1))}>Next month</Link>}
            </nav>
          </section>

          <section aria-labelledby="today">
            <h2 id="today">Today, by branch</h2>
            <table>
              <thead><tr><th scope="col">Branch</th><th scope="col" className="number">Jobs</th><th scope="col" className="number">Late</th></tr></thead>
              <tbody>
                {branches.map((branch) => (
                  <tr key={branch.id}>
                    <th scope="row"><Link href={`/board?branch=${branch.id}`}>{branch.name}</Link></th>
                    <td className="number">{count(branch.jobs)}</td>
                    <td className="number">{branch.late > 0 ? <strong className={styles.late}>{count(branch.late)}</strong> : 0}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </div>

        {lateJobs.length > 0 && (
          <section aria-labelledby="late">
            <h2 id="late">Late now{total.late > lateJobs.length && `, the first ${lateJobs.length}`}</h2>
            <ul className={styles.lateJobs}>
              {lateJobs.map((job) => (
                <li key={job.id}>
                  <span><Link href={`/jobs/${job.id}`}>J-{job.number}</Link>, {job.kind}</span>
                  <span>{job.branch}, {job.technician}</span>
                  <span>{job.started ? "Should have ended" : "Not started, booked for"} {job.day !== today && `${showDay(job.day)}, `}{showTime(job.time)}</span>
                </li>
              ))}
            </ul>
          </section>
        )}

        <section aria-labelledby="money">
          <h2 id="money">Money, by branch</h2>
          <table className={styles.money}>
            <thead><tr><th scope="col">Branch</th><th scope="col" className="number">Billed in {name}</th><th scope="col" className="number">Not paid</th></tr></thead>
            <tbody>
              {branches.map((branch) => (
                <tr key={branch.id}>
                  <th scope="row">{branch.name}</th>
                  <td className="number">{showMoney(branch.billed)}<br /><span className="quiet">{count(branch.bills)} invoices</span></td>
                  <td className="number">
                    <Link href={`/invoices?list=sent&branch=${branch.id}`}>{showMoney(branch.unpaid)}</Link>
                    <br /><span className="quiet">{showMoney(branch.old)} over {OLD_AFTER_DAYS} days</span>
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <th scope="row">All</th>
                <td className="number"><strong>{showMoney(total.billed)}</strong><br /><span className="quiet">{count(total.bills)} invoices</span></td>
                <td className="number"><strong>{showMoney(total.unpaid)}</strong><br /><span className="quiet">{showMoney(total.old)} over {OLD_AFTER_DAYS} days</span></td>
              </tr>
            </tfoot>
          </table>
        </section>

        <section aria-labelledby="loans">
          <h2 id="loans">Technicians on loan</h2>
          <LoanList loans={loans} />
        </section>

        <p className="quiet">
          Billed is what was sent to customers in the month, with tax and without canceled invoices. A job is late if nobody has started it {LATE_AFTER_MINUTES} minutes after the
          booked time, or if it runs past its booked end. Each branch goes by its own clock.
        </p>
      </main>
    </>
  );
}
