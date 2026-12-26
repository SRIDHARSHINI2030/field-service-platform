// Accounts, sign-in links, the limit on wrong passwords, and what the owner can set.

import { createHash } from "node:crypto";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, inject, test } from "vitest";
import { hashPassword, checkPassword, newPassword } from "../src/server/passwords.ts";
import { ownerLink } from "../scripts/owner.ts";
import { as, newDatabase, type Person, type Role } from "./fixture.ts";
import { jobs } from "./jobs.ts";
import { together } from "./race.ts";
import { report } from "./report.ts";

const ROUNDS = 200;
const HOME = "198.51.100.7";
const hash = (code: string) => createHash("sha256").update(code).digest("hex");

let db: Awaited<ReturnType<typeof newDatabase>>;
let life: ReturnType<typeof jobs>;

beforeAll(async () => {
  db = await newDatabase(inject("adminUrl"), inject("webUrl"), "accounts");
  life = jobs(db);
});
afterAll(() => db?.close());

const by = <T extends pg.QueryResultRow = pg.QueryResultRow>(person: Person, sql: string, values: unknown[] = []) =>
  as(db.web, person.key, async (client) => (await client.query<T>(sql, values)).rows);
const website = async (sql: string, values: unknown[]) => Object.values((await db.web.query(sql, values)).rows[0] ?? {})[0] as unknown;
const owner = () => db.person("owner", null);
const idOf = async (email: string) => (await db.admin.query("select id from app_user where email = $1 and active", [`${email}@example.com`])).rows[0].id as number;
const tryOnce = (email: string, address = HOME) => website("select app.may_try($1, $2)", [email, address]) as Promise<number>;
const letFifteenMinutesPass = () => db.admin.query("update sign_in_try set at = at - interval '15 minutes'");

describe("wrong passwords", () => {
  test("100 tries for one account in the same moment: 5 are looked at", async () => {
    const waits = await Promise.all(Array.from({ length: 100 }, () => tryOnce("dale@example.com")));
    const looked = waits.filter((minutes) => minutes === 0).length;
    expect(looked).toBe(5);
    expect(waits.filter((minutes) => minutes !== 0 && minutes !== 15)).toEqual([]);
    report("accounts", `100 tries for one account from one address in the same moment: ${looked} looked at, ${100 - looked} told to wait 15 minutes`);
  });

  test("only that address is stopped, so nobody can lock out somebody else from far away", async () => {
    expect(await tryOnce("DALE@example.com")).toBe(15);
    expect(await tryOnce("dale@example.com", "198.51.100.8")).toBe(0);
    expect(await tryOnce("vera@example.com")).toBe(0);
  });

  test("a try that was turned down does not make the wait longer, and after 15 minutes it goes on", async () => {
    await db.admin.query("update sign_in_try set at = at - interval '10 minutes'");
    expect(await tryOnce("dale@example.com")).toBe(5);
    await letFifteenMinutesPass();
    expect(await tryOnce("dale@example.com")).toBe(0);
  });

  test("the right password clears the count", async () => {
    await letFifteenMinutesPass();
    for (let n = 0; n < 4; n++) expect(await tryOnce("nina@example.com")).toBe(0);
    await website("select app.try_was_right($1, $2)", ["Nina@example.com", HOME]);
    for (let n = 0; n < 5; n++) expect(await tryOnce("nina@example.com")).toBe(0);
    expect(await tryOnce("nina@example.com")).toBeGreaterThan(0);
  });

  test("one password tried on many accounts: 50 from one address, also when it changes inside a version 6 network", async () => {
    const names = Array.from({ length: 80 }, (_, n) => tryOnce(`person${n}@example.com`, `2001:db8:5:6::${(n + 1).toString(16)}`));
    const looked = (await Promise.all(names)).filter((minutes) => minutes === 0).length;
    expect(looked).toBe(50);
    expect(await tryOnce("person0@example.com", "2001:db8:5:7::1")).toBe(0);
    report("accounts", `One password tried on 80 accounts from one network: ${looked} looked at`);
  });

  test("the email is not kept, only a hash of it", async () => {
    const { rows } = await db.admin.query("select string_agg(t::text, ' ') as all from sign_in_try t");
    expect(rows[0].all).not.toContain("example.com");
  });
});

