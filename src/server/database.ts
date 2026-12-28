import "server-only";
import pg from "pg";
import type { Role } from "./permissions";

// Ids and counts fit into a number. Dates stay text, because a calendar day has no time zone.
pg.types.setTypeParser(pg.types.builtins.INT8, Number);
pg.types.setTypeParser(pg.types.builtins.DATE, (value) => value);

export interface Me {
  id: number;
  role: Role;
  name: string;
  branchId: number | null;
  customerId: number | null;
  /** Seconds until the session is over. */
  left: number;
}

export type Database = pg.PoolClient;

// The development server loads this file again after every change. One pool is kept across that.
const store = globalThis as { fspPool?: pg.Pool };

function pool() {
  if (!store.fspPool) {
    store.fspPool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 10 });
    // When the database restarts, connections that wait in the pool are cut. The pool opens new ones by
    // itself. Without this line each cut one would be reported as an unhandled error.
    store.fspPool.on("error", (error) => console.error("A database connection was lost:", error.message));
  }
  return store.fspPool;
}

let reached = false;

/**
 * A new copy of the website may have visitors once the database has answered it. After that the answer stays
 * yes. When the database is gone it is gone for every copy, and taking all of them away would only replace the
 * website's own message with an empty page.
 */
export async function hasReachedDatabase() {
  reached ||= await pool().query("select 1").then(
    () => true,
    (error: Error) => {
      console.error("Not ready, the database does not answer:", error.message);
      return false;
    },
  );
  return reached;
}

/** For what happens without anyone signed in: signing in, and messages from the card company. It cannot read any table. */
export const withoutPerson = <T extends pg.QueryResultRow>(sql: string, values: unknown[]) => pool().query<T>(sql, values);

/**
 * Runs one transaction as the person this session belongs to. The database works out who that is and
 * applies their row rules. Gives null if the session is unknown or over.
 */
export async function work<T>(sessionKey: string, run: (db: Database, me: Me) => Promise<T>): Promise<T | null> {
  const db = await pool().connect();
  let broken: Error | undefined;
  // If the connection is cut in the middle of the work, the query that waits gets the error. The same news
  // also comes as an event, which would stop the whole server if nobody listened.
  const cut = (error: Error) => (broken = error);
  db.on("error", cut);
  try {
    await db.query("begin");
    const { rows } = await db.query<Me>(
      `select user_id as id, role, name, branch_id as "branchId", customer_id as "customerId", app.session_left() as left from app.begin_work($1)`,
      [sessionKey],
    );
    const me = rows[0];
    const result = me ? await run(db, me) : null;
    await db.query("commit");
    return result;
  } catch (error) {
    // A connection that cannot even roll back must not go back into the pool.
    await db.query("rollback").catch((reason) => (broken = reason));
    throw error;
  } finally {
    db.off("error", cut);
    db.release(broken);
  }
}
