import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { cache } from "react";
import { Refused } from "./action";
import { withoutPerson, work, type Me } from "./database";
import { checkPassword } from "./passwords";

// With this prefix a browser takes the cookie only over https and only for this exact website. "No" is for
// work on one's own computer.
const SAFE = process.env.SECURE_COOKIE !== "no";
const COOKIE = SAFE ? "__Host-fsp_session" : "fsp_session";
const HOURS = 12;

export const hash = (token: string) => createHash("sha256").update(token).digest("hex");

/** The database keeps only this hash, so a stolen copy of it cannot be used to sign in. */
export async function sessionKey() {
  const token = (await cookies()).get(COOKIE)?.value;
  return token ? hash(token) : null;
}

/** The person signed in, looked up once per request. */
export const whoIsSignedIn = cache(async (): Promise<Me | null> => {
  const key = await sessionKey();
  return key ? work(key, async (_, me) => me) : null;
});

export async function openSession(user: number) {
  const token = randomBytes(32).toString("base64url");
  await withoutPerson("select app.open_session($1, $2, $3, $4)", [user, hash(token), HOURS, await sessionKey()]);
  (await cookies()).set(COOKIE, token, { httpOnly: true, sameSite: "lax", secure: SAFE, path: "/", maxAge: HOURS * 3600 });
}

/** Looks at a password, but not more often than the database allows for this account and address. */
export async function tryPassword(email: string, address: string, password: string, stored: () => Promise<string | null | undefined>) {
  const wait = (await withoutPerson<{ minutes: number }>("select app.may_try($1, $2) as minutes", [email, address])).rows[0]!.minutes;
  if (wait) throw new Refused(429, `Too many wrong passwords. Please wait ${wait} ${wait === 1 ? "minute" : "minutes"}, or ask for a new sign-in link.`);
  const right = await checkPassword(password, await stored());
  if (right) await withoutPerson("select app.try_was_right($1, $2)", [email, address]);
  return right;
}

export async function signIn(email: string, address: string, password: string) {
  const { rows } = await withoutPerson<{ user_id: number; password_hash: string | null }>("select * from app.find_login($1)", [email]);
  const right = await tryPassword(email, address, password, async () => rows[0]?.password_hash);
  if (right) await openSession(rows[0]!.user_id);
  return right;
}

export async function signOut() {
  const key = await sessionKey();
  if (key) await withoutPerson("select app.close_session($1)", [key]);
  (await cookies()).delete({ name: COOKIE, secure: SAFE, path: "/" });
}
