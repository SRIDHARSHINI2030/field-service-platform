// Quotes, invoices and card payment through the website. The stand-in for the card company sends its
// signed messages late, more than once and in the wrong order.

import { createHmac } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import pg from "pg";
import { BRANCHES, keyOf, type Person } from "../fixture.ts";
import { jobs } from "../jobs.ts";
import { report } from "../report.ts";
import { adminUrl, openAs, password, PHONE, STAND_IN, webUrl } from "./helpers.ts";

const admin = new pg.Client({ connectionString: adminUrl });
const web = new pg.Pool({ connectionString: webUrl, max: 4 });
const people: Person[] = BRANCHES.flatMap((branch) => (["dispatcher", "technician", "customer"] as const).map((role) => ({ email: `${role}.a${branch}@example.com`, role, branch, key: keyOf(`${role}.a${branch}@example.com`) })));
const office = jobs({ admin, web, people } as unknown as Parameters<typeof jobs>[0]);

test.beforeAll(() => admin.connect());
test.afterAll(async () => {
  await web.end();
  await admin.end();
});
test.afterEach(() => standIn({ hold: false, down: false }));

const standIn = async (wish: object) => (await (await fetch(`${STAND_IN}/test`, { method: "POST", body: JSON.stringify(wish) })).json()) as { waiting: string[]; statuses: number[] };

/** A sent invoice for customer A of branch 3 over 111.30: one hour at 105.00 and 6 % tax. */
async function sentInvoice() {
  const job = await office.booked(3);
  await office.start(3, job);
  await office.finish(3, job, 60);
  const { id } = await office.invoiceOf(job);
  await office.sendInvoice(3, id);
  return { id, job };
}

const state = async (invoice: number) =>
  (await admin.query(
    `select i.status, (select count(*)::int from payment where invoice_id = i.id) as payments, (select count(*)::int from checkout where invoice_id = i.id) as checkouts,
            (select coalesce(sum(n.times), 0)::int from payment_notice n join checkout c on c.id = n.checkout_id where c.invoice_id = i.id) as messages,
            (select count(*)::int from message where job_id = i.job_id and subject = 'Thank you for your payment') as thanks
     from invoice i where i.id = $1`, [invoice])).rows[0];

const pressPay = async (page: Page) => {
  await page.getByRole("button", { name: /^Pay .* by card$/ }).click();
  await expect(page.getByText("Stand-in for the card company")).toBeVisible();
  await expect(page.getByText("Also offered")).toHaveCount(0);
};
const payHere = (page: Page) => page.getByRole("button", { name: /with a test card$/ }).click();

