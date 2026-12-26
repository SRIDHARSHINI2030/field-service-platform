// A message about a payment can come twice, late or out of order. The result is always the same.

import { afterAll, beforeAll, expect, inject, test } from "vitest";
import { isTestKey } from "../src/server/cards.ts";
import { as, newDatabase } from "./fixture.ts";
import { jobs } from "./jobs.ts";
import { together } from "./race.ts";
import { report } from "./report.ts";

let db: Awaited<ReturnType<typeof newDatabase>>;
let office: ReturnType<typeof jobs>;
let number = 0;

beforeAll(async () => {
  db = await newDatabase(inject("adminUrl"), inject("webUrl"), "payment");
  office = jobs(db);
});
afterAll(() => db?.close());

/** A sent invoice over 116.60: one hour at 110.00 and 6 % tax. */
async function sentInvoice() {
  const job = await office.booked(1);
  await office.start(1, job);
  await office.finish(1, job, 60);
  const { id } = await office.invoiceOf(job);
  await office.sendInvoice(1, id);
  return { id, job, name: `${(number += 1)}` };
}

const keep = (invoice: number, checkout: string, attempt = 1, who = "customer.a1") =>
  as(db.web, office.key(who), async (client) => (await client.query("select app.keep_checkout($1, $2, $3) as kept", [invoice, checkout, attempt])).rows[0].kept as boolean);

type Message = [checkout: string, state: string, reference: string | null, cents: number | null, id: string | null, kind: string | null];
const settle = async ([checkout, state, reference, cents, id, kind]: Message) =>
  (await db.web.query("select app.settle_checkout($1, $2, $3, $4, $5, $6) as said", [checkout, state, reference, cents, id, kind])).rows[0].said as string;

const result = async (invoice: number) => {
  const { rows } = await db.admin.query(
    `select i.status, (select count(*) from payment where invoice_id = i.id) as payments, (select coalesce(sum(amount_cents), 0) from payment where invoice_id = i.id and problem = '') as cents,
            (select string_agg(state, ' ' order by attempt) from checkout where invoice_id = i.id) as checkouts,
            (select count(*) from job_event where job_id = i.job_id and what = 'invoice paid') as events,
            (select count(*) from message where job_id = i.job_id and subject = 'Thank you for your payment') as thanks
     from invoice i where id = $1`, [invoice]);
  return rows[0];
};
const PAID_ONCE = { status: "paid", payments: 1, cents: 11660, checkouts: "expired paid", events: 1, thanks: 1 };

function* orders<T>(items: T[]): Generator<T[]> {
  if (items.length < 2) return yield items;
  for (const [i, first] of items.entries()) for (const rest of orders(items.filter((_, k) => k !== i))) yield [first, ...rest];
}

/** What can be said about an invoice whose first checkout ran out and whose second one was paid. */
const messagesFor = (name: string): Message[] => [
  [`cs_${name}_1`, "expired", null, null, `evt_${name}_1`, "checkout.session.expired"],
  [`cs_${name}_2`, "open", null, null, `evt_${name}_2`, "checkout.session.completed"],
  [`cs_${name}_2`, "paid", `pi_${name}`, 11660, `evt_${name}_3`, "checkout.session.async_payment_succeeded"],
  [`cs_${name}_2`, "paid", `pi_${name}`, 11660, `evt_${name}_4`, "checkout.session.completed"],
  // The customer comes back from the payment page, and the website asks the card company itself.
  [`cs_${name}_2`, "paid", `pi_${name}`, 11660, null, null],
];

test("five messages in every possible order, each of them three times", async () => {
  let tried = 0;
  for (const order of orders([0, 1, 2, 3, 4])) {
    const { id, name } = await sentInvoice();
    await keep(id, `cs_${name}_1`, 1);
    await keep(id, `cs_${name}_2`, 2);
    const messages = messagesFor(name);
    const three = [...order, ...order.toReversed(), ...order].map((i) => messages[i]!);
    const said = [];
    for (const message of three) said.push(await settle(message));
    expect(said.filter((word) => word === "paid")).toHaveLength(1);
    expect(await result(id)).toEqual(PAID_ONCE);
    const notices = await db.admin.query("select sum(times) as times, count(*) as n from payment_notice where checkout_id like $1", [`cs\\_${name}\\_%`]);
    expect(notices.rows[0]).toEqual({ n: 4, times: 12 });
    tried += 1;
  }
  expect(tried).toBe(120);
  report("payment", `Five messages about one invoice in all ${tried} orders, each message three times: paid once in every order, anything else 0`);
}, 60_000);

test("the test notices when the rule is missing", async () => {
  // Only inside this transaction, a payment that is already known is no longer looked for.
  const { id, name } = await sentInvoice();
  await keep(id, `cs_${name}_1`, 1);
  await keep(id, `cs_${name}_2`, 2);
  await db.admin.query("begin");
  const { rows } = await db.admin.query("select pg_get_functiondef('app.settle_checkout'::regproc) as code");
  const without = (rows[0].code as string).replace("if exists (select from payment where reference = given_reference) then", "if false then");
  expect(without).not.toBe(rows[0].code);
  await db.admin.query(without);
  await db.admin.query("alter table payment drop constraint payment_reference_key");
  for (let i = 0; i < 3; i++) for (const message of messagesFor(name)) await db.admin.query("select app.settle_checkout($1, $2, $3, $4, $5, $6)", message);
  const wrong = await result(id);
  await db.admin.query("rollback");
  expect(wrong).not.toEqual(PAID_ONCE);
  expect(wrong.payments).toBe(9);
  report("payment", `The same fifteen messages without the rule: ${wrong.payments} payments written down for one invoice, noticed`);
});

