import type { Metadata } from "next";
import Link from "next/link";
import { Fragment } from "react";
import { Header } from "@/components/header";
import { showDay, showMinutes, showTime } from "@/lib/show";
import { PHONES } from "@/server/phones";
import { forPage, toId } from "@/server/page";
import { FinishForm, StartButton } from "./work";

export const metadata: Metadata = { title: "Job" };

interface Job {
  id: number; number: number; kind: string; status: string; details: string; workNotes: string | null; workedMinutes: number | null;
  customer: string; phones: string[]; street: string; city: string; day: string; starts: string; ends: string; sinceStart: number;
}

export default async function TechnicianJobPage({ params }: PageProps<"/day/[id]">) {
  const id = toId((await params).id);
  const { me, data } = await forPage("PAGE /day/[id]", async (db) => {
    const job = await db.query<Job>(
      `select j.id, j.number, k.name as kind, j.status, j.details, j.work_notes as "workNotes", j.worked_minutes as "workedMinutes",
              c.name as customer, ${PHONES}, c.street, c.city,
              (b.starts_at at time zone r.time_zone)::date as day,
              to_char(b.starts_at at time zone r.time_zone, 'HH24:MI') as starts, to_char(b.ends_at at time zone r.time_zone, 'HH24:MI') as ends,
              coalesce(ceil(extract(epoch from now() - j.started_at) / 60), 0)::integer as "sinceStart"
       from job j join booking b on b.job_id = j.id join branch r on r.id = j.branch_id
       join job_kind k on k.id = j.kind_id join customer c on c.id = j.customer_id
       where j.id = $1`,
      [id],
    );
    if (!job.rows[0]) return null;
    const earlier = await db.query<{ day: string; kind: string; notes: string }>("select finished_on as day, kind, work_notes as notes from app.earlier_work($1)", [id]);
    const parts = await db.query<{ id: number; name: string }>("select id, name from part where offered order by name");
    const used = await db.query<{ name: string; quantity: number }>("select name, quantity from job_part where job_id = $1 order by id", [id]);
    const agreed = await db.query<{ version: number; kind: string; what: string; units: number }>(
      "select q.version, l.kind, l.what, l.units from quote q join quote_line l on l.quote_id = q.id where q.job_id = $1 order by l.position", [id]);
    return { job: job.rows[0], earlier: earlier.rows, parts: parts.rows, used: used.rows, agreed: agreed.rows };
  });
  const { job, earlier, parts, used, agreed } = data;

  return (
    <>
      <Header me={me} />
      <main className="narrow">
        <p><Link href={`/day?day=${job.day}`}>Back to {showDay(job.day)}</Link></p>
        <h1>{job.kind}</h1>
        <p className="quiet">J-{job.number}, {showTime(job.starts)} to {showTime(job.ends)}</p>
        <p>{job.customer}<br />{job.street}, {job.city}{job.phones.map((phone, place) => <Fragment key={place}><br /><a href={`tel:${phone.replaceAll(" ", "")}`}>Call {phone}</a></Fragment>)}</p>
        {job.details && <p>“{job.details}”</p>}

        {agreed.length > 0 && (
          <>
            <h2>The customer accepted quote {agreed[0]!.version}</h2>
            <ul style={{ margin: 0, paddingLeft: 20 }}>
              {agreed.map((line, i) => <li key={i}>{line.what}, {line.kind === "labor" ? showMinutes(line.units) : line.units}</li>)}
            </ul>
          </>
        )}

        {earlier.length > 0 && (
          <>
            <h2>Done here before</h2>
            <ul className="cards" style={{ marginTop: 0 }}>
              {earlier.map((work, i) => <li key={i} className="card"><span className="quiet">{showDay(work.day)}, {work.day.slice(0, 4)}, {work.kind}</span><br />{work.notes}</li>)}
            </ul>
          </>
        )}

        {job.status === "booked" && <StartButton jobId={job.id} />}
        {job.status === "started" && <FinishForm jobId={job.id} parts={parts} minutes={Math.min(Math.max(job.sinceStart, 1), 1440)} />}
        {job.status === "finished" && (
          <>
            <h2>Finished</h2>
            <p>{job.workNotes}<br /><span className="quiet">{showMinutes(job.workedMinutes!)} of work</span></p>
            {used.length > 0 && <p>Parts: {used.map((part) => `${part.quantity} x ${part.name}`).join(", ")}</p>}
            <p>The office has the draft invoice.</p>
          </>
        )}
      </main>
    </>
  );
}