test("quote, correction, answer, work, invoice and payment", async ({ browser }) => {
  const desk = await openAs(browser, "dispatcher.a5");
  const customer = await openAs(browser, "customer.a5", PHONE);
  const job = await office.booked(5);
  await desk.goto(`/jobs/${job}`);
  const quote = desk.getByRole("region", { name: /^Quote/ });

  await quote.getByRole("button", { name: "Make a quote" }).click();
  await quote.getByLabel("Hours").fill("2");
  await quote.getByLabel("Minutes").fill("30");
  await quote.getByRole("button", { name: "Add part" }).click();
  await quote.getByLabel("Part", { exact: true }).selectOption({ label: "Blower motor" });
  await quote.getByRole("button", { name: "Add something else" }).click();
  await quote.getByRole("button", { name: "Save draft" }).click();
  await expect(quote.getByText("Line 3: Write what it is.")).toBeVisible();
  await expect(quote.getByLabel("What", { exact: true })).toHaveAttribute("aria-invalid", "true");
  await quote.getByLabel("What", { exact: true }).fill("Disposal of the old motor");
  await quote.getByRole("group", { name: "Line 3" }).getByLabel("Price, $").fill("25.5");
  // 2.5 h at 98.00 = 245.00, 385.00, 25.50, sum 655.50. 6 % = 39.33
  await expect(quote.getByText("$694.83")).toBeVisible();
  await quote.getByRole("button", { name: "Save draft" }).click();
  await expect(quote.getByText("Draft, only the office can see it")).toBeVisible();
  await expect(quote.getByText("$694.83")).toBeVisible();
  await customer.goto("/visits");
  await expect(customer.getByText("$694.83")).toHaveCount(0);

  await quote.getByRole("button", { name: "Send to customer" }).click();
  await expect(quote.getByText(/not opened yet/)).toBeVisible();
  await customer.reload();
  await customer.getByRole("link", { name: "Quote 1, $694.83" }).click();
  await expect(customer.getByRole("button", { name: "Accept" })).toBeVisible();
  await expect(async () => {
    await desk.reload();
    await expect(quote.getByText(/opened by the customer/)).toBeVisible({ timeout: 500 });
  }).toPass();

  // The office corrects the quote while the customer still looks at the first one.
  await quote.getByRole("button", { name: "Make a new version" }).click();
  await quote.getByRole("button", { name: "Remove line 3" }).click();
  await quote.getByLabel("Note for the customer").fill("We take the old motor along for free.");
  await quote.getByRole("button", { name: "Save draft" }).click();
  await quote.getByRole("button", { name: "Send to customer" }).click();
  await expect(quote.getByRole("row", { name: /Quote 1 Replaced by a newer one \$694.83/ })).toBeVisible();
  await customer.getByRole("button", { name: "Accept" }).click();
  await expect(customer.getByText("This quote can no longer be answered.")).toBeVisible();
  await customer.reload();
  await customer.getByRole("link", { name: "Open it" }).click();
  await expect(customer.getByText("We take the old motor along for free.")).toBeVisible();
  // 245.00 + 385.00 = 630.00. 6 % = 37.80
  await expect(customer.getByText("$667.80")).toBeVisible();
  expect(await customer.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  await customer.getByRole("button", { name: "Accept" }).click();
  await expect(customer.getByText(/You accepted this quote on/)).toBeVisible();

  const technician = await openAs(browser, "technician.a5", PHONE);
  await technician.goto(`/day/${job}`);
  await expect(technician.getByRole("listitem").filter({ hasText: "Blower motor, 1" })).toBeVisible();
  await expect(technician.getByText("$")).toHaveCount(0);
  await office.start(5, job);
  await office.finish(5, job, 200);

  await desk.reload();
  const invoice = desk.getByRole("region", { name: /^Invoice B-/ });
  await expect(invoice.getByText("As agreed in quote 2.")).toBeVisible();
  await expect(invoice.getByText("$667.80")).toBeVisible();
  await invoice.getByRole("button", { name: "Send to customer" }).click();
  await expect(invoice.getByText(/to pay by/)).toBeVisible();

  await customer.goto("/visits");
  await customer.getByRole("link", { name: /^Invoice B-\d+, \$667.80/ }).click();
  await pressPay(customer);
  await customer.getByRole("button", { name: "Try a card that is declined" }).click();
  await expect(customer.getByText("The test card was declined.")).toBeVisible();
  await payHere(customer);
  await expect(customer.getByText(/^Paid on .* Thank you\.$/)).toBeVisible();
  await expect(customer.getByRole("button", { name: /^Pay/ })).toHaveCount(0);
  await desk.reload();
  await expect(invoice.getByText(/^Paid /)).toBeVisible();
  await expect(desk.getByRole("cell", { name: /^Invoice paid/ })).toBeVisible();
  await desk.goto("/messages");
  await expect(desk.getByText("Thank you for your payment").first()).toBeVisible();
  report("browser", "Quote, new version, answer, work, invoice, declined card and payment: passed, invoice $667.80 as worked out by hand");
});

test("the customer is back before the message, and the message then comes three times", async ({ browser }) => {
  const customer = await openAs(browser, "customer.a3", PHONE);
  const { id } = await sentInvoice();
  await standIn({ hold: true });
  await customer.goto(`/invoices/${id}`);
  await pressPay(customer);
  await payHere(customer);
  await expect(customer.getByText(/^Paid on/)).toBeVisible();
  expect(await state(id)).toEqual({ status: "paid", payments: 1, checkouts: 1, messages: 0, thanks: 1 });
  const { statuses } = await standIn({ send: { times: 3, backwards: true } });
  expect(statuses).toEqual([200, 200, 200]);
  expect(await state(id)).toEqual({ status: "paid", payments: 1, checkouts: 1, messages: 3, thanks: 1 });
  report("payment-website", "customer back before the message, then the message three times: paid once");
});

test("the first payment page runs out, the second is paid, and all messages come late, backwards and three times", async ({ browser }) => {
  const customer = await openAs(browser, "customer.a3", PHONE);
  const { id } = await sentInvoice();
  await standIn({ hold: true });
  await customer.goto(`/invoices/${id}`);
  await pressPay(customer);
  const first = customer.url().split("/").pop()!;
  await standIn({ expire: first });
  await customer.goto(`/invoices/${id}`);
  await pressPay(customer);
  expect(customer.url()).not.toContain(first);
  // The payment goes through, but the customer's connection is gone, and they never come back to the website.
  const paid = await fetch(customer.url(), { method: "POST", body: new URLSearchParams({ do: "pay" }), redirect: "manual" });
  expect(paid.status).toBe(303);
  expect((await standIn({})).waiting).toHaveLength(2);
  expect((await state(id)).status).toBe("sent");
  const { statuses } = await standIn({ send: { times: 3, backwards: true } });
  expect(statuses).toEqual(Array(6).fill(200));
  expect(await state(id)).toEqual({ status: "paid", payments: 1, checkouts: 2, messages: 6, thanks: 1 });
  report("payment-website", "first payment page ran out, second one paid, customer never came back, both messages backwards and three times: paid once");
});

test("pressing twenty times and paying on two devices takes the money once", async ({ browser }) => {
  const phone = await openAs(browser, "customer.a3", PHONE);
  const computer = await openAs(browser, "customer.a3");
  const { id } = await sentInvoice();
  await phone.goto(`/invoices/${id}`);
  await computer.goto(`/invoices/${id}`);
  const addresses = await phone.evaluate(async (invoice) => {
    const answers = await Promise.all(Array.from({ length: 20 }, () => fetch(`/api/invoices/${invoice}/pay`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" }).then((answer) => answer.json())));
    return answers.map((answer) => answer.url ?? answer.message);
  }, id);
  expect(new Set(addresses).size, addresses.join("\n")).toBe(1);
  await pressPay(phone);
  await pressPay(computer);
  await payHere(phone);
  await expect(phone.getByText(/^Paid on/)).toBeVisible();
  await payHere(computer);
  await expect(computer.getByText("This is already paid")).toBeVisible();
  expect(await state(id)).toEqual({ status: "paid", payments: 1, checkouts: 1, messages: 1, thanks: 1 });
  await computer.goto(`/invoices/${id}`);
  await expect(computer.getByText(/^Paid on/)).toBeVisible();
  report("payment-website", "20 requests to pay at the same moment gave 1 payment page, two devices paid once");
});

test("a wrong invoice is canceled while its payment page is open, and the corrected one is paid", async ({ browser }) => {
  const desk = await openAs(browser, "dispatcher.a3");
  const customer = await openAs(browser, "customer.a3", PHONE);
  const { id, job } = await sentInvoice();
  await customer.goto(`/invoices/${id}`);
  await pressPay(customer);
  await desk.goto(`/jobs/${job}`);
  const invoice = desk.getByRole("region", { name: /^Invoice X-/ });
  await invoice.getByRole("button", { name: "Cancel and correct" }).click();
  await expect(invoice.getByText("Only the office can see it")).toBeVisible();
  await payHere(customer);
  await expect(customer.getByText("This page has expired")).toBeVisible();
  await customer.getByRole("link", { name: "Back to the website" }).click();
  await expect(customer.getByText("This invoice was canceled. Please do not pay it.")).toBeVisible();

  await invoice.getByRole("button", { name: "Change" }).click();
  await invoice.getByLabel("Hours").fill("0");
  await invoice.getByLabel("Minutes").fill("40");
  await invoice.getByRole("button", { name: "Save draft" }).click();
  // 40 min at 105.00 = 70.00. 6 % = 4.20
  await expect(invoice.getByText("$74.20")).toBeVisible();
  await invoice.getByRole("button", { name: "Send to customer" }).click();
  await expect(invoice.getByText(/to pay by/)).toBeVisible();
  await customer.goto("/visits");
  await customer.getByRole("link", { name: /\$74.20/ }).click();
  await pressPay(customer);
  await payHere(customer);
  await expect(customer.getByText(/^Paid on/)).toBeVisible();
  expect(await state(id)).toMatchObject({ status: "void", payments: 0 });
  report("payment-website", "invoice canceled while its payment page was open: that page could not be paid any more, the corrected invoice was paid");
});

test("messages that are not from the card company change nothing", async ({ browser, request }) => {
  const customer = await openAs(browser, "customer.a3", PHONE);
  const { id } = await sentInvoice();
  await customer.goto(`/invoices/${id}`);
  await pressPay(customer);
  const checkout = customer.url().split("/").pop()!;
  const message = (livemode = false) => JSON.stringify({
    id: "evt_test_false", object: "event", type: "checkout.session.completed", livemode, created: 1,
    data: { object: { id: checkout, object: "checkout.session", status: "complete", payment_status: "paid", payment_intent: "pi_false", amount_total: 11130 } },
  });
  const now = Math.floor(Date.now() / 1000);
  const sign = (body: string, secret: string, at: number) => `t=${at},v1=${createHmac("sha256", secret).update(`${at}.${body}`).digest("hex")}`;
  const send = async (data: string, signature?: string) =>
    (await request.post("/api/card-messages", { data, headers: { "Content-Type": "application/json", ...(signature && { "Stripe-Signature": signature }) } })).status();

  const right = message();
  expect(await send(right)).toBe(400);
  expect(await send(right, sign(right, "another secret", now))).toBe(400);
  expect(await send(right.replace("11130", "11131"), sign(right, password, now))).toBe(400);
  expect(await send(right, sign(right, password, now - 600))).toBe(400);
  expect(await send(message(true), sign(message(true), password, now))).toBe(500);
  expect(await state(id)).toMatchObject({ status: "sent", payments: 0, messages: 0 });
  expect(await send(right, sign(right, password, now))).toBe(200);
  expect(await state(id)).toMatchObject({ status: "paid", payments: 1, messages: 1 });
  report("payment-website", "message without a signature, with a wrong one, changed, ten minutes old or about real money: refused 5 of 5. The same one signed correctly: taken in");
});

test("the card company cannot be reached", async ({ browser }) => {
  const customer = await openAs(browser, "customer.a3", PHONE);
  const { id } = await sentInvoice();
  await customer.goto(`/invoices/${id}`);
  await standIn({ down: true });
  await customer.getByRole("button", { name: /^Pay/ }).click();
  await expect(customer.getByText("The card company cannot be reached right now. Nothing was charged.")).toBeVisible({ timeout: 15_000 });
  await standIn({ down: false });
  await pressPay(customer);
  await standIn({ down: true, hold: true });
  await payHere(customer);
  await expect(customer.getByText("We have no confirmation of your payment yet.")).toBeVisible({ timeout: 30_000 });
  await standIn({ down: false });
  await expect(customer.getByText(/^Paid on/)).toBeVisible({ timeout: 15_000 });
  expect(await state(id)).toMatchObject({ status: "paid", payments: 1 });
  report("payment-website", "card company not reachable before and after the payment: clear words, and paid once as soon as it answers");
});
