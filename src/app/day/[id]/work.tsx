"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Fault, faulty } from "@/components/fault";
import { useSend } from "@/components/use-send";

export function StartButton({ jobId }: { jobId: number }) {
  const router = useRouter();
  const { busy, problem, send } = useSend();
  return (
    <>
      {problem && <p className="notice" role="alert">{problem.message}</p>}
      <button disabled={busy} style={{ width: "100%" }} onClick={async () => { if (await send(`/api/jobs/${jobId}/start`)) router.refresh(); }}>
        Start job
      </button>
    </>
  );
}

export function FinishForm({ jobId, parts, minutes }: { jobId: number; parts: { id: number; name: string }[]; minutes: number }) {
  const router = useRouter();
  const { busy, problem, send } = useSend();
  const [used, setUsed] = useState<{ partId: number; quantity: number }[]>([]);
  const left = parts.filter((part) => !used.some((item) => item.partId === part.id));
  const nameOf = (id: number) => parts.find((part) => part.id === id)?.name;

  return (
    <form
      className="form"
      noValidate
      onSubmit={async (event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        const sent = await send(`/api/jobs/${jobId}/finish`, {
          notes: form.get("notes"),
          minutes: Number(form.get("hours")) * 60 + Number(form.get("minutes")),
          parts: used,
        });
        if (sent) router.refresh();
      }}
    >
      <h2 style={{ marginBottom: 0 }}>Finish the job</h2>
      {problem && <p className="notice" role="alert">{problem.message}</p>}
      <div>
        <label htmlFor="notes">What did you do?</label>
        <textarea id="notes" name="notes" maxLength={4000} {...faulty(problem, "notes")} />
        <Fault problem={problem} field="notes" />
      </div>
      <fieldset>
        <legend>Time worked</legend>
        <div className="chips">
          <span style={{ width: 110 }}>
            <label htmlFor="hours" style={{ fontWeight: 400 }}>Hours</label>
            <input id="hours" name="hours" type="number" inputMode="numeric" min={0} max={24} defaultValue={Math.floor(minutes / 60)} {...faulty(problem, "minutes")} />
          </span>
          <span style={{ width: 110 }}>
            <label htmlFor="minutes" style={{ fontWeight: 400 }}>Minutes</label>
            <input id="minutes" name="minutes" type="number" inputMode="numeric" min={0} max={59} defaultValue={minutes % 60} {...faulty(problem, "minutes")} />
          </span>
        </div>
        <Fault problem={problem} field="minutes" />
      </fieldset>
      <div>
        <label htmlFor="part">Parts used</label>
        {used.map((item) => (
          <div key={item.partId} className="top" style={{ marginBottom: 8, flexWrap: "nowrap" }}>
            <span style={{ flex: 1 }}>{nameOf(item.partId)}</span>
            <input
              aria-label={`Quantity of ${nameOf(item.partId)}`}
              type="number" inputMode="numeric" min={1} max={999} style={{ width: 72 }}
              value={item.quantity || ""}
              onChange={(event) => setUsed(used.map((other) => (other === item ? { ...item, quantity: Number(event.target.value) } : other)))}
            />
            <button type="button" className="second" aria-label={`Remove ${nameOf(item.partId)}`} onClick={() => setUsed(used.filter((other) => other !== item))}>Remove</button>
          </div>
        ))}
        <select id="part" value="" onChange={(event) => setUsed([...used, { partId: Number(event.target.value), quantity: 1 }])} {...faulty(problem, "parts")}>
          <option value="" disabled>Add a part</option>
          {left.map((part) => <option key={part.id} value={part.id}>{part.name}</option>)}
        </select>
        <Fault problem={problem} field="parts" />
      </div>
      <button disabled={busy}>{busy ? "Sending" : "Finish job"}</button>
    </form>
  );
}