describe("passwords", () => {
  test("a password fits only itself, to the letter, and an account without one opens to nothing", async () => {
    const stored = await hashPassword(" Blue kettle, 4 cups ");
    expect(await checkPassword(" Blue kettle, 4 cups ", stored)).toBe(true);
    for (const other of ["Blue kettle, 4 cups", " blue kettle, 4 cups ", " Blue kettle, 4 cups", ""]) expect(await checkPassword(other, stored)).toBe(false);
    expect(await checkPassword("anything at all", null)).toBe(false);
    expect(await hashPassword("the same twice!")).not.toBe(await hashPassword("the same twice!"));
  });

  test("length and the list of common ones count, and nothing else", () => {
    const says = (password: string) => newPassword.safeParse(password).error?.issues[0]?.message;
    expect(says("elevenchars")).toMatch(/at least 12/);
    for (const common of ["q1w2e3r4t5y6", "Q1W2E3R4T5Y6", "sonyericsson", "123456789012"]) expect(says(common), common).toMatch(/Many people/);
    for (const fine of ["copper owl reads maps", "            4", "äöü ñandú 東京 ok", "'; drop table--"]) expect(says(fine), fine).toBeUndefined();
  });
});

describe("sign-in links", () => {
  test("who can make one for whom", async () => {
    const people: [string, Person][] = [["the owner", owner()], ["dispatcher of branch 1", db.person("dispatcher", 1)], ["technician", db.person("technician", 1)], ["customer", db.person("customer", 1)]];
    const targets = ["olive.owner", "dispatcher.b1", "technician.b1", "customer.b1", "customer.b2"];
    const may: Record<string, string[]> = {};
    for (const [name, person] of people) {
      may[name] = [];
      for (const target of targets) {
        const made = await by<{ made: boolean }>(person, "select app.make_link($1, $2) as made", [await idOf(target), hash(`${name}${target}`)]).catch((error: pg.DatabaseError) => {
          expect(error.code).toBe("42501");
          return [];
        });
        if (made[0]?.made) may[name]!.push(target);
      }
    }
    expect(may).toEqual({ "the owner": ["dispatcher.b1", "technician.b1"], "dispatcher of branch 1": ["customer.b1"], technician: [], customer: [] });
    report("accounts", `Sign-in links, 4 kinds of user for ${targets.length} accounts: only the owner for staff and a dispatcher for customers of the own branch`);
  });

  test("50 people use the same link in the same moment: it works once, and ends the old sessions", async () => {
    const person = db.person("dispatcher", 3);
    const id = await idOf("dispatcher.a3");
    await by(owner(), "select app.make_link($1, $2)", [id, hash("once")]);
    expect(await website("select email from app.look_at_link($1)", [hash("once")])).toBe("dispatcher.a3@example.com");
    const used = await Promise.all(Array.from({ length: 50 }, (_, n) => website("select app.use_link($1, $2)", [hash("once"), `password of ${n}`])));
    expect(used.filter(Boolean)).toEqual([id]);
    expect(await website("select count(*)::integer from app.look_at_link($1)", [hash("once")])).toBe(0);
    expect(await by(person, "select * from app.me()")).toEqual([]);
    const { rows } = await db.admin.query("select count(*) as n from session where user_id = $1", [id]);
    expect(rows[0].n).toBe(0);
    report("accounts", `One link used 50 times in the same moment: worked ${used.filter(Boolean).length} time`);
  });

  test("a link ends after seven days, when a new one is made, when the email changes, and when the account is turned off", async () => {
    const id = await idOf("dispatcher.b3");
    const make = (code: string) => by(owner(), "select app.make_link($1, $2)", [id, hash(code)]);
    const works = async (code: string) => (await website("select app.use_link($1, 'x')", [hash(code)])) !== null;
    await make("old");
    await make("new");
    expect(await works("old")).toBe(false);
    await db.admin.query("update sign_in_link set expires_at = expires_at - interval '7 days' where user_id = $1", [id]);
    expect(await works("new")).toBe(false);
    await make("sent to the wrong address");
    await by(owner(), "select app.change_person($1, 'Dispatcher B3', 'right.address@example.com')", [id]);
    expect(await works("sent to the wrong address")).toBe(false);
    await make("last");
    await by(owner(), "select app.turn_account($1, false)", [id]);
    expect(await works("last")).toBe(false);
    expect((await by<{ made: boolean }>(owner(), "select app.make_link($1, $2) as made", [id, hash("again")]))[0]!.made).toBe(false);
  });

  test("a new password ends every other session of this person", async () => {
    const person = db.person("customer", 4);
    const id = await idOf("customer.a4");
    await db.admin.query("insert into session values (decode($1, 'hex'), $2, now() + interval '1 day')", [hash("phone"), id]);
    await by(person, "select app.change_password('new')");
    const { rows } = await db.admin.query("select encode(token_hash, 'hex') as key from session where user_id = $1", [id]);
    expect(rows).toEqual([{ key: person.key }]);
    expect((await by<{ password_hash: string }>(person, "select * from app.my_login()"))[0]!.password_hash).toBe("new");
  });

  test("signing in again in the same browser ends the session before", async () => {
    const id = await idOf("customer.b4");
    await db.web.query("select app.open_session($1, $2, 12, null)", [id, hash("first")]);
    await db.web.query("select app.open_session($1, $2, 12, $3)", [id, hash("second"), hash("first")]);
    const alive = async (key: string) => (await as(db.web, hash(key), (client) => client.query("select user_id from app.me()"))).rowCount;
    expect([await alive("first"), await alive("second")]).toEqual([0, 1]);
  });
});