test("fifteen messages at the same moment", async () => {
  const ROUNDS = 200;
  for (let round = 0; round < ROUNDS; round++) {
    const { id, name } = await sentInvoice();
    await keep(id, `cs_${name}_1`, 1);
    await keep(id, `cs_${name}_2`, 2);
    const messages = [0, 1, 2].flatMap(() => messagesFor(name));
    const said = await Promise.all(messages.map((_, i) => settle(messages[(i + round) % messages.length]!)));
    expect(said.filter((word) => word === "paid")).toHaveLength(1);
    expect(await result(id)).toEqual(PAID_ONCE);
  }
  report("payment", `Fifteen messages about one invoice at the same moment, ${ROUNDS} rounds: paid once in each, counted twice 0, stopped by the deadlock check 0`);
}, 60_000);

test("the office cancels an invoice while the payment for it comes in", async () => {
  const ROUNDS = 200;
  const count = { paid: 0, canceled: 0 };
  for (let round = 0; round < ROUNDS; round++) {
    const { id, job, name } = await sentInvoice();
    await keep(id, `cs_${name}`);
    let said = "";
    const [, canceled] = await together(db.web, [
      { key: null, act: async (client) => {
        const message: Message = [`cs_${name}`, "paid", `pi_${name}`, 11660, `evt_${name}`, "checkout.session.completed"];
        said = (await client.query("select app.settle_checkout($1, $2, $3, $4, $5, $6) as said", message)).rows[0].said;
        return true;
      } },
      { key: office.key("dispatcher.a1"), act: async (client) => ((await client.query("select app.replace_invoice($1)", [id])), true) },
    ], round);
    const { rows } = await db.admin.query("select i.status, p.amount_cents as cents, p.problem from invoice i join payment p on p.invoice_id = i.id where i.id = $1", [id]);
    if (said === "paid") {
      expect(canceled!.code).toBe("FS004");
      expect(rows).toEqual([{ status: "paid", cents: 11660, problem: "" }]);
      count.paid += 1;
    } else {
      // The money is there, so it is written down, and the office is told.
      expect([said, canceled!.ok]).toEqual(["to check", true]);
      expect(rows).toEqual([{ status: "void", cents: 11660, problem: expect.stringMatching(/was already canceled$/) }]);
      const told = await db.admin.query("select count(*) as n from message where job_id = $1 and subject = 'A payment needs a look'", [job]);
      expect(told.rows[0].n).toBe(1);
      count.canceled += 1;
    }
  }
  expect(count.paid).toBeGreaterThan(0);
  expect(count.canceled).toBeGreaterThan(0);
  report("payment", `Office cancels the invoice while it is paid, ${ROUNDS} rounds: paid ${count.paid}, canceled and the payment shown to the office ${count.canceled}, payment lost 0`);
}, 60_000);

test("only a test key is accepted", () => {
  expect(["sk_test_1", "rk_test_1", "rkcs_test_1"].filter(isTestKey)).toHaveLength(3);
  expect(["sk_live_1", "rk_live_1", "rkcs_live_1", "sk_live_test_1", "test_1", ""].filter(isTestKey)).toEqual([]);
});

test("a wrong amount or a second payment never settles an invoice quietly", async () => {
  const { id, name } = await sentInvoice();
  await keep(id, `cs_${name}`);
  expect(await settle([`cs_${name}`, "paid", `pi_${name}_a`, 100, null, null])).toBe("to check");
  expect((await result(id)).status).toBe("sent");
  expect(await settle([`cs_${name}`, "paid", `pi_${name}_b`, 11660, null, null])).toBe("paid");
  expect(await settle([`cs_${name}`, "paid", `pi_${name}_c`, 11660, null, null])).toBe("to check");
  expect(await result(id)).toMatchObject({ status: "paid", payments: 3, cents: 11660, events: 1 });
  expect(await settle(["cs_somebody_else", "paid", "pi_x", 11660, "evt_x", "checkout.session.completed"])).toBe("unknown");
});

test("only the customer of an open invoice can start a payment, and nobody signed in can report one", async () => {
  const { id, name } = await sentInvoice();
  for (const who of ["customer.b1", "customer.a2"]) expect(await keep(id, `cs_${name}`, 1, who), who).toBe(false);
  await expect(keep(id, `cs_${name}`, 1, "dispatcher.a1")).rejects.toMatchObject({ code: "42501" });
  for (const who of ["customer.a1", "dispatcher.a1", "olive.owner"]) {
    await expect(as(db.web, office.key(who), (client) => client.query("select app.settle_checkout('x', 'paid', 'pi', 1)")), who).rejects.toMatchObject({ code: "42501" });
    await expect(as(db.web, office.key(who), (client) => client.query("update invoice set status = 'paid' where id = $1", [id])), who).rejects.toMatchObject({ code: "42501" });
  }
  await keep(id, `cs_${name}`);
  await settle([`cs_${name}`, "paid", `pi_${name}`, 11660, null, null]);
  expect(await keep(id, `cs_${name}_again`, 2)).toBe(false);
});
