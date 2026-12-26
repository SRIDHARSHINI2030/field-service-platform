"use client";

import { useRouter } from "next/navigation";
import { showDay } from "@/lib/show";
import type { Loan } from "@/server/loans";
import { useSend } from "./use-send";

function EndLoan({ id, begun, technician }: { id: number; begun: boolean; technician: string }) {
  const router = useRouter();
  const { busy, problem, send } = useSend();
  return (
    <>
      <button
        className="second"
        disabled={busy}
        aria-label={begun ? `End the loan of ${technician} after today` : `Cancel the loan of ${technician}`}
        onClick={async () => { if (await send(`/api/loans/${id}/end`)) router.refresh(); }}
      >
        {begun ? "End after today" : "Cancel"}
      </button>
      {problem && <p className="notice" role="alert" style={{ width: "100%", margin: 0 }}>{problem.message}</p>}
    </>
  );
}

export function LoanList({ loans }: { loans: Loan[] }) {
  if (loans.length === 0) return <p className="quiet">Nobody is lent at the moment.</p>;
  return (
    <ul className="cards">
      {loans.map((loan) => (
        <li key={loan.id} className="card">
          <div className="top">
            <span>
              <strong>{loan.technician}</strong>
              <br />{loan.home} to {loan.to}, {loan.firstDay === loan.lastDay ? showDay(loan.firstDay) : `${showDay(loan.firstDay)} to ${showDay(loan.lastDay)}`}
            </span>
            {!(loan.begun && loan.lastDayIsToday) && <EndLoan id={loan.id} begun={loan.begun} technician={loan.technician} />}
          </div>
        </li>
      ))}
    </ul>
  );
}