describe("the first owner", () => {
  test("gets an account and a link from the command, and a new link when asked again", async () => {
    const url = (inject("adminUrl")).replace(/\/start$/, "/accounts");
    const code = async (name: string) => (await ownerLink(url, name, "Judith@example.com", "https://example.com/")).split("https://example.com/start#")[1]!;
    const first = await code("Judith Tamber");
    const second = await code("Somebody Else");
    expect(await website("select name from app.look_at_link($1)", [hash(first)])).toBeUndefined();
    expect(await website("select name from app.look_at_link($1)", [hash(second)])).toBe("Judith Tamber");
    await expect(ownerLink(url, "Eve", "dispatcher.a1@example.com", "https://example.com")).rejects.toThrow("not an owner");
  });
});

describe("staff", () => {
  test("only the owner adds staff, changes them and turns accounts off", async () => {
    const target = await idOf("technician.c5");
    for (const [role, branch] of [["dispatcher", 5], ["technician", 5], ["customer", 5]] as [Role, number][]) {
      const person = db.person(role, branch);
      for (const [sql, values] of [
        ["select app.add_staff('Eve', 'eve@example.com', 'dispatcher', 5::smallint)", []],
        ["select app.change_person($1, 'Eve', 'eve@example.com')", [target]],
        ["select app.turn_account($1, false)", [target]],
      ] as [string, unknown[]][]) {
        await expect(by(person, sql, values)).rejects.toMatchObject({ code: "42501" });
      }
    }
    await expect(by(owner(), "select app.add_staff('Eve', 'eve@example.com', 'owner', 5::smallint)")).rejects.toMatchObject({ code: "42501" });
    expect((await by<{ done: boolean }>(owner(), "select app.turn_account($1, false) as done", [await idOf("olive.owner")]))[0]!.done).toBe(false);
  });

  test("a new technician can be booked, and is off the board after leaving", async () => {
    const [added] = await by<{ id: number }>(owner(), "select app.add_staff('Tess Webb', 'Tess.Webb@example.com', 'technician', 5::smallint) as id");
    const technician = (await db.admin.query("select id from technician where user_id = $1", [added!.id])).rows[0].id as number;
    const works = async () => (await db.admin.query("select app.works_here($1, 5::smallint, '2031-01-06') as yes", [technician])).rows[0].yes as boolean;
    expect(await works()).toBe(true);
    await expect(by(owner(), "select app.add_staff('Tess Two', 'tess.webb@example.com', 'dispatcher', 1::smallint)")).rejects.toMatchObject({ constraint: "one_account_for_an_email" });

    const loan = await by<{ id: number }>(owner(), "insert into loan (technician_id, to_branch_id, first_day, last_day) values ($1, 2, '2031-05-05', '2031-05-09') returning id", [technician]);
    await by(owner(), "select app.turn_account($1, false)", [added!.id]);
    expect(await works()).toBe(false);
    expect((await db.admin.query("select canceled from loan where id = $1", [loan[0]!.id])).rows[0].canceled).toBe(true);
    // The address is free again, for example for the same person in another branch.
    await by(owner(), "select app.add_staff('Tess Webb', 'tess.webb@example.com', 'technician', 4::smallint)");
    await expect(by(owner(), "select app.turn_account($1, true)", [added!.id])).rejects.toMatchObject({ constraint: "one_account_for_an_email" });
  });

  test("turning a technician off while somebody books them, 200 rounds: never both", async () => {
    const user = await idOf("technician.c2");
    const technician = (await db.admin.query("select id from technician where user_id = $1", [user])).rows[0].id as number;
    const { rows: made } = await db.admin.query("insert into job (branch_id, customer_id, kind_id) select 2, (select min(id) from customer where branch_id = 2), 4 from generate_series(1, $1) returning id", [ROUNDS]);
    let off = 0;
    let booked = 0;
    for (let round = 0; round < ROUNDS; round++) {
      const start = new Date(Date.UTC(2033, 0, 1, 15) + round * 86_400_000);
      const [turned, booking] = await together(db.web, [
        { key: owner().key, act: async (client) => (await client.query("select app.turn_account($1, false)", [user])).rowCount === 1 },
        {
          key: db.person("dispatcher", 2).key,
          act: async (client) => (await client.query("insert into booking (branch_id, job_id, technician_id, starts_at, ends_at) values (2, $1, $2, $3, $4)", [made[round].id, technician, start, new Date(start.getTime() + 3_600_000)])).rowCount === 1,
        },
      ], round);
      expect([turned!.ok, booking!.ok].filter(Boolean)).toHaveLength(1);
      if (turned!.ok) {
        expect(booking!.code).toBe("FS002");
        await db.admin.query("update app_user set active = true where id = $1", [user]);
        await db.admin.query("update technician set works = true where id = $1", [technician]);
      } else {
        expect(turned!.code).toBe("FS006");
        await db.admin.query("update job set status = 'requested' where id = $1", [made[round].id]);
      }
      off += Number(turned!.ok);
      booked += Number(booking!.ok);
    }
    report("accounts", `A technician's account is turned off while a dispatcher books them, ${ROUNDS} rounds: off ${off}, booked ${booked}, both 0`);
  });
});

