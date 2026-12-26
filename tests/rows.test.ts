// Hard part 1: no branch can read, add, change or delete a row of another branch.
//
// The tests speak to the database directly, with the account the website uses. The list of tables comes
// from the database, so a table that is added later without a rule makes them fail.

import type pg from "pg";
import { afterAll, beforeAll, describe, expect, inject, test } from "vitest";
import { as, BRANCHES, newDatabase, type Person } from "./fixture.ts";
import { report } from "./report.ts";

type Database = Awaited<ReturnType<typeof newDatabase>>;
interface Table {
  name: string;
  hasBranch: boolean;
  columns: string[];
}

// Loans belong to two branches. What each of them sees is tested in lending.test.ts.
// Links, tries and office events are tested in accounts.test.ts.
const WITHOUT_BRANCH = ["branch", "job_kind", "loan", "office_event", "part", "session", "sign_in_link", "sign_in_try"];
// Since technicians can be lent, a trigger checks the branch here. Also tested in lending.test.ts.
const CHECKED_BY_TRIGGER = ["booking_technician_id_fkey"];
const NOT_ALLOWED = "42501";
// A trigger that looks after sent quotes and invoices can say no before the row rule does.
const REFUSED = [NOT_ALLOWED, "FS004", "FS005"];

let shipped: Database;
let open: Database;
let tables: Table[];
let branchTables: Table[];

beforeAll(async () => {
  shipped = await newDatabase(inject("adminUrl"), inject("webUrl"), "rows_shipped");
  // A copy in which every role has every right on every table. Only the row rules are left.
  open = await newDatabase(inject("adminUrl"), inject("webUrl"), "rows_open");
  await open.admin.query("grant all on all tables in schema public to fsp_owner, fsp_dispatcher, fsp_technician, fsp_customer");

  const { rows } = await shipped.admin.query<Table>(`
    select c.relname as name,
           bool_or(a.attname = 'branch_id') as "hasBranch",
           array_agg(a.attname::text order by a.attnum) filter (where a.attgenerated = '' and a.attidentity = '') as columns
    from pg_class c
    join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
    where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')
    group by c.relname order by c.relname`);
  tables = rows;
  branchTables = rows.filter((table) => table.hasBranch);
});

afterAll(async () => {
  await shipped?.close();
  await open?.close();
});

/** Runs one statement on its own and gives back its rows, or none if the database refuses it. */
async function attempt(db: Database, person: Person, sql: string, values: unknown[] = []) {
  try {
    const result = await as(db.web, person.key, (client) => client.query(sql, values));
    return { refused: false, rows: result.rows, count: result.rowCount ?? 0 };
  } catch (error) {
    const { code } = error as pg.DatabaseError;
    if (!REFUSED.includes(code ?? "")) throw error;
    return { refused: true, rows: [], count: 0 };
  }
}

const fingerprint = async (db: Database) => {
  const sums: Record<string, string> = {};
  for (const { name } of tables) {
    const { rows } = await db.admin.query(`select count(*) || ' ' || coalesce(md5(string_agg(t::text, '|' order by t::text)), '') as sum from ${name} t`);
    sums[name] = rows[0].sum;
  }
  return sums;
};

async function readsOfOthers(db: Database, person: Person, table: Table) {
  const { rows } = await attempt(db, person, `select branch_id from ${table.name}`);
  return { own: rows.filter((row) => row.branch_id === person.branch).length, others: rows.filter((row) => row.branch_id !== person.branch).length };
}

