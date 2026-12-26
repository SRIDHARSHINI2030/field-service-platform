import "server-only";
import { randomBytes } from "node:crypto";
import pg from "pg";
import * as z from "zod";
import { Refused } from "./action";
import type { Database } from "./database";
import { hash } from "./session";

export const personName = z.string().trim().min(1, "Enter the name.").max(100, "Please keep it under 100 characters.");
export const emailAddress = z.email("Enter an email address.").max(200, "Please keep it under 200 characters.");

/** Turns what the database says about an email address or a technician into words. */
export async function peopleStep<T>(run: Promise<T>): Promise<T> {
  return run.catch((error: unknown) => {
    if (error instanceof pg.DatabaseError && error.constraint === "one_account_for_an_email") {
      throw new Refused(409, "Please check the marked fields.", { fields: { email: ["This address already has an account."] } });
    }
    if (error instanceof pg.DatabaseError && error.code === "FS006") {
      const jobs = Number(error.detail);
      throw new Refused(409, `This technician still has ${jobs} ${jobs === 1 ? "job" : "jobs"} booked or started. Give ${jobs === 1 ? "it" : "them"} to somebody else first.`);
    }
    throw error;
  });
}

/**
 * A link with which the person chooses a password. The code stands after a #, a part of the address that a
 * browser never sends, so it does not end up in any log. The database keeps only a hash of it.
 */
export async function makeLink(db: Database, user: number, origin: string) {
  const code = randomBytes(32).toString("base64url");
  const { rows } = await db.query<{ made: boolean }>("select app.make_link($1, $2) as made", [user, hash(code)]);
  if (!rows[0]!.made) throw new Refused(404, "This account was not found, or it is turned off.");
  return { link: `${origin}/start#${code}` };
}
