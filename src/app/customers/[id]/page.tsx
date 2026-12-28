import type { Metadata } from "next";
import Link from "next/link";
import { Header } from "@/components/header";
import { MakeLink } from "@/components/link-box";
import { showDate } from "@/lib/show";
import { STATUS } from "@/lib/status";
import { forPage, toId } from "@/server/page";
import { PHONES } from "@/server/phones";
import type { Customer } from "../customer-form";
import { ChangeCustomer } from "./change-customer";

export const metadata: Metadata = { title: "Customer" };

const SHOWN = 50;

export default async function CustomerPage({ params }: PageProps<"/customers/[id]">) {
  const id = toId((await params).id);
  const { me, data } = await forPage("PAGE /customers/[id]", async (db) => {
    const customer = (await db.query<Omit<Customer, "phone" | "secondPhone"> & { id: number; phones: string[]; branch: string; hasPassword: boolean | null }>(
      `select c.id, c.name, ${PHONES}, c.street, c.city, b.name as branch, u.email, u.has_password as "hasPassword"
       from customer c join branch b on b.id = c.branch_id left join app_user u on u.id = c.user_id where c.id = $1`,
      [id],
    )).rows[0];
    if (!customer) return null;
    const jobs = await db.query<{ id: number; number: number; kind: string; status: string; day: string }>(
      `select j.id, j.number, k.name as kind, j.status, coalesce((j.finished_at at time zone b.time_zone)::date, j.wanted_on, (j.requested_at at time zone b.time_zone)::date) as day
       from job j join job_kind k on k.id = j.kind_id join branch b on b.id = j.branch_id where j.customer_id = $1 order by j.requested_at desc limit ${SHOWN}`,
      [id],
    );
    return { customer, jobs: jobs.rows };
  });
  const { customer, jobs } = data;
  const canWrite = me.role === "dispatcher";
  const account = !customer.email ? "No online account." : customer.hasPassword ? `Signs in with ${customer.email}.` : `Online account ${customer.email}, no password yet.`;

  return (
    <>
      <Header me={me} />
      <main style={{ maxWidth: 760 }}>
        <h1>{customer.name}</h1>
        <p>{customer.street}, {customer.city}<br />{customer.phones.join(" or ")}<br /><span className="quiet">Customer in {customer.branch}. {account}</span></p>
        {canWrite && (
          <div className="chips">
            <Link className="button" href={`/customers/${customer.id}/new-job`}>New job</Link>
            {customer.email && <MakeLink to={`/api/customers/${customer.id}/link`} name={customer.name} />}
            <ChangeCustomer id={customer.id} customer={{ ...customer, phone: customer.phones[0] ?? "", secondPhone: customer.phones[1] ?? "" }} />
          </div>
        )}

        <h2>Jobs</h2>
        {jobs.length === 0 ? <p className="quiet">No jobs yet</p> : (
          <table>
            <tbody>
              {jobs.map((job) => (
                <tr key={job.id}>
                  <td><Link href={`/jobs/${job.id}`}>J-{job.number}, {job.kind}</Link></td>
                  <td>{STATUS[job.status]}</td>
                  <td className="number">{showDate(job.day)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {jobs.length === SHOWN && <p className="quiet" style={{ marginTop: 12 }}>The last {SHOWN} jobs. Older ones can be found by their number.</p>}
      </main>
    </>
  );
}