describe("the way the database is set up", () => {
  test("the website's account owns nothing and cannot step around the rules", async () => {
    const { rows } = await shipped.admin.query(`
      select rolsuper, rolbypassrls, rolcreaterole,
             (select count(*) from pg_class where relowner = r.oid) as owns
      from pg_roles r where rolname ~ '^fsp_(web|owner|dispatcher|technician|customer)$'`);
    expect(rows).toHaveLength(5);
    for (const row of rows) expect(row).toEqual({ rolsuper: false, rolbypassrls: false, rolcreaterole: false, owns: 0 });
  });

  test("every table has row rules switched on, and is either in a branch or on the short list of shared ones", async () => {
    const { rows } = await shipped.admin.query("select relname from pg_class where relnamespace = 'public'::regnamespace and relkind in ('r', 'p') and not relrowsecurity");
    expect(rows).toEqual([]);
    expect(tables.filter((table) => !table.hasBranch).map((table) => table.name)).toEqual(WITHOUT_BRANCH);
  });

  test("every link between two tables with a branch carries the branch", async () => {
    const { rows } = await shipped.admin.query(`
      select conname from pg_constraint k
      where contype = 'f'
        and exists (select from pg_attribute where attrelid = k.confrelid and attname = 'branch_id')
        and exists (select from pg_attribute where attrelid = k.conrelid and attname = 'branch_id')
        and not exists (select from pg_attribute where attrelid = k.conrelid and attname = 'branch_id' and attnum = any (k.conkey))`);
    expect(rows.map((row) => row.conname)).toEqual(CHECKED_BY_TRIGGER);
  });
});

describe("nobody signed in", () => {
  test.each(["", "00".repeat(32)])("a missing or unknown session shows nothing (%#)", async (key) => {
    for (const db of [shipped, open]) {
      for (const { name } of tables) {
        await expect(as(db.web, key, (client) => client.query(`select * from ${name}`))).rejects.toMatchObject({ code: NOT_ALLOWED });
      }
    }
  });

  test("an expired session and a person who was switched off show nothing", async () => {
    const person = shipped.person("dispatcher", 5);
    const seen = async () => (await attempt(shipped, person, "select * from job")).count;
    expect(await seen()).toBeGreaterThan(0);
    await shipped.admin.query("update session set expires_at = now() - interval '1 second' where token_hash = decode($1, 'hex')", [person.key]);
    expect(await seen()).toBe(0);
    await shipped.admin.query("update session set expires_at = now() + interval '1 day' where token_hash = decode($1, 'hex')", [person.key]);
    await shipped.admin.query("update app_user set active = false where email = $1", [person.email]);
    expect(await seen()).toBe(0);
    await shipped.admin.query("update app_user set active = true where email = $1", [person.email]);
  });
});

describe("between branches", () => {
  test("the owner reads all five branches", async () => {
    const { rows } = await attempt(shipped, shipped.person("owner", null), "select distinct branch_id from job order by 1");
    expect(rows.map((row) => row.branch_id)).toEqual(BRANCHES);
  });

  test.each([["rights as delivered", () => shipped], ["every right given to every role", () => open]] as const)("%s: every table, every branch, every role", async (label, pick) => {
    const db = pick();
    const before = await fingerprint(db);
    const total = { attempts: 0, read: 0, changed: 0, own: 0 };

    for (const branch of BRANCHES) {
      for (const role of ["dispatcher", "technician", "customer"] as const) {
        const person = db.person(role, branch);
        for (const table of branchTables) {
          const hidden = await db.admin.query(`select count(*) as n from ${table.name} where branch_id <> $1`, [branch]);
          expect(hidden.rows[0].n, `${table.name} must hold rows of other branches`).toBeGreaterThan(0);

          const read = await readsOfOthers(db, person, table);
          total.own += read.own;
          total.read += read.others;
          if (role === "dispatcher" && !["app_user", "branch_counter"].includes(table.name)) {
            expect(read.own, `${role} reads own rows of ${table.name}`).toBeGreaterThan(0);
          }

          const columns = table.columns.join(", ");
          const source = await db.admin.query(`select ${columns} from ${table.name} where branch_id <> $1 limit 1`, [branch]);
          const row = source.rows[0] as Record<string, unknown>;
          const places = table.columns.map((_, i) => `$${i + 1}`).join(", ");
          for (const [sql, values] of [
            [`update ${table.name} set branch_id = branch_id where branch_id <> $1`, [branch]],
            [`update ${table.name} set branch_id = $1`, [branch]],
            [`update ${table.name} set branch_id = $1`, [(branch % 5) + 1]],
            [`delete from ${table.name} where branch_id <> $1`, [branch]],
            [`insert into ${table.name} (${columns}) values (${places})`, Object.values(row)],
          ] as [string, unknown[]][]) {
            // Setting the own branch on every row must reach the own rows only, so it changes nothing.
            const ownOnly = sql.endsWith("= $1") && !sql.includes("where") && values[0] === branch;
            const result = await attempt(db, person, sql, values);
            total.attempts += 1;
            if (!ownOnly) total.changed += result.count;
          }
          total.attempts += 1;
        }
      }
    }

    expect(await fingerprint(db)).toEqual(before);
    expect(total.read).toBe(0);
    expect(total.changed).toBe(0);
    expect(total.own).toBeGreaterThan(0);
    report("rows", `${label}: ${branchTables.length} tables x 5 branches x 3 roles, ${total.attempts} attempts, rows of other branches read ${total.read}, changed ${total.changed}, own rows read ${total.own}`);
  });

  test("the test notices when a rule is missing", async () => {
    let noticed = 0;
    for (const table of branchTables) {
      await open.admin.query(`alter table ${table.name} disable row level security`);
      const { others } = await readsOfOthers(open, open.person("dispatcher", 1), table);
      await open.admin.query(`alter table ${table.name} enable row level security`);
      if (others > 0) noticed += 1;
    }
    expect(noticed).toBe(branchTables.length);
    report("rows", `Rule switched off on one table at a time: noticed ${noticed} of ${branchTables.length}`);
  });

  test("a job cannot point to a customer of another branch", async () => {
    const { rows } = await open.admin.query("select id from customer where branch_id = 2 limit 1");
    const wrong = as(open.web, open.person("dispatcher", 1).key, (client) =>
      client.query("insert into job (branch_id, customer_id, kind_id) values (1, $1, 1)", [rows[0].id]));
    await expect(wrong).rejects.toMatchObject({ code: "23503" });
  });
});

