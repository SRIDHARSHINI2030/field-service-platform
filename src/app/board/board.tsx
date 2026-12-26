"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type CSSProperties, type MouseEvent } from "react";
import { leaveTo } from "@/components/leave";
import { useSend } from "@/components/use-send";
import { showDay, showMinutes, showTime, toMinutes, toTime } from "@/lib/show";
import type { Board as BoardData } from "@/server/board";
import { Panel, type Chosen, type Target } from "./panel";
import { useDrag } from "./use-drag";
import styles from "./board.module.css";

const REFRESH_MS = 3000;
const STEP = 30;
const PART = { morning: "morning", afternoon: "afternoon", any: "any time" } as Record<string, string>;

function find(board: BoardData, jobId: number | null): Chosen | null {
  const booking = board.bookings.find((item) => item.jobId === jobId);
  if (booking) return { ...booking, booking };
  const job = board.waiting.find((item) => item.id === jobId);
  return job ? { ...job, jobId: job.id, booking: null } : null;
}

export function Board({ first, canChange, firstJob }: { first: BoardData; canChange: boolean; firstJob: number | null }) {
  const [board, setBoard] = useState(first);
  const [offline, setOffline] = useState(false);
  const [chosenId, setChosenId] = useState(firstJob);
  const [byKeyboard, setByKeyboard] = useState(false);
  const [target, setTarget] = useState<Target>(() => {
    const booking = find(first, firstJob)?.booking;
    return { technicianId: booking?.technicianId ?? first.technicians[0]?.id ?? 0, day: first.day, time: booking?.starts ?? first.branch.opens };
  });
  /** Where the dragged job would land. The rest of the page stays as it is, so that no row moves away under the pointer. */
  const [drop, setDrop] = useState<(Target & { minutes: number }) | null>(null);
  const [done, setDone] = useState("");
  const { busy, problem, send, clear } = useSend();
  const asked = useRef(0);
  const doneLine = useRef<HTMLParagraphElement>(null);

  const { branch, day, technicians, waiting } = board;
  const opens = toMinutes(branch.opens);
  const length = toMinutes(branch.closes) - opens;
  const times = Array.from({ length: length / STEP }, (_, i) => toTime(opens + i * STEP));
  const chosen = find(board, chosenId);

  const refresh = useCallback(async () => {
    const number = (asked.current += 1);
    try {
      const answer = await fetch(`/api/board?branch=${branch.id}&day=${day}${chosenId ? `&job=${chosenId}` : ""}`);
      if (answer.status === 401) return leaveTo("/sign-in");
      if (!answer.ok) throw new Error();
      const fresh: BoardData = await answer.json();
      // A slow answer must not replace a newer one.
      if (number === asked.current) setBoard(fresh);
      setOffline(false);
    } catch {
      setOffline(true);
    }
  }, [branch.id, day, chosenId]);

  useEffect(() => {
    const timer = setInterval(() => document.visibilityState === "visible" && void refresh(), REFRESH_MS);
    return () => clearInterval(timer);
  }, [refresh]);

  // The form is gone after a save. The focus goes to the message, so that the keyboard and a screen
  // reader go on from there.
  useEffect(() => {
    if (done) doneLine.current?.focus();
  }, [done]);

  function choose(jobId: number | null, keyboard = false) {
    clear();
    setDone("");
    setChosenId(jobId);
    setByKeyboard(keyboard);
    const booking = find(board, jobId)?.booking;
    setTarget((old) => (booking ? { technicianId: booking.technicianId, day, time: booking.starts } : { ...old, day }));
  }

  async function finish(sent: Promise<boolean>, text: string) {
    setDone("");
    const saved = await sent;
    await refresh();
    if (saved) {
      setChosenId(null);
      setDone(text);
    }
    return saved;
  }

  async function save({ booking, jobId, number }: Chosen, where: Target) {
    const name = technicians.find((technician) => technician.id === where.technicianId)?.name;
    const when = `${name}, ${showDay(where.day)} at ${showTime(where.time)}.`;
    const saved = await (booking
      ? finish(send(`/api/jobs/${jobId}/move`, { ...where, version: booking.version }), `J-${number} is moved to ${when}`)
      : finish(send("/api/bookings", { ...where, jobId }), `J-${number} is booked for ${when}`));
    setDrop(null);
    if (!saved) {
      setChosenId(jobId);
      setTarget(where);
    }
  }

  const nthTime = (step: number) => times[Math.min(Math.max(step, 0), times.length - 1)] ?? branch.opens;
  /** A new job starts at the half hour under the pointer. A booking follows with its left edge. */
  const timeAt = (spot: { pointer: number; edge: number }, booking: Chosen["booking"]) =>
    nthTime(booking ? Math.round((spot.edge * length) / STEP) : Math.floor((spot.pointer * length) / STEP));

  const { dragging, grab, wasDrag } = useDrag<number>({
    over(jobId, spot) {
      const item = find(board, jobId);
      setDrop(item && spot ? { technicianId: spot.technicianId, day, time: timeAt(spot, item.booking), minutes: item.minutes } : null);
    },
    drop(jobId, spot) {
      const item = find(board, jobId);
      if (!item || !spot) return setDrop(null);
      const where = { technicianId: spot.technicianId, day, time: timeAt(spot, item.booking) };
      if (item.booking && item.booking.technicianId === where.technicianId && item.booking.starts === where.time) return setDrop(null);
      void save(item, where);
    },
  });

  /** With a job chosen, a click on a free place in a row fills in the form. */
  function pick(event: MouseEvent<HTMLDivElement>, technicianId: number) {
    if (wasDrag() || !chosen || !canChange) return;
    const box = event.currentTarget.getBoundingClientRect();
    clear();
    setTarget({ technicianId, day, time: nthTime(Math.floor((((event.clientX - box.left) / box.width) * length) / STEP)) });
  }

  const place = (from: number, to: number): CSSProperties => {
    const start = Math.min(length, Math.max(0, from - opens));
    const end = Math.min(length, Math.max(0, to - opens));
    return { left: `${(start / length) * 100}%`, width: `${(Math.max(0, end - start) / length) * 100}%` };
  };
  // After midnight the clock starts again, so an end before the start means the next day.
  const until = (start: string, end: string) => (toMinutes(end) < toMinutes(start) ? 24 * 60 : toMinutes(end));
  const isMoved = chosen && !(chosen.booking?.technicianId === target.technicianId && chosen.booking.starts === target.time);
  const ghost = drop ?? (isMoved && canChange && target.day === day ? { ...target, minutes: chosen.minutes } : null);

  return (
    <div className={dragging ? `${styles.layout} ${styles.dragging}` : styles.layout}>
      <section aria-labelledby="waiting" className={styles.waiting}>
        <h2 id="waiting">To book: {board.waitingCount}</h2>
        {waiting.length === 0 && <p className="quiet">No job is waiting.</p>}
        <ul>
          {waiting.map((item) => (
            <li key={item.id}>
              <button
                className={styles.job}
                aria-pressed={canChange ? item.id === chosenId : undefined}
                disabled={!canChange}
                onPointerDown={canChange ? grab(item.id) : undefined}
                onClick={(event) => !wasDrag() && choose(item.id === chosenId ? null : item.id, event.detail === 0)}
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
        {done && <p className={styles.done} ref={doneLine} tabIndex={-1}>{done}</p>}
        {!chosen && !done && canChange && (
          <p className={styles.hint}>Drag a job to a technician, or choose it and fill in the form. Bookings can be moved the same way.</p>
        )}
        {chosen && canChange && (
          <Panel
            key={chosen.jobId}
            chosen={chosen}
            target={target}
            technicians={technicians}
            times={times}
            busy={busy}
            problem={problem}
            takeFocus={byKeyboard}
            onTarget={(next) => { clear(); setTarget(next); }}
            onSave={(next) => void save(chosen, next)}
            onStep={(step) => void finish(send(`/api/jobs/${chosen.jobId}/${step}`), step === "cancel" ? `J-${chosen.number} is canceled.` : `J-${chosen.number} is back in “To book”.`)}
            onClose={() => choose(null)}
          />
        )}

        <div className={styles.scroll} tabIndex={0} role="group" aria-label="Bookings by technician">
          <div className={styles.grid} style={{ "--hours": length / 60 } as CSSProperties}>
            <div className={styles.head} aria-hidden="true">
              <span />
              <div className={styles.hours}>
                {Array.from({ length: length / 60 }, (_, i) => <span key={i}>{showTime(toTime(opens + i * 60)).replace(":00", "")}</span>)}
              </div>
            </div>
            {technicians.map(({ id, name, loan }) => (
              <div key={id} className={styles.row}>
                <div className={styles.name}>
                  <strong>{name}</strong>
                  {loan && <span>{loan.borrowed ? "from" : "also in"} {loan.branch} until {showDay(loan.lastDay).slice(5)}</span>}
                </div>
                <div data-technician={id} className={chosen ? `${styles.line} ${styles.open}` : styles.line} onClick={(event) => pick(event, id)}>
                  {board.busy.filter((item) => item.technicianId === id).map((item) => (
                    <span key={item.starts} className={styles.busy} style={place(toMinutes(item.starts), until(item.starts, item.free))}>
                      Busy<span className="only-read"> for the other branch, {showTime(item.starts)} to {showTime(item.free)}</span>
                    </span>
                  ))}
                  {board.bookings.filter((booking) => booking.technicianId === id).map((booking) => {
                    const start = toMinutes(booking.starts);
                    const end = until(booking.starts, booking.ends);
                    const canMove = canChange && booking.status === "booked";
                    const look = {
                      className: `${styles.booking} ${canMove ? styles.movable : ""} ${booking.status === "booked" ? "" : styles[booking.status]}`,
                      style: place(start, end),
                      title: `${booking.kind}, ${booking.customer}`,
                    };
                    const words = (
                      <>
                        <b>{booking.kind}</b>
                        <span>{booking.customer}</span>
                        <span className="only-read">, {showTime(booking.starts)} to {showTime(booking.ends)}, {booking.status}</span>
                      </>
                    );
                    return (
                      <div key={booking.id}>
                        <span className={styles.travel} style={place(end, Math.max(end, until(booking.starts, booking.free)))} />
                        {canChange ? (
                          <button
                            {...look}
                            aria-pressed={booking.jobId === chosenId}
                            onPointerDown={canMove ? grab(booking.jobId) : undefined}
                            onClick={(event) => {
                              event.stopPropagation();
                              if (!wasDrag()) choose(booking.jobId === chosenId ? null : booking.jobId, event.detail === 0);
                            }}
                          >
                            {words}
                          </button>
                        ) : (
                          <Link {...look} href={`/jobs/${booking.jobId}`}>{words}</Link>
                        )}
                      </div>
                    );
                  })}
                  {ghost?.technicianId === id && (
                    <span className={styles.ghost} style={place(toMinutes(ghost.time), toMinutes(ghost.time) + ghost.minutes)} aria-hidden="true">{showTime(ghost.time)}</span>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
        <p className="quiet">
          The gray bar after a job is {branch.travelMinutes} minutes for the drive. Times are {branch.name} time.
          {board.busy.length > 0 && " “Busy” is work for another branch."}
        </p>
      </section>
    </div>
  );
}
