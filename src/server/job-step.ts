import "server-only";
import { Refused } from "./action";
import { whyRefused } from "./booking";
import type { Database } from "./database";

/** One step in the life of a job. The database refuses a step that no longer fits, for example because someone else was faster. */
export async function stepJob(work: <T>(run: (db: Database) => Promise<T>) => Promise<T>, sql: string, id: number, tooLate: string) {
  const done = await work((db) => db.query(sql, [id])).then(({ rowCount }) => rowCount === 1, (error) => {
    if (whyRefused(error) === "job changed") return false;
    throw error;
  });
  if (!done) throw new Refused(409, tooLate);
  return {};
}
