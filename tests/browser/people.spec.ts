// What the client has to be able to do without a developer: add staff and customers, take a phone call, and
// set tax and prices.

import { expect, test, type Page } from "@playwright/test";
import pg from "pg";
import { report } from "../report.ts";
import { adminUrl, DESK, openAs, password, PHONE } from "./helpers.ts";

const fits = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

test("a new technician: added by the owner, chooses a password, is on the board, and leaves again", async ({ browser }) => {
  const owner = await openAs(browser, "olive.owner");
  await owner.getByRole("link", { name: "People" }).click();
  // The page before has links with the names of the branches, too.
  await expect(owner.getByRole("heading", { name: "People" })).toBeVisible();
  await owner.getByRole("link", { name: "Nashville" }).click();
  await expect(owner.getByRole("heading", { name: "Nashville", exact: true })).toBeVisible();
  await owner.getByRole("button", { name: "Add and make a sign-in link" }).click();
  for (const text of ["Choose what the person does.", "Enter the name.", "Enter an email address."]) await expect(owner.getByText(text)).toBeVisible();
  await owner.getByText("Technician", { exact: true }).click();
  await owner.getByLabel("Name").fill("Noah Pike");
  await owner.getByLabel("Email").fill("Noah.Pike@example.com");
  await owner.getByRole("button", { name: "Add and make a sign-in link" }).click();
  const link = await owner.getByLabel("Sign-in link for Noah Pike").inputValue();
  expect(link).toMatch(/\/start#[\w-]{43}$/);
  await expect(owner.getByText("noah.pike@example.com, no password yet")).toBeVisible();

  // On the technician's own phone. The code never leaves in an address.
  const phone = await (await browser.newContext({ viewport: PHONE })).newPage();
  const asked: string[] = [];
  phone.on("request", (request) => asked.push(request.url()));
  await phone.goto(link);
  await expect(phone.getByText("Welcome, Noah Pike.")).toBeVisible();
  expect(phone.url()).not.toContain(link.split("#")[1]);
  expect(asked.filter((url) => url.includes(link.split("#")[1]!) && !url.includes("#"))).toEqual([]);
  await phone.getByLabel("New password").fill("short");
  await phone.getByRole("button", { name: "Save and sign in" }).click();
  await expect(phone.getByText("Please use at least 12 characters.")).toBeVisible();
  await phone.getByLabel("New password").fill("copper owl reads maps");
  await phone.getByRole("button", { name: "Save and sign in" }).click();
  await expect(phone.getByRole("button", { name: "Sign out" })).toBeVisible();
  await expect(phone).toHaveURL(/\/day$/);

  const second = await (await browser.newContext()).newPage();
  await second.goto(link);
  await expect(second.getByText("This link does not work any more.")).toBeVisible();

  const office = await openAs(browser, "dispatcher.a2");
  await expect(office.getByText("Noah Pike")).toBeVisible();

  await owner.reload();
  await owner.getByRole("button", { name: "Change Noah Pike" }).click();
  await owner.getByRole("button", { name: "Turn the account off" }).click();
  await expect(owner.getByText("noah.pike@example.com, account is off")).toBeVisible();
  await phone.reload();
  await expect(phone).toHaveURL(/\/sign-in$/);
  await office.reload();
  await expect(office.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(office.getByText("Noah Pike")).toHaveCount(0);
  await owner.setViewportSize(PHONE);
  expect(await fits(owner)).toBe(true);
  report("browser", "New technician through the website: added, link, own password, on the board, account off, signed out at once: passed");
});

test("a technician with booked jobs cannot be turned off", async ({ browser }) => {
  const owner = await openAs(browser, "olive.owner");
  await owner.goto("/people?branch=4");
  await owner.getByRole("button", { name: "Change Technician A4" }).click();
  await owner.getByRole("button", { name: "Turn the account off" }).click();
  await expect(owner.getByText(/still has \d+ jobs? booked or started/)).toBeVisible();
});

test("a phone call: new customer, new job, and an online account later", async ({ browser }) => {
  const office = await openAs(browser, "dispatcher.a2");
  await office.getByRole("searchbox").fill("Ida Reed");
  await office.getByRole("button", { name: "Find" }).click();
  await office.getByRole("main").getByRole("link", { name: "New customer" }).click();
  await office.getByRole("button", { name: "Save" }).click();
  for (const text of ["Enter the name.", "Enter a phone number.", "Enter the street and number.", "Enter the city."]) await expect(office.getByText(text)).toBeVisible();
  await office.getByLabel("Name").fill("Ida Reed");
  await office.getByLabel("Phone", { exact: true }).fill("(615) 555-0177");
  await office.getByLabel("Second phone").fill("615 555 0188");
  await office.getByLabel("Street and number").fill("5 Mill Road");
  await office.getByLabel("City").fill("Nashville, TN 37201");
  await office.getByRole("button", { name: "Save" }).click();
  await expect(office.getByRole("heading", { name: "Ida Reed" })).toBeVisible();
  await expect(office.getByText("No online account.")).toBeVisible();

  await office.getByRole("link", { name: "New job" }).click();
  await office.getByText("Blower motor").click();
  await office.getByLabel("What did the customer say?").fill("Hums and stops after a minute");
  await office.getByRole("button", { name: "Save job" }).click();
  await office.getByRole("link", { name: /J-\d+, Blower motor/ }).click();
  await expect(office.getByText("“Hums and stops after a minute”")).toBeVisible();
  await expect(office.getByText("(615) 555-0177 or 615 555 0188")).toBeVisible();
  await expect(office.getByRole("row", { name: /Request came in.*Dispatcher A2/ })).toBeVisible();
  await office.getByRole("link", { name: "Show on the board" }).click();
  await expect(office.getByText("Ida Reed").first()).toBeVisible();

  // However the number is typed, it is the one that was saved as (615) 555-0177.
  for (const typed of ["6155550177", "615.555.0177", "555 0177", "6155550188", "ida 0188"]) {
    await office.goto(`/search?q=${encodeURIComponent(typed)}`);
    await expect(office.getByRole("link", { name: "Ida Reed" }), typed).toBeVisible();
  }
  await office.getByRole("link", { name: "Ida Reed" }).click();
  await office.getByRole("button", { name: "Change" }).click();
  await office.getByLabel("Email").fill("customer.a2@example.com");
  await office.getByRole("button", { name: "Save" }).click();
  await expect(office.getByText("This address already has an account.")).toBeVisible();
  await office.getByLabel("Email").fill("ida.reed@example.com");
  await office.getByRole("button", { name: "Save" }).click();
  await office.getByRole("button", { name: "Make a sign-in link" }).click();
  const link = await office.getByLabel("Sign-in link for Ida Reed").inputValue();
  const phone = await (await browser.newContext({ viewport: PHONE })).newPage();
  await phone.goto(link);
  await phone.getByLabel("New password").fill("three brown teapots");
  await phone.getByRole("button", { name: "Save and sign in" }).click();
  await expect(phone.getByText("Blower motor")).toBeVisible();
  report("browser", "Phone call through the website: new customer, job on the board, online account with a link: passed");
});

test("a second number is kept if it is sent, stays if it is not, and goes if it is empty", async ({ browser, baseURL }) => {
  const admin = new pg.Client({ connectionString: adminUrl });
  await admin.connect();
  const one = async (sql: string, values: unknown[] = []) => (await admin.query(sql, values)).rows[0];
  const office = await openAs(browser, "dispatcher.a5");
  const customer = Number((await one("insert into customer (branch_id, name, phone, street, city) values (5, 'Rosa Klein', '270 555 0110', '3 Hill Street', 'Bowling Green') returning id")).id);
  const card = { name: "Rosa Klein", phone: "270 555 0111", street: "3 Hill Street", city: "Bowling Green", email: "" };
  for (const [sent, kept] of [["270 555 0122", "270 555 0122"], [undefined, "270 555 0122"], ["12", "270 555 0122"], ["", null]]) {
    await office.request.post(`/api/customers/${customer}`, { data: { ...card, secondPhone: sent }, headers: { Origin: baseURL! } });
    expect((await one("select (select number from customer_phone where customer_id = $1 and place = 2) as number", [customer])).number, `sent ${sent}`).toBe(kept);
  }
  await admin.end();
});

test("a customer without an online account: quote accepted on the phone, invoice paid by check", async ({ browser }) => {
  // Walter Hale has one job that waits and one that is finished.
  const admin = new pg.Client({ connectionString: adminUrl });
  await admin.connect();
  const one = async (sql: string, values: unknown[]) => (await admin.query(sql, values)).rows[0].id as string;
  const customer = await one("insert into customer (branch_id, name, phone, street, city) values (4, 'Walter Hale', '812 555 0144', '8 Bridge Street', 'Evansville') returning id", []);
  const newJob = () => one("insert into job (branch_id, customer_id, kind_id) values (4, $1, 4) returning id", [customer]);
  const waiting = await newJob();
  const finished = await newJob();
  await admin.query("insert into booking (branch_id, job_id, technician_id, starts_at, ends_at) select 4, $1, id, '2030-01-02 15:00Z', '2030-01-02 16:00Z' from technician where name = 'Technician C4'", [finished]);
  await admin.query("update job set status = 'started', started_at = now() where id = $1", [finished]);
  await admin.query("update job set status = 'finished', finished_at = now(), worked_minutes = 60, work_notes = 'Tightened the cover' where id = $1", [finished]);
  await admin.end();

  const office = await openAs(browser, "dispatcher.a4");
  await office.goto(`/jobs/${waiting}`);
  await office.getByRole("button", { name: "Make a quote" }).click();
  await office.getByRole("button", { name: "Save draft" }).click();
  await office.getByRole("button", { name: "Send to customer" }).click();
  await office.getByRole("button", { name: "Accepted on the phone" }).click();
  await expect(office.getByText("Quote 1, $107.00, on the phone")).toBeVisible();
  await expect(office.getByRole("button", { name: "Accepted on the phone" })).toHaveCount(0);

  await office.goto(`/jobs/${finished}`);
  await office.getByRole("button", { name: "Send to customer" }).click();
  await office.getByRole("button", { name: "Paid without a card" }).click();
  await office.getByRole("button", { name: "Save payment" }).click();
  await expect(office.getByText("Choose how it was paid.")).toBeVisible();
  await office.getByText("Check", { exact: true }).click();
  await office.getByLabel("On which day did it come in?").fill("2020-01-01");
  await office.getByRole("button", { name: "Save payment" }).click();
  await expect(office.getByText("Choose a day between the day it was sent and today.")).toBeVisible();
  await office.getByLabel("On which day did it come in?").fill(await office.getByLabel("On which day did it come in?").getAttribute("max") ?? "");
  await office.getByRole("button", { name: "Save payment" }).click();
  await expect(office.getByText(/^Paid .*, check$/)).toBeVisible();
  await office.getByRole("button", { name: "Not paid after all" }).click();
  await expect(office.getByText("Payment taken back, it was a mistake")).toBeVisible();
  await office.getByRole("button", { name: "Paid without a card" }).click();
  await office.getByText("Cash", { exact: true }).click();
  await office.setViewportSize(PHONE);
  expect(await fits(office)).toBe(true);
  await office.getByRole("button", { name: "Save payment" }).click();
  await expect(office.getByText(/^Paid .*, cash$/)).toBeVisible();
  report("browser", "Customer without an online account: quote accepted on the phone, invoice paid by check, taken back, paid in cash: passed");
});

test("the owner changes tax, prices and parts, and the changes are written down", async ({ browser }) => {
  const owner = await openAs(browser, "olive.owner");
  await owner.goto("/settings");
  const branch = owner.getByRole("form", { name: "Bowling Green" });
  await branch.getByLabel("Sales tax, %").fill("six");
  await branch.getByRole("button", { name: "Save Bowling Green" }).click();
  await expect(branch.getByText("Enter the tax in percent.")).toBeVisible();
  await branch.getByLabel("Sales tax, %").fill("8.875");
  await branch.getByLabel("Hour of work, $").fill("101.50");
  await branch.getByRole("button", { name: "Save Bowling Green" }).click();
  await expect(owner.getByText("Bowling Green, sales tax from 6 % to 8.875 %")).toBeVisible();
  await expect(owner.getByText("Bowling Green, hour of work from $98.00 to $101.50")).toBeVisible();

  const add = owner.getByRole("form", { name: "New part" });
  await add.getByLabel("Part").fill("Gas valve");
  await add.getByLabel("Price, $").fill("10");
  await add.getByRole("button", { name: "Add" }).click();
  await expect(add.getByText("This part is already on the list.")).toBeVisible();
  await add.getByLabel("Part").fill("Drain hose");
  await add.getByRole("button", { name: "Add" }).click();
  await expect(owner.getByText("Added the part Drain hose for $10.00")).toBeVisible();
  await owner.getByRole("button", { name: "Take off Contactor" }).click();
  await expect(owner.getByText("Contactor, not on the list any more")).toBeVisible();
  await owner.setViewportSize(PHONE);
  expect(await fits(owner)).toBe(true);

  // The quote editor offers what is on the list now, with the tax of today.
  const office = await openAs(browser, "dispatcher.a5");
  await office.goto("/search?q=Customer A5");
  await office.getByRole("row", { name: /Waiting to be booked/ }).first().getByRole("link").click();
  await office.getByRole("button", { name: "Make a quote" }).click();
  await expect(office.getByText("Tax, 8.875 %")).toBeVisible();
  await office.getByRole("button", { name: "Add part" }).click();
  const list = await office.getByLabel("Part").last().locator("option").allTextContents();
  expect(list).toContain("Drain hose");
  expect(list).not.toContain("Contactor");
  await office.getByLabel("Part").last().selectOption("Drain hose");
  await office.getByRole("button", { name: "Save draft" }).click();
  await expect(office.getByRole("button", { name: "Send to customer" })).toBeVisible();

  // The owner changes the tax again. The draft was made with 8.875 % and keeps it, also in the editor.
  await owner.setViewportSize(DESK);
  await branch.getByLabel("Sales tax, %").fill("6");
  await branch.getByRole("button", { name: "Save Bowling Green" }).click();
  await expect(owner.getByText("Bowling Green, sales tax from 8.875 % to 6 %")).toBeVisible();
  await office.reload();
  await office.getByRole("button", { name: "Change" }).click();
  await expect(office.getByText("Tax, 8.875 %")).toBeVisible();
  report("browser", "Tax, price of an hour and parts changed by the owner, seen in the next quote: passed");
});

test("everyone can change their own password", async ({ browser }) => {
  const window = await openAs(browser, "customer.b4", PHONE);
  const other = await openAs(browser, "customer.b4");
  await window.getByRole("link", { name: "Customer B4" }).click();
  await window.getByLabel("Password now").fill("not my password");
  await window.getByLabel("New password").fill("three green apples");
  await window.getByRole("button", { name: "Save new password" }).click();
  await expect(window.getByText("This is not the password you have now.")).toBeVisible();
  await window.getByLabel("Password now").fill(password);
  await window.getByLabel("New password").fill("q1w2e3r4t5y6");
  await window.getByRole("button", { name: "Save new password" }).click();
  await expect(window.getByText("Many people use this password")).toBeVisible();
  await window.getByLabel("New password").fill("three green apples");
  await window.getByRole("button", { name: "Save new password" }).click();
  await expect(window.getByText("Your new password is saved.")).toBeVisible();
  await other.reload();
  await expect(other).toHaveURL(/\/sign-in$/);
});