describe("customers", () => {
  test("a dispatcher writes down a customer and a job from a phone call, for the own branch only", async () => {
    const dispatcher = db.person("dispatcher", 1);
    const add = (branch: number) => by<{ id: number }>(dispatcher, "insert into customer (branch_id, name, phone, street, city) values ($1, 'Ida Reed', '502 555 0177', '5 Mill Road', 'Testville') returning id", [branch]);
    const [customer] = await add(1);
    await expect(add(2)).rejects.toMatchObject({ code: "42501" });
    await by(dispatcher, "select app.set_customer_email($1, 'ida@example.com')", [customer!.id]);
    expect((await db.admin.query("select u.role, u.branch_id, u.password_hash from customer c join app_user u on u.id = c.user_id where c.id = $1", [customer!.id])).rows).toEqual([{ role: "customer", branch_id: 1, password_hash: null }]);
    await expect(by(db.person("dispatcher", 2), "select app.set_customer_email($1, 'stolen@example.com')", [customer!.id])).rejects.toMatchObject({ code: "42501" });

    const ask = (branch: number) => by<{ number: number; status: string }>(dispatcher, "insert into job (branch_id, customer_id, kind_id) values ($1, $2, 9) returning number, status", [branch, customer!.id]);
    expect((await ask(1))[0]).toMatchObject({ status: "requested" });
    await expect(ask(2)).rejects.toMatchObject({ code: expect.stringMatching(/42501|23503/) });
  });
});

