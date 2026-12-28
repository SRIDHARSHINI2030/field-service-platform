import type { Metadata } from "next";
import Link from "next/link";
import { Header } from "@/components/header";
import { showDay } from "@/lib/show";
import { STATUS } from "@/lib/status";
import { forPage } from "@/server/page";
import { search } from "@/server/search";
import styles from "./search.module.css";

export const metadata: Metadata = { title: "Find" };

const SHORTEST = 2;

export default async function SearchPage({ searchParams }: PageProps<"/search">) {
  const { q } = await searchParams;
  const text = (typeof q === "string" ? q : "").trim().slice(0, 100);
  const { me, data } = await forPage("PAGE /search", async (db) => (text.length < SHORTEST ? { found: [], more: false } : search(db, text)));
  const { found, more } = data;

  return (
    <>
      <Header me={me} search={text} />
      <main style={{ maxWidth: 760 }}>
        <h1>{text ? `Results for “${text}”` : "Find a job or customer"}</h1>
        {text.length < SHORTEST ? (
          <p className="quiet">Type at least two characters of a name, a street or a phone number, or a job or invoice number.</p>
        ) : (
          <p className="quiet">
            {found.length === 0 && "Nothing was found. Check the spelling, or try only a part of it."}
            {found.length === 1 && "1 customer"}
            {found.length > 1 && (more ? `The first ${found.length} customers. Add a word to narrow it down.` : `${found.length} customers`)}
          </p>
        )}
        {found.length === 0 && text.length >= SHORTEST && me.role === "dispatcher" && <Link className="button second" href="/customers/new">New customer</Link>}
        <ul className="cards">
          {found.map((customer) => (
            <li key={customer.customerId} className="card">
              <strong><Link href={`/customers/${customer.customerId}`}>{customer.name}</Link></strong>
              <br />{customer.street}, {customer.city}, {customer.phones.join(" or ")}
              {customer.jobs.length === 0 ? <p className="quiet" style={{ margin: "8px 0 0" }}>No jobs yet</p> : (
                <table className={styles.jobs}>
                  <colgroup><col style={{ width: "48%" }} /><col style={{ width: "20%" }} /><col /></colgroup>
                  <tbody>
                    {customer.jobs.map((job) => (
                      <tr key={job.id}>
                        <td><Link href={`/jobs/${job.id}`}>J-{job.number}, {job.kind}</Link></td>
                        <td>{STATUS[job.status]}</td>
                        <td className="number">{job.day && `${showDay(job.day)}, ${job.day.slice(0, 4)}`}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </li>
          ))}
        </ul>
      </main>
    </>
  );
}
