"use client";

import { useRouter } from "next/navigation";
import { useRef } from "react";
import { Fault, faulty } from "@/components/fault";
import { useSend } from "@/components/use-send";
import styles from "./loans.module.css";

interface Props {
  branches: { id: number; name: string; today: string }[];
  technicians: { id: number; name: string; branchId: number }[];
}

export function LoanForm({ branches, technicians }: Props) {
  const router = useRouter();
  const form = useRef<HTMLFormElement>(null);
  const { busy, problem, send } = useSend();
  const today = branches[0]?.today;

  return (
    <form
      className="form"
      noValidate
      ref={form}
      onSubmit={async (event) => {
        event.preventDefault();
        const values = new FormData(event.currentTarget);
        const number = (name: string) => (values.get(name) ? Number(values.get(name)) : undefined);
        const sent = await send("/api/loans", {
          technicianId: number("technicianId"),
          toBranchId: number("toBranchId"),
          firstDay: values.get("firstDay"),
          lastDay: values.get("lastDay"),
        });
        if (sent) {
          form.current?.reset();
          router.refresh();
        }
      }}
    >
      {problem && <p className="notice" role="alert">{problem.message}</p>}
      <div className={styles.fields}>
        <div>
          <label htmlFor="technicianId">Technician</label>
          <select id="technicianId" name="technicianId" defaultValue="" {...faulty(problem, "technicianId")}>
            <option value="" disabled>Choose</option>
            {branches.map((branch) => (
              <optgroup key={branch.id} label={branch.name}>
                {technicians.filter((one) => one.branchId === branch.id).map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
              </optgroup>
            ))}
          </select>
          <Fault problem={problem} field="technicianId" />
        </div>
        <div>
          <label htmlFor="toBranchId">To branch</label>
          <select id="toBranchId" name="toBranchId" defaultValue="" {...faulty(problem, "toBranchId")}>
            <option value="" disabled>Choose</option>
            {branches.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
          </select>
          <Fault problem={problem} field="toBranchId" />
        </div>
        <div>
          <label htmlFor="firstDay">First day</label>
          <input id="firstDay" name="firstDay" type="date" min={today} defaultValue={today} {...faulty(problem, "firstDay")} />
          <Fault problem={problem} field="firstDay" />
        </div>
        <div>
          <label htmlFor="lastDay">Last day</label>
          <input id="lastDay" name="lastDay" type="date" min={today} defaultValue={today} {...faulty(problem, "lastDay")} />
          <Fault problem={problem} field="lastDay" />
        </div>
      </div>
      <button disabled={busy} className={styles.send}>{busy ? "Saving" : "Lend"}</button>
    </form>
  );
}

export function EndLoan({ id, begun, technician }: { id: number; begun: boolean; technician: string }) {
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
