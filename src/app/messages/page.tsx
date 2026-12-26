import type { Metadata } from "next";
import Link from "next/link";
import { Header } from "@/components/header";
import { showDay, showTime } from "@/lib/show";
import { forPage } from "@/server/page";

export const metadata: Metadata = { title: "Messages" };

interface Row { id: number; jobId: number; day: string; time: string; recipient: string; subject: string; body: string }

export default async function MessagesPage() {
  const { me, data: messages } = await forPage("PAGE /messages", async (db) => {
    const { rows } = await db.query<Row>(
      `select x.* from branch b cross join lateral (
         select m.id, m.job_id as "jobId", (m.at at time zone b.time_zone)::date as day, to_char(m.at at time zone b.time_zone, 'HH24:MI') as time, m.recipient, m.subject, m.body
         from message m where m.branch_id = b.id order by m.id desc limit 100
       ) x order by x.id desc limit 100`);
    return rows;
  });

  return (
    <>
      <Header me={me} />
      <main style={{ maxWidth: 760 }}>
        <h1>Messages</h1>
        <p className="quiet">What customers and the office are told. Sending real emails is not part of this project, so they are kept here.</p>
        {messages.length === 0 && <p>None yet</p>}
        <ul className="cards">
          {messages.map((message) => (
            <li key={message.id} className="card">
              <span className="quiet">{showDay(message.day)}, {showTime(message.time)}, to {message.recipient}</span>
              <br /><strong>{message.subject}</strong>
              <br />{message.body} <Link href={`/jobs/${message.jobId}`}>Open job<span className="only-read"> for {message.subject}</span></Link>
            </li>
          ))}
        </ul>
      </main>
    </>
  );
}
