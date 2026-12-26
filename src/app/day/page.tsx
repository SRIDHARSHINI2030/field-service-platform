import type { Metadata } from "next";
import Link from "next/link";
import * as z from "zod";
import { Header } from "@/components/header";
import { KeepFresh } from "@/components/keep-fresh";
import { addDays, showDay, showTime } from "@/lib/show";
import { forPage } from "@/server/page";

export const metadata: Metadata = { title: "My day" };

const search = z.object({ day: z.iso.date().optional().catch(undefined) });
const STATUS: Record<string, string> = { booked: "", started: "Started", finished: "Finished" };

export default async function DayPage({ searchParams }: PageProps<"/day">) {
  const wanted = search.parse(await searchParams);
  const { me, data } = await forPage("PAGE /day", async (db, me) => {
    const branch = await db.query<{ day: string; from: Date; to: Date }>(
      `select d.day, d.day::timestamp at time zone b.time_zone as from, (d.day + 1)::timestamp at time zone b.time_zone as to
       from branch b cross join lateral (select coalesce($1::date, (now() at time zone b.time_zone)::date) as day) d where b.id = $2`,
      [wanted.day ?? null, me.branchId],
    );
    const { day, from, to } = branch.rows[0]!;
    const jobs = await db.query<{ id: number; kind: string; status: string; street: string; city: string; starts: string; ends: string; lentTo: string | null }>(
      `select j.id, k.name as kind, j.status, c.street, c.city,
              to_char(b.starts_at at time zone r.time_zone, 'HH24:MI') as starts, to_char(b.ends_at at time zone r.time_zone, 'HH24:MI') as ends,
              case when r.id <> $3 then r.name end as "lentTo"
       from booking b join branch r on r.id = b.branch_id
       join job j on j.id = b.job_id join job_kind k on k.id = j.kind_id join customer c on c.id = j.customer_id
       where b.starts_at >= $1 and b.starts_at < $2
       order by b.starts_at`,
      [from, to, me.branchId],
    );
    return { day, jobs: jobs.rows };
  });

  return (
    <>
      <Header me={me} />
      <KeepFresh />
      <main className="narrow">
        <h1>{showDay(data.day)}: {data.jobs.length === 1 ? "1 job" : `${data.jobs.length} jobs`}</h1>
        {data.jobs.length === 0 && <p className="quiet" style={{ marginTop: 12 }}>Nothing is booked for you on this day.</p>}
        <ul className="cards">
          {data.jobs.map((job) => (
            <li key={job.id}>
              <Link className="card" href={`/day/${job.id}`} style={{ color: "inherit", textDecoration: "none", background: job.status === "started" ? "var(--tint)" : undefined }}>
                <strong>{showTime(job.starts)} to {showTime(job.ends)}{job.lentTo && `, ${job.lentTo} time`}</strong>
                <br />{job.kind}{STATUS[job.status] && <span className="quiet">, {STATUS[job.status]!.toLowerCase()}</span>}
                <br />{job.street}, {job.city}
              </Link>
            </li>
          ))}
        </ul>
        <nav aria-label="Day" className="chips">
          <Link className="button second" href={`/day?day=${addDays(data.day, -1)}`}>Day before</Link>
          <Link className="button second" href={`/day?day=${addDays(data.day, 1)}`}>Next day</Link>
        </nav>
      </main>
    </>
  );
}
