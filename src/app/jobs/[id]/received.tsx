"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Fault, faulty } from "@/components/fault";
import { useSend } from "@/components/use-send";

const WAYS = [["check", "Check"], ["cash", "Cash"], ["bank transfer", "Bank transfer"]] as const;

/** For money that did not come by card. */
export function Received({ invoice, today }: { invoice: number; today: string }) {
  const router = useRouter();
  const { busy, problem, send } = useSend();
  const [open, setOpen] = useState(false);
  if (!open) return <button className="second" onClick={() => setOpen(true)}>Paid without a card</button>;
  return (
    <form
      className="form card"
      style={{ flexBasis: "100%" }}
      noValidate
      onSubmit={async (event) => {
        event.preventDefault();
        const values = new FormData(event.currentTarget);
        if (await send(`/api/invoices/${invoice}/received`, { how: values.get("how") ?? undefined, day: values.get("day") })) router.refresh();
      }}
    >
      {problem && <p className="notice" role="alert">{problem.message}</p>}
      <fieldset {...faulty(problem, "how")}>
        <legend>How was the whole amount paid?</legend>
        <div className="chips">{WAYS.map(([value, name]) => <label key={value}><input type="radio" name="how" value={value} />{name}</label>)}</div>
        <Fault problem={problem} field="how" />
      </fieldset>
      <div>
        <label htmlFor="day">On which day did it come in?</label>
        <input id="day" name="day" type="date" max={today} defaultValue={today} {...faulty(problem, "day")} />
        <Fault problem={problem} field="day" />
      </div>
      <div className="chips">
        <button disabled={busy}>Save payment</button>
        <button type="button" className="second" onClick={() => setOpen(false)}>Close without saving</button>
      </div>
    </form>
  );
}