describe("inside a branch", () => {
  test("taking a role that is not yours shows nothing", async () => {
    let tried = 0;
    for (const person of open.people.filter((p) => p.branch === 1 || p.role === "owner")) {
      for (const other of ["owner", "dispatcher", "technician", "customer"].filter((role) => role !== person.role)) {
        for (const { name } of branchTables) {
          const { rowCount } = await as(open.web, person.key, async (client) => {
            await client.query(`set local role fsp_${other}`);
            return client.query(`select * from ${name}`);
          });
          expect(rowCount, `${person.email} as ${other} in ${name}`).toBe(0);
          tried += 1;
        }
      }
    }
    report("rows", `Switching to a role that is not one's own: ${tried} attempts, rows read 0`);
  });

  test("a technician sees the jobs booked for them, and a customer sees their own", async () => {
    for (const person of shipped.people.filter((p) => p.role === "technician" || p.role === "customer")) {
      const truth = await shipped.admin.query(
        person.role === "technician"
          ? "select b.job_id as id from booking b join technician t on t.id = b.technician_id join app_user u on u.id = t.user_id where u.email = $1 order by 1"
          : "select j.id from job j join customer c on c.id = j.customer_id join app_user u on u.id = c.user_id where u.email = $1 order by 1",
        [person.email],
      );
      const seen = await attempt(shipped, person, "select id from job order by 1");
      expect(seen.rows).toEqual(truth.rows);
    }
  });

  test("a customer cannot ask for a visit in someone else's name", async () => {
    const { rows } = await shipped.admin.query("select c.id from customer c join app_user u on u.id = c.user_id where u.email = 'customer.b1@example.com'");
    const result = await attempt(shipped, shipped.person("customer", 1), "insert into job (branch_id, customer_id, kind_id) values (1, $1, 1)", [rows[0].id]);
    expect(result.refused).toBe(true);
  });

  test("a technician cannot cancel a job, only start and finish it", async () => {
    const person = shipped.person("technician", 1);
    const { rows } = await attempt(shipped, person, "select id from job where status = 'booked'");
    expect(rows).toHaveLength(1);
    expect((await attempt(shipped, person, "update job set status = 'canceled' where id = $1", [rows[0].id])).refused).toBe(true);
  });
});
