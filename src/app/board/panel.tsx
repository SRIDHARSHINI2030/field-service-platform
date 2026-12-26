"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { Problem } from "@/components/use-send";
import { showDay, showMinutes, showTime } from "@/lib/show";
import type { Board } from "@/server/board";
import styles from "./board.module.css";

export interface Target {
  technicianId: number;
  day: string;
  time: string;
}

export interface Chosen {
  jobId: number;
  number: number;
  kind: string;
  customer: string;
  minutes: number;
  /** Null for a job that waits. */
  booking: Board["bookings"][number] | null;
}

interface Props {
  chosen: Chosen;
  target: Target;
  technicians: Board["technicians"];
  times: string[];
  busy: boolean;
  problem: Problem | null;
  /** The person came here with the keyboard, so the form gets the focus. */
  takeFocus: boolean;
  onTarget: (target: Target) => void;
  onSave: (target: Target) => void;
  onStep: (step: "take-back" | "cancel") => void;
  onClose: () => void;
}

/** Everything that can be done with the chosen job, without dragging. */
export function Panel({ chosen, target, technicians, times, busy, problem, takeFocus, onTarget, onSave, onStep, onClose }: Props) {
  const first = useRef<HTMLSelectElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const [asking, setAsking] = useState(false);
  const { booking } = chosen;
  const canChange = !booking || booking.status === "booked";

  useEffect(() => {
    // On a phone the form opens below the list of jobs, outside the screen.
    box.current?.scrollIntoView({ block: "nearest" });
    if (takeFocus) first.current?.focus();
  }, [takeFocus]);

  return (
    <div className={styles.panel} ref={box} onKeyDown={(event) => event.key === "Escape" && onClose()}>
      <div className={styles.what}>
        <strong>J-{chosen.number}, {chosen.kind}</strong>, {showMinutes(chosen.minutes)}, {chosen.customer}
        {booking && <><br /><span className="quiet">Now {technicians.find((one) => one.id === booking.technicianId)?.name}, {showTime(booking.starts)}</span></>}
      </div>

      {canChange ? (
        <form className={styles.form} onSubmit={(event) => { event.preventDefault(); onSave(target); }}>
          <div>
            <label htmlFor="technician">Technician</label>
            <select id="technician" ref={first} value={target.technicianId} onChange={(event) => onTarget({ ...target, technicianId: Number(event.target.value) })}>
              {technicians.map(({ id, name, loan }) => <option key={id} value={id}>{name}{loan?.borrowed && ` (from ${loan.branch})`}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="day">Day</label>
            <input id="day" type="date" required value={target.day} onChange={(event) => onTarget({ ...target, day: event.target.value })} />
          </div>
          <div>
            <label htmlFor="time">Start</label>
            <select id="time" value={target.time} onChange={(event) => onTarget({ ...target, time: event.target.value })}>
              {times.map((time) => <option key={time} value={time}>{showTime(time)}</option>)}
            </select>
          </div>
          <button disabled={busy}>{booking ? "Move" : "Book"}</button>
        </form>
      ) : (
        <p>{booking?.status === "finished" ? "The work is finished." : "The technician is working on it."}</p>
      )}

      {problem && (
        <div className={styles.taken} role="alert">
          <strong>{problem.message}</strong>
          {problem.free && problem.free.length > 0 && (
            <div className="chips">
              {problem.free.map((slot) => (
                <button key={`${slot.day} ${slot.time}`} className="second" disabled={busy} onClick={() => onSave({ ...target, ...slot })}>
                  {booking ? "Move to" : "Book"} {slot.day === target.day ? "" : `${showDay(slot.day)}, `}{showTime(slot.time)}
                </button>
              ))}
            </div>
          )}
          {problem.free?.length === 0 && <p>There is no free time in the next two weeks.</p>}
        </div>
      )}

      {asking ? (
        <div className={styles.steps} role="group" aria-label={`Cancel J-${chosen.number}?`}>
          <span>Cancel J-{chosen.number}? The customer will see it as canceled.</span>
          <button disabled={busy} onClick={() => onStep("cancel")}>Yes, cancel it</button>
          <button className="second" autoFocus onClick={() => setAsking(false)}>No</button>
        </div>
      ) : (
        <div className={styles.steps}>
          <Link className="button second" href={`/jobs/${chosen.jobId}`}>Open job</Link>
          {booking && canChange && <button className="second" disabled={busy} onClick={() => onStep("take-back")}>Back to “To book”</button>}
          {canChange && <button className="second" disabled={busy} onClick={() => setAsking(true)}>Cancel job</button>}
          <button className="second" onClick={onClose}>Close</button>
        </div>
      )}
    </div>
  );
}
