"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Fault, faulty } from "@/components/fault";
import { MakeLink } from "@/components/link-box";
import { StepButton } from "@/components/step-button";
import { useSend } from "@/components/use-send";

export interface Person { id: number; name: string; email: string; role: "dispatcher" | "technician"; active: boolean; hasPassword: boolean }

export function PersonRow({ person }: { person: Person }) {
  const router = useRouter();
  const { busy, problem, send, clear } = useSend();
  const [open, setOpen] = useState(false);
  const { id, name, email, role, active, hasPassword } = person;
  const state = active ? (hasPassword ? "" : ", no password yet") : ", account is off";

  return (
    <li className="card">
      <div className="top">
        <span><strong>{name}</strong><br /><span className="quiet">{role === "dispatcher" ? "Dispatcher" : "Technician"}, {email}{state}</span></span>
        <button type="button" className="second" aria-expanded={open} aria-label={open ? `Close ${name}` : `Change ${name}`} onClick={() => { clear(); setOpen(!open); }}>{open ? "Close" : "Change"}</button>
      </div>
      {open && (
        <div className="form" style={{ marginTop: 14 }}>
          {active && (
            <form
              className="form"
              noValidate
              onSubmit={async (event) => {
                event.preventDefault();
                if (await send(`/api/people/${id}`, Object.fromEntries(new FormData(event.currentTarget)))) {
                  setOpen(false);
                  router.refresh();
                }
              }}
            >
              {problem && <p className="notice" role="alert">{problem.message}</p>}
              <div>
                <label htmlFor={`name${id}`}>Name</label>
                <input id={`name${id}`} name="name" defaultValue={name} maxLength={100} autoComplete="off" {...faulty(problem, "name")} />
                <Fault problem={problem} field="name" />
              </div>
              <div>
                <label htmlFor={`email${id}`}>Email</label>
                <input id={`email${id}`} name="email" type="email" defaultValue={email} maxLength={200} autoComplete="off" {...faulty(problem, "email")} />
                <Fault problem={problem} field="email" />
              </div>
              <button disabled={busy} style={{ justifySelf: "start" }}>Save</button>
            </form>
          )}
          <div className="chips">
            {active && <MakeLink to={`/api/people/${id}/link`} name={name} />}
            <StepButton second to={`/api/people/${id}/${active ? "off" : "on"}`}>{active ? "Turn the account off" : "Turn the account on"}</StepButton>
          </div>
          <p className="quiet" style={{ margin: 0 }}>
            {active
              ? "A link is for somebody who has no password yet or forgot it. Turning the account off signs the person out at once. Old jobs stay as they are."
              : "The person cannot sign in and cannot be booked."}
          </p>
        </div>
      )}
    </li>
  );
}
