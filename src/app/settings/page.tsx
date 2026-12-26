import type { Metadata } from "next";
import { Header } from "@/components/header";
import { showDay, showTime } from "@/lib/show";
import { forPage } from "@/server/page";
import { AddPart, BranchRow, PartRow, type BranchSettings, type Part } from "./rows";

export const metadata: Metadata = { title: "Settings" };

export default async function SettingsPage() {
  const { me, data } = await forPage("PAGE /settings", async (db) => {
    const branches = await db.query<BranchSettings>(
      `select id, name, tax_rate as "taxRate", labor_cents_per_hour as labor, travel_minutes as travel from branch order by id`);
    const parts = await db.query<Part>("select id, name, price_cents as price, offered from part order by offered desc, name");
    // Shown on the clock of the first branch, where the owner sits.
    const events = await db.query<{ id: number; day: string; time: string; who: string; what: string }>(
      `select e.id, (e.at at time zone b.time_zone)::date as day, to_char(e.at at time zone b.time_zone, 'HH24:MI') as time, e.who, e.what
       from office_event e join branch b on b.id = 1 order by e.id desc limit 30`);
    return { branches: branches.rows, parts: parts.rows, events: events.rows };
  });

  return (
    <>
      <Header me={me} />
      <main style={{ maxWidth: 860 }}>
        <h1>Settings</h1>
        <p className="quiet">Changes count from now on. Quotes and invoices that exist keep their tax and their prices, and bookings keep their time for the drive.</p>

        <h2>Branches</h2>
        {data.branches.map((branch) => <BranchRow key={`${branch.id} ${branch.taxRate} ${branch.labor} ${branch.travel}`} branch={branch} />)}

        <h2>Parts</h2>
        {data.parts.map((part) => <PartRow key={`${part.id} ${part.name} ${part.price} ${part.offered}`} part={part} />)}
        <h2>Add a part</h2>
        <AddPart />

        <h2>What was changed</h2>
        {data.events.length === 0 ? <p className="quiet">Nothing yet.</p> : (
          <table>
            <tbody>
              {data.events.map((event) => <tr key={event.id}><td className="quiet">{showDay(event.day)}, {showTime(event.time)}</td><td>{event.what}</td><td>{event.who}</td></tr>)}
            </tbody>
          </table>
        )}
      </main>
    </>
  );
}
