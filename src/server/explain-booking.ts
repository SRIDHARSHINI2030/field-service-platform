import "server-only";
import { showDay, showTime } from "@/lib/show";
import { Refused } from "./action";
import { freeTimes, whyRefused, type Slot } from "./booking";
import type { Database } from "./database";

/**
 * Saves or moves a booking. If the database refuses, the dispatcher learns why in plain words and, where
 * it helps, gets the next free times of that technician. "nothing" is what it means when the save finds
 * nothing to change.
 */
export async function bookOrExplain(
  work: <T>(run: (db: Database) => Promise<T>) => Promise<T>,
  jobId: number,
  slot: Slot,
  save: (db: Database) => Promise<boolean>,
  words: { not: string; changed: string; nothing: string },
) {
  const facts = await work(async (db) => {
    const { rows } = await db.query<{ technician: string; opens: string; closes: string; open: boolean }>(
      `select t.name as technician, to_char(b.opens_at, 'HH24:MI') as opens, to_char(b.closes_at, 'HH24:MI') as closes,
              $3::time >= b.opens_at and $3::time < b.closes_at as open
       from job j join branch b on b.id = j.branch_id join technician t on t.id = $2 where j.id = $1`,
      [jobId, slot.technicianId, slot.time],
    );
    return rows[0];
  });
  if (!facts) throw new Refused(404, "This job or technician was not found.");
  if (!facts.open) throw new Refused(400, `The branch is open from ${showTime(facts.opens)} to ${showTime(facts.closes)}.`);

  let why: ReturnType<typeof whyRefused>;
  try {
    if (await work(save)) return {};
    throw new Refused(409, words.nothing);
  } catch (error) {
    why = whyRefused(error);
    if (!why) throw error;
  }
  if (why === "job changed") throw new Refused(409, words.changed);
  const reason = why === "taken" ? `is taken at ${showTime(slot.time)}` : `does not work for your branch on ${showDay(slot.day)}`;
  throw new Refused(409, `${words.not} ${facts.technician} ${reason}.`, { free: await work((db) => freeTimes(db, jobId, slot)) });
}
