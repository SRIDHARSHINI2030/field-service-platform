import type { Metadata } from "next";
import { Header } from "@/components/header";
import { showDay } from "@/lib/show";
import { forPage } from "@/server/page";
import { EndLoan, LoanForm } from "./loan-form";

export const metadata: Metadata = { title: "Lending" };

interface Loan { id: number; technician: string; home: string; to: string; firstDay: string; lastDay: string; begun: boolean; today: boolean }

export default async function LoansPage() {
  const { me, data } = await forPage("PAGE /loans", async (db) => {
    const branches = await db.query<{ id: number; name: string; today: string }>("select id, name, (now() at time zone time_zone)::date as today from branch order by id");
    const technicians = await db.query<{ id: number; name: string; branchId: number }>(`select id, name, branch_id as "branchId" from technician order by name`);
    const loans = await db.query<Loan>(
      `select l.id, t.name as technician, h.name as home, o.name as to, l.first_day as "firstDay", l.last_day as "lastDay",
              l.first_day <= d.today as begun, l.last_day = d.today as today
       from loan l join technician t on t.id = l.technician_id join branch h on h.id = l.home_branch_id join branch o on o.id = l.to_branch_id
       cross join lateral (select (now() at time zone o.time_zone)::date as today) d
       where not l.canceled and l.last_day >= d.today
       order by l.first_day, t.name`);
    return { branches: branches.rows, technicians: technicians.rows, loans: loans.rows };
  });

  return (
    <>
      <Header me={me} />
      <main style={{ maxWidth: 760 }}>
        <h1>Lend a technician</h1>
        <p className="quiet">For these days both branches can book the technician. Each sees the other’s jobs only as “Busy”.</p>
        <LoanForm branches={data.branches} technicians={data.technicians} />

        <h2>Now and coming up</h2>
        {data.loans.length === 0 && <p className="quiet">Nobody is lent at the moment.</p>}
        <ul className="cards">
          {data.loans.map((loan) => (
            <li key={loan.id} className="card">
              <div className="top">
                <span>
                  <strong>{loan.technician}</strong>
                  <br />{loan.home} to {loan.to}, {loan.firstDay === loan.lastDay ? showDay(loan.firstDay) : `${showDay(loan.firstDay)} to ${showDay(loan.lastDay)}`}
                </span>
                {!(loan.begun && loan.today) && <EndLoan id={loan.id} begun={loan.begun} technician={loan.technician} />}
              </div>
            </li>
          ))}
        </ul>
      </main>
    </>
  );
}
