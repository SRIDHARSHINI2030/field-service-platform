import type { Metadata } from "next";
import { Header } from "@/components/header";
import { LoanList } from "@/components/loan-list";
import { currentLoans } from "@/server/loans";
import { forPage } from "@/server/page";
import { LoanForm } from "./loan-form";

export const metadata: Metadata = { title: "Lending" };

export default async function LoansPage() {
  const { me, data } = await forPage("PAGE /loans", async (db) => {
    const branches = await db.query<{ id: number; name: string; today: string }>("select id, name, (now() at time zone time_zone)::date as today from branch order by id");
    const technicians = await db.query<{ id: number; name: string; branchId: number }>(`select id, name, branch_id as "branchId" from technician where works order by name`);
    return { branches: branches.rows, technicians: technicians.rows, loans: await currentLoans(db) };
  });

  return (
    <>
      <Header me={me} />
      <main style={{ maxWidth: 760 }}>
        <h1>Lend a technician</h1>
        <p className="quiet">For these days both branches can book the technician. Each sees the other’s jobs only as “Busy”.</p>
        <LoanForm branches={data.branches} technicians={data.technicians} />

        <h2>Now and coming up</h2>
        <LoanList loans={data.loans} />
      </main>
    </>
  );
}
