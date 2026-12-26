// One job from the customer's request to the draft invoice, in three windows.

import { expect, test, type Page } from "@playwright/test";
import pg from "pg";
import { report } from "../report.ts";
import { adminUrl, openAs, PHONE } from "./helpers.ts";

/** What sticks out on the right of a phone screen, so that the page would move sideways. */
const tooWide = (page: Page) =>
  page.evaluate(() => [...document.querySelectorAll("body *")].filter((element) => element.getBoundingClientRect().right > window.innerWidth + 0.5).map((element) => element.outerHTML.slice(0, 120)));

test("request, booking, work and draft invoice", async ({ browser }) => {
  const office = await openAs(browser, "dispatcher.a1");
  const customer = await openAs(browser, "customer.a1", PHONE);
  const technician = await openAs(browser, "technician.c1", PHONE);
  const elsewhere = await openAs(browser, "dispatcher.a2");

  await customer.getByRole("link", { name: "Ask for a visit" }).click();
  await customer.getByText("Water leak").click();
  await customer.getByLabel("Tell us more").fill("Puddle under the unit in the basement");
  await customer.getByText("Afternoon").click();
  expect(await tooWide(customer)).toEqual([]);
  const sent = Date.now();
  await customer.getByRole("button", { name: "Send request" }).click();

  // The office does not touch its window. The request appears by itself.
  const card = office.getByRole("button", { name: /Water leak.*Puddle under the unit/ });
  await expect(card).toBeVisible({ timeout: 5000 });
  const seconds = (Date.now() - sent) / 1000;
  report("browser", `Request visible on the board of the branch after ${seconds.toFixed(1)} s`);
  expect(seconds).toBeLessThan(5);
  await expect(customer.getByText("We have your request").first()).toBeVisible();

  await card.click();
  await office.getByLabel("Technician", { exact: true }).selectOption({ label: "Technician C1" });
  await office.getByLabel("Start").selectOption({ label: "2:00 PM" });
  await office.getByRole("button", { name: "Book", exact: true }).click();
  await expect(office.getByText(/is booked for Technician C1/)).toBeVisible();
  await expect(office.getByRole("button", { name: /Water leak Customer A1\s*, 2:00 PM to 3:30 PM, booked/ })).toBeVisible();
  await expect(elsewhere.getByText("Puddle under the unit")).toHaveCount(0);

  await customer.reload();
  await expect(customer.getByText(/Booked for .* at 2:00 PM/)).toBeVisible();

  await technician.reload();
  await technician.getByRole("link", { name: /Water leak/ }).click();
  await expect(technician.getByText("Puddle under the unit")).toBeVisible();
  await expect(technician.getByText("Done here before")).toBeVisible();
  await technician.getByRole("button", { name: "Start job" }).click();
  await technician.getByRole("button", { name: "Finish job" }).click();
  await expect(technician.getByText("Write what you did.")).toBeVisible();
  await technician.getByLabel("What did you do?").fill("Cleared the drain line and replaced the pump");
  await technician.getByLabel("Hours").fill("1");
  await technician.getByLabel("Minutes").fill("35");
  await technician.getByLabel("Parts used").selectOption({ label: "Condensate pump" });
  expect(await tooWide(technician)).toEqual([]);
  await technician.getByRole("button", { name: "Finish job" }).click();
  await expect(technician.getByText("The office has the draft invoice.")).toBeVisible();

  await office.getByRole("button", { name: /Water leak Customer A1\s*, 2:00 PM/ }).click();
  await office.getByRole("link", { name: "Open job" }).click();
  const invoice = office.getByRole("region", { name: /Invoice L-\d+, draft/ });
  // 95 min at 110.00 = 174.17, pump 98.00, sum 272.17, 6 % = 16.33
  for (const amount of ["$174.17", "$98.00", "$272.17", "$16.33", "$288.50"]) {
    await expect(invoice.getByText(amount).first()).toBeVisible();
  }
  await expect(invoice.getByText("1 h 35 min")).toBeVisible();
  for (const step of ["Request came in", "Booked", "Work started", "Work finished"]) {
    await expect(office.getByRole("cell", { name: step })).toBeVisible();
  }
  report("browser", "Path from request to draft invoice: passed, invoice $288.50 as worked out by hand");
});