describe("settings", () => {
  test("a new tax rate and price count for new papers, and never touch the old ones", async () => {
    const before = await life.booked(1);
    const draft = await life.draftQuote(1, before, [["labor", 60, 11000]]);
    await life.sendQuote(1, draft);
    await life.answer(1, draft, true);
    const paper = async (table: "quote" | "invoice", id: number) => (await db.admin.query(`select tax_rate, subtotal_cents, tax_cents, total_cents from ${table} where id = $1`, [id])).rows[0];
    const old = await paper("quote", draft);

    await by(owner(), "update branch set tax_rate = 0.08875, labor_cents_per_hour = 12000, travel_minutes = 45 where id = 1");
    await by(owner(), "update part set price_cents = 5000 where name = 'Flame sensor'");
    expect(await paper("quote", draft)).toEqual(old);
    await life.start(1, before);
    await life.finish(1, before, 200);
    // The customer accepted 6 %, so the invoice says 6 %.
    expect(await life.invoiceOf(before)).toMatchObject({ subtotal: 11000, tax: 660, total: 11660 });

    const after = await life.booked(1);
    await life.start(1, after);
    await life.finish(1, after, 60, [[1, 1]]);
    // One hour at $120 and a flame sensor at $50, by hand: $170.00 + 8.875 % = $15.0875, so $15.09.
    expect(await life.invoiceOf(after)).toMatchObject({ subtotal: 17000, tax: 1509, total: 18509 });
    const { rows } = await db.admin.query("select extract(epoch from free_at - ends_at)::integer / 60 as drive from booking where job_id in ($1, $2) order by job_id", [before, after]);
    expect(rows).toEqual([{ drive: 30 }, { drive: 45 }]);

    const events = await by<{ what: string }>(owner(), "select what from office_event where what like 'Louisville%' or what like 'Part%' order by id");
    expect(events.map((event) => event.what)).toEqual([
      "Louisville, sales tax from 6 % to 8.875 %", "Louisville, hour of work from $110.00 to $120.00", "Louisville, drive from 30 to 45 minutes", "Part Flame sensor, $48.00 changed to Flame sensor, $50.00",
    ]);
    report("accounts", "Tax, price of an hour and price of a part changed between two jobs: the accepted quote and its invoice stay at $116.60, the next invoice is $185.09 as worked out by hand");
  });

  test("nobody but the owner changes a rate or a price, or reads who changed what", async () => {
    for (const role of ["dispatcher", "technician", "customer"] as const) {
      for (const sql of ["update branch set tax_rate = 0", "update part set price_cents = 0", "insert into part (name, price_cents) values ('X', 1)", "select * from office_event", "select password_hash from app_user", "select * from sign_in_link"]) {
        await expect(by(db.person(role, 2), sql), `${role}: ${sql}`).rejects.toMatchObject({ code: "42501" });
      }
    }
    await expect(by(owner(), "select password_hash from app_user")).rejects.toMatchObject({ code: "42501" });
    expect((await by(db.person("dispatcher", 2), "select distinct role, branch_id from app_user"))).toEqual([{ role: "customer", branch_id: 2 }]);
  });
});
