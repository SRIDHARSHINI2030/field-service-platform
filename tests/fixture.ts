import { createHash } from "node:crypto";
import pg from "pg";
import { migrate } from "../scripts/migrate.ts";

export type Role = "owner" | "dispatcher" | "technician" | "customer";
export interface Person {
  email: string;
  role: Role;
  branch: number | null;
  /** What the web server hands to the database for this person's session. */
  key: string;
}

pg.types.setTypeParser(20, Number);

export const BRANCHES = [1, 2, 3, 4, 5];
export const keyOf = (email: string) => createHash("sha256").update(`session of ${email}`).digest("hex");

/**
 * Five branches with the same small set of people, and in every branch jobs in every state, so that
 * each table holds rows that the other branches must not see.
 */
export async function fillDatabase(admin: pg.Client, passwordHash = "none"): Promise<Person[]> {
  const people: Person[] = [];
  const addPerson = async (role: Role, branch: number | null, name: string) => {
    const email = `${name.toLowerCase().replace(" ", ".")}@example.com`;
    const { rows } = await admin.query(
      "insert into app_user (branch_id, role, name, email, password_hash) values ($1, $2, $3, $4, $5) returning id",
      [branch, role, name, email, passwordHash],
    );
    const key = keyOf(email);
    await admin.query("insert into session values (decode($1, 'hex'), $2, now() + interval '1 day')", [key, rows[0].id]);
    people.push({ email, role, branch, key });
    return rows[0].id as number;
  };

  await addPerson("owner", null, "Olive Owner");
  for (const branch of BRANCHES) {
    for (const letter of ["A", "B"]) await addPerson("dispatcher", branch, `Dispatcher ${letter}${branch}`);
    const technicians: number[] = [];
    for (const letter of ["A", "B", "C"]) {
      const user = await addPerson("technician", branch, `Technician ${letter}${branch}`);
      const { rows } = await admin.query(
        "insert into technician (branch_id, user_id, name) values ($1, $2, $3) returning id",
        [branch, user, `Technician ${letter}${branch}`],
      );
      technicians.push(rows[0].id);
    }
    for (const [i, letter] of ["A", "B"].entries()) {
      const user = await addPerson("customer", branch, `Customer ${letter}${branch}`);
      const { rows } = await admin.query(
        `insert into customer (branch_id, user_id, name, phone, street, city)
         values ($1, $2, $3, '502 555 0100', $4, 'Testville') returning id`,
        [branch, user, `Customer ${letter}${branch}`, `${branch}${i} Main Street`],
      );
      // One job waits, one is booked, one is finished with a part and so has an invoice.
      for (let n = 0; n < 3; n++) {
        const job = await admin.query("insert into job (branch_id, customer_id, kind_id, details) values ($1, $2, 1, 'Cold') returning id", [branch, rows[0].id]);
        if (n === 0) continue;
        const jobId = job.rows[0].id;
        await admin.query(
          `insert into booking (branch_id, job_id, technician_id, starts_at, ends_at)
           values ($1, $2, $3, date_trunc('day', now()) + $4::integer * interval '1 day', date_trunc('day', now()) + $4::integer * interval '1 day' + interval '2 hours')`,
          [branch, jobId, technicians[i], n - 2],
        );
        if (n === 1) continue;
        await admin.query("update job set status = 'started', started_at = now() where id = $1", [jobId]);
        await admin.query("insert into job_part (branch_id, job_id, part_id, quantity) values ($1, $2, 1, 1)", [branch, jobId]);
        await admin.query("update job set status = 'finished', finished_at = now(), worked_minutes = 95, work_notes = 'Cleaned' where id = $1", [jobId]);
      }
    }
  }
  return people;
}

/** An empty database of its own for one test file, migrated and filled. */
export async function newDatabase(adminUrl: string, webUrl: string, name: string) {
  const start = new pg.Client({ connectionString: adminUrl });
  await start.connect();
  await start.query(`create database ${name}`);
  await start.end();

  const [adminHere, webHere] = [adminUrl, webUrl].map((url) => url.replace(/\/start$/, `/${name}`)) as [string, string];
  const log = console.log;
  console.log = () => {};
  await migrate(adminHere, webHere);
  console.log = log;

  const admin = new pg.Client({ connectionString: adminHere });
  await admin.connect();
  const people = await fillDatabase(admin);
  const web = new pg.Pool({ connectionString: webHere, max: 60 });
  return {
    admin,
    web,
    people,
    person: (role: Role, branch: number | null) => people.find((p) => p.role === role && p.branch === branch)!,
    async close() {
      await web.end();
      await admin.end();
    },
  };
}

/** Runs one transaction the way the web server does. */
export async function as<T>(web: pg.Pool, key: string, run: (db: pg.PoolClient) => Promise<T>): Promise<T> {
  const db = await web.connect();
  try {
    await db.query("begin");
    await db.query("select * from app.begin_work($1)", [key]);
    const result = await run(db);
    await db.query("commit");
    return result;
  } catch (error) {
    await db.query("rollback");
    throw error;
  } finally {
    db.release();
  }
}
