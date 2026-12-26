import "server-only";
import { notFound, redirect } from "next/navigation";
import { work, type Database, type Me } from "./database";
import { mayUse, type Page } from "./permissions";
import { sessionKey } from "./session";

/**
 * Loads what a page shows, for the person signed in. Visitors go to the sign-in page. Everyone else
 * who may not open the page gets "not found", the same as for a job that is not theirs.
 */
export async function forPage<T>(page: Page, load: (db: Database, me: Me) => Promise<T | null>): Promise<{ me: Me; data: T }> {
  const key = await sessionKey();
  const result = key && (await work(key, async (db, me) => ({ me, data: mayUse(me.role, page) ? await load(db, me) : null })));
  if (!result) redirect("/sign-in");
  if (result.data === null) notFound();
  return { me: result.me, data: result.data };
}

/** The number in an address such as /jobs/123, or null if it is something else. */
export const toId = (text: string) => (/^[1-9]\d{0,14}$/.test(text) ? Number(text) : null);
