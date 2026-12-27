import "server-only";
import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as z from "zod";

// The small free server of the demo has neither the memory nor the time for the full cost, and its passwords are public.
const COST = { N: process.env.DEMO === "yes" ? 16_384 : 131_072, r: 8, p: 1 };
const LIMIT = 256 * 1024 * 1024;

const derive = (password: string, salt: Buffer, length: number, cost: typeof COST) =>
  new Promise<Buffer>((resolve, reject) => scrypt(password, salt, length, { ...cost, maxmem: LIMIT }, (error, key) => (error ? reject(error) : resolve(key))));

// Format: scrypt$N$r$p$salt$hash. data/generate.py writes the same.
export async function hashPassword(password: string) {
  const salt = randomBytes(16);
  const key = await derive(password, salt, 32, COST);
  return ["scrypt", COST.N, COST.r, COST.p, salt.toString("base64"), key.toString("base64")].join("$");
}

// Checked when there is no such account or it has no password yet. The answer then takes equally long and
// does not give away which addresses have an account.
const NOBODY = ["scrypt", COST.N, COST.r, COST.p, randomBytes(16).toString("base64"), randomBytes(32).toString("base64")].join("$");

export async function checkPassword(password: string, stored: string | null | undefined) {
  const [, n, r, p, salt, expected] = (stored ?? NOBODY).split("$") as [string, string, string, string, string, string];
  const wanted = Buffer.from(expected, "base64");
  const key = await derive(password, Buffer.from(salt, "base64"), wanted.length, { N: Number(n), r: Number(r), p: Number(p) });
  return timingSafeEqual(key, wanted) && Boolean(stored);
}

// The first half of a hash of each password, because many of them are not fit to be read. Built from two
// public lists of leaked passwords, the 5,000 most used of each with 12 characters or more.
let common: Set<string> | undefined;
function isCommon(password: string) {
  common ??= new Set(readFileSync(join(process.cwd(), "assets", "common-passwords.txt"), "utf8").trim().split("\n"));
  return common.has(createHash("sha256").update(password.toLowerCase()).digest("hex").slice(0, 12));
}

/** Long is what counts. There is no rule about capitals, digits or signs. */
export const newPassword = z
  .string()
  .min(12, "Please use at least 12 characters. Three or four words are easy to remember.")
  .max(200, "Please keep it under 200 characters.")
  .refine((password) => !isCommon(password), "Many people use this password, so it is one of the first that are tried. Please choose another.");
