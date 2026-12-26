// Makes the first account of an empty system, or a new sign-in link for an owner who forgot the password.
//   npm run owner -- "Judith Tamber" judith@example.com https://the-address-of-the-website

import { createHash, randomBytes } from "node:crypto";
import { pathToFileURL } from "node:url";
import pg from "pg";

export async function ownerLink(adminUrl: string, name: string, email: string, website: string) {
  const db = new pg.Client({ connectionString: adminUrl });
  await db.connect();
  try {
    const known = await db.query<{ id: string; role: string }>("select id, role from app_user where email = lower($1) and active", [email]);
    if (known.rows[0] && known.rows[0].role !== "owner") throw new Error(`${email} belongs to somebody who is not an owner.`);
    const id = known.rows[0]?.id ?? (await db.query<{ id: string }>("insert into app_user (role, name, email) values ('owner', $1, lower($2)) returning id", [name, email])).rows[0]!.id;
    const code = randomBytes(32).toString("base64url");
    await db.query(
      `insert into sign_in_link (user_id, code_hash) values ($1, $2)
       on conflict (user_id) do update set code_hash = excluded.code_hash, expires_at = excluded.expires_at`,
      [id, createHash("sha256").update(code).digest()],
    );
    return `${website.replace(/\/$/, "")}/start#${code}`;
  } finally {
    await db.end();
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const [name, email, website = "http://localhost:3000"] = process.argv.slice(2);
  if (!name || !email?.includes("@") || !process.env.DATABASE_ADMIN_URL) {
    console.error('Use it like this: npm run owner -- "Judith Tamber" judith@example.com https://the-address-of-the-website');
    process.exit(1);
  }
  try {
    console.log(`Open this link within seven days and choose a password:\n${await ownerLink(process.env.DATABASE_ADMIN_URL, name, email, website)}`);
  } catch (error) {
    console.error((error as Error).message);
    process.exit(1);
  }
}
