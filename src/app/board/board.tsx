"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type CSSProperties, type MouseEvent } from "react";
import { leaveTo } from "@/components/leave";
import { useSend } from "@/components/use-send";
import { showDay, showMinutes, showTime, toMinutes, toTime } from "@/lib/show";
import type { Board as BoardData } from "@/server/board";
import styles from "./board.module.css";

const REFRESH_MS = 3000;
const STEP = 30;
const PART = { morning: "morning", afternoon: "afternoon", any: "any time" } as Record<string, string>;

export function Board({ first, canBook }: { first: BoardData; canBook: boolean }) {
  const [board, setBoard] = useState(first);
  const [offline, setOffline] = useState(false);
  const [jobId, setJobId] = useState<number | null>(null);
  const [technicianId, setTechnicianId] = useState(first.technicians[0]?.id ?? 0);
  const [time, setTime] = useState(first.branch.opens);
  const [done, setDone] = useState("");
  const { busy, problem, send, clear } = useSend();
  const asked = useRef(0);

  const { branch, day, technicians, waiting } = board;
  const opens = toMinutes(branch.opens);
  const length = toMinutes(branch.closes) - opens;
  const job = waiting.find((item) => item.id === jobId);

  const refresh = useCallback(async () => {
    const number = (asked.current += 1);
    try {
      const answer = await fetch(`/api/board?branch=${branch.id}&day=${day}`);
      if (answer.status === 401) return leaveTo("/sign-in");
      if (!answer.ok) throw new Error();
      const fresh: BoardData = await answer.json();
      // A slow answer must not replace a newer one.
      if (number === asked.current) setBoard(fresh);
      setOffline(false);
    } catch {
      setOffline(true);
    }
  }, [branch.id, day]);

  useEffect(() => {
    const timer = setInterval(() => document.visibilityState === "visible" && void refresh(), REFRESH_MS);
    return () => clearInterval(timer);
  }, [refresh]);

  async function book(onDay: string, at: string) {
    if (!job) return;
    setDone("");
    const booked = await send("/api/bookings", { jobId: job.id, technicianId, day: onDay, time: at });
    await refresh();
    if (booked) {
      const name = technicians.find((technician) => technician.id === technicianId)?.name;
      setDone(`J-${job.number} is booked for ${name}, ${showDay(onDay)} at ${showTime(at)}.`);
      setJobId(null);
    }
  }

  /** A click in a technician's row picks that person and the half hour under the pointer. */
  function pick(event: MouseEvent<HTMLDivElement>, id: number) {
    if (!job) return;
    const box = event.currentTarget.getBoundingClientRect();
    const minutes = Math.floor(((event.clientX - box.left) / box.width) * length / STEP) * STEP;
    setTechnicianId(id);
    setTime(toTime(opens + Math.max(0, minutes)));
    clear();
  }

  const place = (from: number, to: number): CSSProperties => {
    const start = Math.max(0, from - opens);
    const end = Math.min(length, to - opens);
    return { left: `${(start / length) * 100}%`, width: `${(Math.max(0, end - start) / length) * 100}%` };
  };
  // After midnight the clock starts again, so an end before the start means the next day.
  const until = (start: string, end: string) => (toMinutes(end) < toMinutes(start) ? 24 * 60 : toMinutes(end));
  const times = Array.from({ length: length / STEP }, (_, i) => toTime(opens + i * STEP));

  return (
    <div className={styles.layout}>
      <section aria-labelledby="waiting" className={styles.waiting}>
        <h2 id="waiting">To book: {board.waitingCount}</h2>
        {waiting.length === 0 && <p className="quiet">No job is waiting.</p>}
        <ul>
          {waiting.map((item) => (
            <li key={item.id}>
              <button
                className={styles.job}
                aria-pressed={canBook ? item.id === jobId : undefined}
                disabled={!canBook}
                onClick={() => {
                  setJobId(item.id === jobId ? null : item.id);
                  setDone("");
                  clear();
                }}
              >
                <strong>{item.kind}</strong>
                <span>J-{item.number}, {showMinutes(item.minutes)}{item.urgent && <b className={styles.urgent}> urgent</b>}</span>
                <span>{item.customer}, {item.street}</span>
                {item.wantedOn && <span>Wants {showDay(item.wantedOn)}, {PART[item.wantedPart]}</span>}
                {item.details && <span className={styles.details}>{item.details}</span>}
              </button>
            </li>
          ))}
        </ul>
        {board.waitingCount > waiting.length && <p className="quiet">The first {waiting.length} are shown, urgent ones first.</p>}
      </section>

      <section aria-label="Bookings" className={styles.right}>
        {offline && <p className="notice" role="status">No connection. The board may be out of date. Trying again.</p>}
        <div aria-live="polite">{done && <p className={styles.done}>{done}</p>}</div>
        {canBook && !job && !done && waiting.length > 0 && <p className={styles.hint}>Choose a job from “To book” to give it to a technician.</p>}
        {job && (
          <form
            className={styles.book}
            onSubmit={(event) => {
              event.preventDefault();
              void book(day, time);
            }}
          >
            <p className={styles.what}><strong>J-{job.number}, {job.kind}</strong><br />{showMinutes(job.minutes)}, {showDay(day)}</p>
            <div>
              <label htmlFor="technician">Technician</label>
              <select id="technician" value={technicianId} onChange={(event) => { setTechnicianId(Number(event.target.value)); clear(); }}>
                {technicians.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="time">Start</label>
              <select id="time" value={time} onChange={(event) => { setTime(event.target.value); clear(); }}>
                {times.map((value) => <option key={value} value={value}>{showTime(value)}</option>)}
              </select>
            </div>
            <button disabled={busy}>{busy ? "Booking" : "Book"}</button>
          </form>
        )}
        {problem && (
          <div className={styles.taken} role="alert">
            <p><strong>{problem.message}</strong>{problem.free && job && <><br />J-{job.number} stays in “To book”.{problem.free.length > 0 && " Free next:"}</>}</p>
            {problem.free && job && (
              <div className="chips">
                {problem.free.map((slot) => (
                  <button key={`${slot.day} ${slot.time}`} className="second" disabled={busy} onClick={() => book(slot.day, slot.time)}>
                    Book {slot.day === day ? "" : `${showDay(slot.day)}, `}{showTime(slot.time)}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
        <div className={styles.scroll} tabIndex={0} role="group" aria-label="Bookings by technician">
          <div className={styles.grid} style={{ "--hours": length / 60 } as CSSProperties}>
            <div className={styles.head} aria-hidden="true">
              <span />
              <div className={styles.hours}>
                {Array.from({ length: length / 60 }, (_, i) => <span key={i}>{showTime(toTime(opens + i * 60)).replace(":00", "")}</span>)}
              </div>
            </div>
            {technicians.map((technician) => (
              <div key={technician.id} className={styles.row}>
                <strong>{technician.name}</strong>
                <div className={job ? `${styles.line} ${styles.open}` : styles.line} onClick={(event) => pick(event, technician.id)}>
                  {board.bookings.filter((booking) => booking.technicianId === technician.id).map((booking) => {
                    const start = toMinutes(booking.starts);
                    const end = until(booking.starts, booking.ends);
                    return (
                      <div key={booking.id}>
                        <span className={styles.travel} style={place(end, Math.max(end, until(booking.starts, booking.free)))} />
                        <Link
                          href={`/jobs/${booking.jobId}`}
                          className={`${styles.booking} ${booking.status === "finished" ? styles.finished : ""}`}
                          style={place(start, end)}
                          title={`${booking.kind}, ${booking.customer}`}
                          onClick={(event) => event.stopPropagation()}
                        >
                          <b>{booking.kind}</b>
                          <span>{booking.customer}</span>
                          <span className="only-read">, {showTime(booking.starts)} to {showTime(booking.ends)}, {booking.status}</span>
                        </Link>
                      </div>
                    );
                  })}
                  {job && technician.id === technicianId && (
                    <span className={styles.ghost} style={place(toMinutes(time), toMinutes(time) + job.minutes)} aria-hidden="true" />
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
        <p className="quiet">The gray bar after a job is {branch.travelMinutes} minutes for the drive. Times are {branch.name} time.</p>

      </section>
    </div>
  );
}
