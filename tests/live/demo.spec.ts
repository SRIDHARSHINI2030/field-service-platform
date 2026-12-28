// What a visitor of the live demo can do, and what not.

import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { openAs } from "./helpers.ts";

const PHONE = { width: 360, height: 740 };
const notice = /Demo with a made-up company/;

test("every role opens its own page, and the notice is on all of them", async ({ browser }) => {
  for (const [role, path] of [["Dispatcher, Louisville", "/board"], ["Dispatcher, Nashville", "/board"], ["Technician", "/day"], ["Customer", "/visits"], ["Owner", "/overview"]] as const) {
    const page = await openAs(browser, role);
    await expect(page).toHaveURL(path);
    await expect(page.getByText(notice)).toBeVisible();
    await page.context().close();
  }
});

test("the first page is usable on a phone and without a mouse", async ({ browser }) => {
  const page = await (await browser.newContext({ viewport: PHONE })).newPage();
  await page.goto("/");
  await expect(page.getByText(notice)).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(PHONE.width);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Dispatcher, Louisville" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL("/board");
});

test("somebody who gets the address sent sees what it is", async ({ page, request }) => {
  await page.goto("/");
  await expect(page).toHaveTitle("Live demo: Field Service Platform");
  await expect(page.locator('meta[name="description"]')).toHaveAttribute("content", /no account needed/);
  const picture = await page.locator('meta[property="og:image"]').getAttribute("content");
  const answer = await request.get(new URL(picture!).pathname);
  expect(answer.status()).toBe(200);
  expect(answer.headers()["content-type"]).toBe("image/png");
});

test("the customer pays an invoice on the page of the stand-in", async ({ browser }) => {
  const page = await openAs(browser, "Customer", PHONE);
  await page.getByRole("link", { name: /^Invoice/ }).and(page.locator("li", { hasText: "to pay by" }).getByRole("link")).first().click();
  await page.getByRole("button", { name: /^Pay .* by card$/ }).click();
  await expect(page).toHaveURL(/^http:\/\/127\.0\.0\.1:3230\/card\//);
  await expect(page.getByText("There is no card and no money here.")).toBeVisible();
  await page.getByRole("button", { name: /with a test card$/ }).click();
  await expect(page).toHaveURL(/\/invoices\/\d+/);
  await expect(async () => {
    await page.reload();
    await expect(page.getByText(/^Paid/).first()).toBeVisible({ timeout: 1000 });
  }).toPass();
});

test("no visitor can lock the others out", async ({ browser }) => {
  const owner = await openAs(browser, "Owner");
  const office = await openAs(browser, "Dispatcher, Louisville");
  const post = async (page: typeof owner, path: string, body: object = {}) =>
    page.evaluate(async ([to, what]) => (await fetch(to, { method: "POST", headers: { "Content-Type": "application/json" }, body: what })).status, [path, JSON.stringify(body)] as const);

  await owner.goto("/account");
  await expect(owner.getByText("This is switched off in the demo")).toBeVisible();
  await expect(owner.getByLabel(/password/i)).toHaveCount(0);
  expect(await post(owner, "/api/account", { current: "something", password: "a password for all the others" })).toBe(403);
  for (const person of [1, 2, 6, 20]) {
    expect(await post(owner, `/api/people/${person}/off`)).toBe(403);
    expect(await post(owner, `/api/people/${person}/on`)).toBe(403);
    expect(await post(owner, `/api/people/${person}/link`)).toBe(403);
    expect(await post(owner, `/api/people/${person}`, { name: "Somebody Else", email: "else@example.com" })).toBe(403);
  }

  // The same through the page of the customer with an account.
  await office.goto("/invoices");
  const customer = await openAs(browser, "Customer");
  const name = await customer.locator("header").getByRole("link", { name: /^(?!Tamberwick)/ }).first().innerText();
  await office.goto(`/search?q=${encodeURIComponent(name)}`);
  const links = await office.locator('main a[href^="/customers/"]').evaluateAll((all) => [...new Set(all.map((a) => a.getAttribute("href")!.match(/^\/customers\/\d+/)![0]))]);
  expect(links.length).toBeGreaterThan(0);
  const answers = [];
  for (const link of links) {
    answers.push(await post(office, `/api${link}/link`));
    answers.push(await post(office, `/api${link}`, { name, phone: "502-555-0100", street: "1 Test Street", city: "Louisville", email: "taken.over@example.com" }));
  }
  expect(answers).toContain(403);

  // All doors still open.
  for (const role of ["Owner", "Customer", "Technician"]) await openAs(browser, role);
});

test("a visitor can still add a person", async ({ browser }) => {
  const owner = await openAs(browser, "Owner");
  const answer = await owner.evaluate(async () => {
    const response = await fetch("/api/people", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ role: "dispatcher", branchId: 1, name: "Trial Person", email: "trial@example.com" }) });
    return { status: response.status, body: (await response.json()) as { link?: string } };
  });
  expect(answer.status).toBe(200);
  expect(answer.body.link).toMatch(/^http:\/\/127\.0\.0\.1:3230\/start#/);
});
