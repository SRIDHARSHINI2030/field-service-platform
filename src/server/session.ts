import "server-only";
import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { cache } from "react";
import { withoutPerson, work, type Me } from "./database";

const COOKIE = "fsp_session";
const HOURS = 12;

const hash = (token: string) => createHash("sha256").update(token).digest("hex");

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

// Format: scrypt$N$r$p$salt$hash. data/generate.py writes the same.
function checkPassword(password: string, stored: string) {
  const [, n, r, p, salt, expected] = stored.split("$") as [string, string, string, string, string, string];
  const wanted = Buffer.from(expected, "base64");
  return new Promise<boolean>((resolve, reject) => {
    const cost = { N: Number(n), r: Number(r), p: Number(p), maxmem: 256 * 1024 * 1024 };
    scrypt(password, Buffer.from(salt, "base64"), wanted.length, cost, (error, key) =>
      error ? reject(error) : resolve(timingSafeEqual(key, wanted)));
  });
}

// Checked when the email is unknown, so that the answer takes equally long and does not give away
// which addresses have an account.
const NOBODY = `scrypt$131072$8$1$${randomBytes(16).toString("base64")}$${randomBytes(32).toString("base64")}`;

export async function signIn(email: string, password: string) {
  const { rows } = await withoutPerson<{ user_id: number; password_hash: string }>("select * from app.find_login($1)", [email]);
  const user = rows[0];
  const correct = await checkPassword(password, user?.password_hash ?? NOBODY);
  if (!user || !correct) return false;

  const token = randomBytes(32).toString("base64url");
  await withoutPerson("select app.open_session($1, $2, $3)", [user.user_id, hash(token), HOURS]);
  (await cookies()).set(COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.SECURE_COOKIE === "yes",
    path: "/",
    maxAge: HOURS * 3600,
  });
  return true;
}

export async function signOut() {
  const key = await sessionKey();
  if (key) await withoutPerson("select app.close_session($1)", [key]);
  (await cookies()).delete(COOKIE);
}