test("a lost connection keeps what was typed, and sending again makes one job", async ({ browser }) => {
  const customer = await openAs(browser, "customer.b1", PHONE);
  await customer.goto("/visits/new");
  await customer.getByText("Strange noise").click();
  await customer.getByLabel("Tell us more").fill("Rattles at night");
  await customer.context().setOffline(true);
  await customer.getByRole("button", { name: "Send request" }).click();
  await expect(customer.getByText("No connection.")).toBeVisible();
  await expect(customer.getByLabel("Tell us more")).toHaveValue("Rattles at night");
  await customer.context().setOffline(false);

  // This time the request arrives, but its answer is lost on the way back.
  await customer.route("**/api/visits", async (route) => {
    await route.fetch();
    await route.abort();
  }, { times: 1 });
  await customer.getByRole("button", { name: "Send request" }).click();
  await expect(customer.getByText("No connection.")).toBeVisible();
  await customer.getByRole("button", { name: "Send request" }).click();
  await expect(customer.getByRole("heading", { name: "My visits" })).toBeVisible();
  await expect(customer.getByText("Strange noise")).toHaveCount(1);
});

test("the website goes on after the database has cut every connection", async ({ browser }) => {
  const office = await openAs(browser, "dispatcher.a1");
  const admin = new pg.Client({ connectionString: adminUrl });
  await admin.connect();
  await admin.query("grant fsp_web to fsp_admin");
  const { rows } = await admin.query("select count(pg_terminate_backend(pid))::int as cut from pg_stat_activity where usename = 'fsp_web'");
  await admin.end();
  expect(rows[0].cut).toBeGreaterThan(0);
  await office.goto("/board");
  await expect(office.getByRole("heading", { name: /^To book/ })).toBeVisible();
  report("browser", `Database cut ${rows[0].cut} connections under the running website: the next page loaded`);
});

test("a connection that is cut in the middle of a save: nothing is saved, the person is told, and the next try works", async ({ browser, baseURL }) => {
  const admin = new pg.Client({ connectionString: adminUrl });
  await admin.connect();
  await admin.query("grant fsp_web to fsp_admin");
  const customer = await openAs(browser, "customer.b5", PHONE);
  const ask = (key: string) => customer.context().request.post("/api/visits", {
    data: { kindId: 1, details: "Cut off", wantedOn: "2031-01-01", wantedPart: "any", requestKey: key }, headers: { Origin: baseURL! },
  });
  const saved = async () => (await admin.query("select count(*)::int as n from job where details = 'Cut off'")).rows[0].n as number;
  // Somebody holds the counter of the branch, so the save has to wait, and is cut off while it does. That is
  // done from a second connection: inside a transaction the list of connections stays as it was at first.
  const second = new pg.Client({ connectionString: adminUrl });
  await second.connect();
  await admin.query("begin");
  await admin.query("select from branch_counter where branch_id = 5 for update");
  const answer = ask(crypto.randomUUID());
  await expect.poll(async () => (await second.query("select count(pg_terminate_backend(pid))::int as cut from pg_stat_activity where usename = 'fsp_web' and wait_event_type = 'Lock'")).rows[0].cut).toBeGreaterThan(0);
  expect((await answer).status()).toBe(500);
  expect((await (await answer).json()).message).toBe("Something went wrong on our side. Nothing was saved.");
  await second.end();
  await admin.query("rollback");
  expect(await saved()).toBe(0);
  expect((await ask(crypto.randomUUID())).status()).toBe(200);
  expect(await saved()).toBe(1);
  await admin.end();
  report("browser", "Connection cut in the middle of a save: nothing saved, the person was told, the next try worked");
});
