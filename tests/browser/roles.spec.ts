// Every kind of user on every page and every route.

import { readdirSync, readFileSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { expect, request, test, type APIRequestContext, type Page } from "@playwright/test";
import pg from "pg";
import { mayUse, PERMISSIONS, type Route, type Who } from "../../src/server/permissions.ts";
import { report } from "../report.ts";
import { adminUrl, openAs, password, PHONE } from "./helpers.ts";

const ACCOUNT: Record<Exclude<Who, "visitor">, string> = { owner: "olive.owner", dispatcher: "dispatcher.b2", technician: "technician.a2", customer: "customer.a2" };
const EVERYONE = ["visitor", ...Object.keys(ACCOUNT)] as Who[];
const ids: Record<string, number> = {};
const papers = { own: { quotes: 0, invoices: 0 }, other: { quotes: 0, invoices: 0 } };
const people = {} as Record<Who, APIRequestContext>;

const signIn = async (baseURL: string, who: Who) => {
  const person = await request.newContext({ baseURL, extraHTTPHeaders: { Origin: baseURL } });
  if (who !== "visitor") {
    expect((await person.post("/api/sign-in", { data: { email: `${ACCOUNT[who]}@example.com`, password } })).ok()).toBe(true);
  }
  return person;
};

test.beforeAll(async ({ baseURL }) => {
  const admin = new pg.Client({ connectionString: adminUrl });
  await admin.connect();
  const find = async (branch: number) =>
    Number((await admin.query("select b.job_id from booking b join technician t on t.id = b.technician_id where t.name = $1 order by b.job_id limit 1", [`Technician A${branch}`])).rows[0].job_id);
  ids.own = await find(2);
  ids.other = await find(3);
  // The requests below really cancel this one, so it is not the job that other tests look at.
  ids.spare = Number((await admin.query("select id from job where branch_id = 2 and status = 'requested' order by id limit 1")).rows[0].id);
  // The quote that was sent to customer A of the branch, and the invoice they have paid.
  for (const [whose, branch] of [["own", 2], ["other", 3]] as const) {
    papers[whose].quotes = Number((await admin.query("select id from quote where branch_id = $1 and status = 'sent' order by id limit 1", [branch])).rows[0].id);
    papers[whose].invoices = Number((await admin.query("select id from invoice where branch_id = $1 and status = 'paid' order by id limit 1", [branch])).rows[0].id);
  }
  // The requests below really turn this account off and on again.
  ids.person = Number((await admin.query("select id from app_user where email = 'dispatcher.b5@example.com'")).rows[0].id);
  ids.customer = Number((await admin.query("select id from customer where name = 'Customer B2'")).rows[0].id);
  ids.otherCustomer = Number((await admin.query("select id from customer where name = 'Customer B3'")).rows[0].id);
  await admin.end();
  for (const who of EVERYONE) people[who] = await signIn(baseURL!, who);
});

/** The pages and routes that really exist, read from the files. */
function routesInCode() {
  const found: string[] = [];
  for (const file of readdirSync("src/app", { recursive: true, encoding: "utf8" }).map((name) => name.replaceAll("\\", "/"))) {
    const address = `/${file.replace(/\/?(page|route)\.tsx?$/, "")}`;
    if (/(^|\/)page\.tsx$/.test(file)) found.push(`PAGE ${address}`);
    if (/(^|\/)route\.ts$/.test(file)) {
      for (const [, method] of readFileSync(`src/app/${file}`, "utf8").matchAll(/export const (GET|POST|PUT|PATCH|DELETE)\b/g)) found.push(`${method} ${address}`);
    }
  }
  return found.sort();
}

test("the permission list names every page and route, and nothing else", () => {
  expect(routesInCode()).toEqual(Object.keys(PERMISSIONS).sort());
});

test("five kinds of user on every page and route", async ({ baseURL }) => {
  let checked = 0;
  const wrong: string[] = [];
  for (const route of Object.keys(PERMISSIONS) as Route[]) {
    const [method, address] = route.split(" ") as [string, string];
    for (const who of EVERYONE) {
      // Signing out ends the session, so it gets one of its own.
      const person = address === "/api/sign-out" ? await signIn(baseURL!, who) : people[who];
      const paper = /\/(quotes|invoices)\/\[id\]/.exec(address)?.[1] as "quotes" | "invoices" | undefined;
      const id = paper ? papers.own[paper] : address.includes("/people/") ? ids.person : address.includes("/customers/") ? ids.customer : address.includes("/settings/") ? 1 : method === "POST" ? ids.spare : ids.own;
      const url = address.replace("[id]", String(id));
      const answer = method === "POST" ? await person.post(url, { data: {} }) : await person.get(url, { maxRedirects: 0 });
      const status = answer.status();
      const allowed = mayUse(who, route);
      const toSignIn = status === 307 && answer.headers().location === "/sign-in";
      let ok: boolean;
      if (address === "/") ok = status === 307 && toSignIn === (who === "visitor");
      else if (address === "/start") ok = status === 200;
      else if (address === "/sign-in") ok = who === "visitor" ? status === 200 : status === 307;
      else if (method === "PAGE") ok = allowed ? status === 200 : who === "visitor" ? toSignIn : status === 404;
      // Nobody gets anything from this one without a signature.
      else if (address === "/api/card-messages") ok = status === 400;
      // An allowed request may still be turned down for what is in it, here an empty form.
      else ok = allowed ? [200, 400, 409].includes(status) : status === (who === "visitor" ? 401 : 403);
      checked += 1;
      if (!ok) wrong.push(`${who} ${route}: ${status}`);
    }
  }
  report("browser", `Role and route combinations checked ${checked}, wrong ${wrong.length}`);
  expect(wrong).toEqual([]);
});

test("a job of another branch does not exist for them", async () => {
  expect((await people.dispatcher.get(`/jobs/${ids.other}`)).status()).toBe(404);
  expect((await people.technician.get(`/day/${ids.other}`)).status()).toBe(404);
  expect((await people.technician.post(`/api/jobs/${ids.other}/start`, { data: {} })).status()).toBe(409);
  for (const address of [`/customers/${ids.otherCustomer}`, `/customers/${ids.otherCustomer}/new-job`]) expect((await people.dispatcher.get(address)).status(), address).toBe(404);
  const call = { kindId: 1, details: "", wantedOn: "2031-01-01", wantedPart: "any", requestKey: crypto.randomUUID() };
  const card = { name: "Changed", phone: "502 555 0100", street: "1 Main Street", city: "Testville", email: "" };
  expect((await people.dispatcher.post(`/api/customers/${ids.otherCustomer}/jobs`, { data: call })).status()).toBe(404);
  expect((await people.dispatcher.post(`/api/customers/${ids.otherCustomer}/link`, { data: {} })).status()).toBe(404);
  expect((await people.dispatcher.post(`/api/customers/${ids.otherCustomer}`, { data: card })).status()).toBe(404);
  for (const step of ["take-back", "cancel", "reopen"]) {
    expect((await people.dispatcher.post(`/api/jobs/${ids.other}/${step}`, { data: {} })).status(), step).toBe(409);
  }
  const move = { technicianId: 1, day: "2031-01-01", time: "10:00", version: 1 };
  expect((await people.dispatcher.post(`/api/jobs/${ids.other}/move`, { data: move })).status()).toBe(404);
  expect(await (await people.dispatcher.get("/search?q=Customer")).text()).not.toContain("Customer A3");
  expect(await (await people.owner.get("/search?q=Customer")).text()).toContain("Customer A3");
  expect((await people.dispatcher.get("/api/board?branch=3")).status()).toBe(404);
  expect((await people.owner.get("/api/board?branch=3")).status()).toBe(200);
  for (const kind of ["quotes", "invoices"] as const) {
    const [own, other] = [papers.own[kind], papers.other[kind]];
    for (const who of ["owner", "dispatcher", "customer"] as const) {
      const file = await people[who].get(`/api/${kind}/${own}/pdf`);
      expect([file.status(), file.headers()["content-type"], (await file.body()).subarray(0, 5).toString()], `${who} ${kind}`).toEqual([200, "application/pdf", "%PDF-"]);
      expect((await people[who].get(`/api/${kind}/${other}/pdf`)).status(), `${who} other ${kind}`).toBe(who === "owner" ? 200 : 404);
    }
    expect((await people.customer.get(`/${kind}/${other}`)).status()).toBe(404);
  }
  const line = { kind: "other", partId: null, what: "Free", units: 1, price: 0 };
  for (const [who, route, data] of [
    ["dispatcher", `jobs/${ids.other}/quote`, { seen: null, note: "", lines: [line] }], ["dispatcher", `quotes/${papers.other.quotes}/send`, { seen: 0 }], ["dispatcher", `quotes/${papers.other.quotes}/drop`, { seen: 0 }],
    ["dispatcher", `invoices/${papers.other.invoices}/lines`, { seen: 0, lines: [line] }], ["dispatcher", `invoices/${papers.other.invoices}/send`, { seen: 0 }], ["dispatcher", `invoices/${papers.other.invoices}/replace`, {}],
    ["customer", `quotes/${papers.other.quotes}/answer`, { accept: true }],
  ] as const) {
    expect((await people[who].post(`/api/${route}`, { data })).status(), route).toBe(409);
  }
  expect((await people.customer.post(`/api/invoices/${papers.other.invoices}/pay`, { data: {} })).status()).toBe(404);
  const booking = { jobId: ids.other, technicianId: 1, day: "2031-01-01", time: "10:00" };
  expect((await people.dispatcher.post("/api/bookings", { data: booking })).status()).toBe(404);
});

test("a request from another website is refused", async () => {
  const answer = await people.customer.post("/api/visits", { data: {}, headers: { Origin: "https://example.org" } });
  expect(answer.status()).toBe(403);
});

test("bad addresses and bad input get a clear answer, never a crash", async () => {
  for (const address of ["/jobs/abc", "/jobs/0", "/jobs/99999999999999999999", "/jobs/1%27--"]) {
    expect((await people.dispatcher.get(address)).status(), address).toBe(404);
  }
  expect((await people.dispatcher.get("/board?day=2026-02-31&branch=-1")).status()).toBe(200);
  expect((await people.dispatcher.get("/api/board?day=tomorrow")).status()).toBe(400);
  const text = await people.customer.post("/api/visits", { data: "not a form", headers: { "Content-Type": "application/json" } });
  expect(text.status()).toBe(400);
  const long = { kindId: 1, details: "x".repeat(1001), wantedOn: "2031-01-01", wantedPart: "any", requestKey: crypto.randomUUID() };
  expect(await (await people.customer.post("/api/visits", { data: long })).json()).toMatchObject({ fields: { details: ["Please keep it under 1,000 characters."] } });
  expect((await people.customer.post("/api/visits", { data: { ...long, details: "", wantedOn: "2020-01-01" } })).status()).toBe(400);
  expect((await people.customer.post("/api/visits", { data: { ...long, details: "", kindId: 9 } })).status()).toBe(400);
});

/** Goes through a page with the Tab key. Gives what was not reached, or was reached without a visible mark. */
async function walkWithTab(page: Page) {
  const stops = await page.evaluate(() => {
    const all = [...document.querySelectorAll<HTMLElement>("a[href], button:enabled, input:enabled, select:enabled, textarea:enabled, summary, [tabindex='0']")];
    // Of a group of round buttons, Tab stops at one. The arrow keys do the rest.
    const groups = new Set<string>();
    const wanted = all.filter((item) => {
      if (!item.checkVisibility({ visibilityProperty: true }) || (item instanceof HTMLInputElement && item.type === "hidden")) return false;
      if (!(item instanceof HTMLInputElement) || item.type !== "radio") return true;
      const first = !groups.has(item.name);
      groups.add(item.name);
      return first;
    });
    for (const item of wanted) item.dataset.wanted = item instanceof HTMLInputElement && item.type === "radio" ? item.name : "";
    (document.activeElement as HTMLElement | null)?.blur();
    return wanted.length;
  });
  // A box for a date takes four presses, and its last stop, the small calendar, has a mark of its own.
  let left = stops;
  for (let i = 0; i < stops * 4 + 5 && left > 0; i++) {
    await page.keyboard.press("Tab");
    left = await page.evaluate(() => {
      const item = document.activeElement as HTMLElement;
      const marked = [item, item.closest("label")].some((part) => part && getComputedStyle(part).outlineStyle !== "none" && parseFloat(getComputedStyle(part).outlineWidth) >= 2);
      const stop = item instanceof HTMLInputElement && item.type === "radio" ? document.querySelector<HTMLElement>(`[data-wanted="${item.name}"]`) : item;
      if (stop && stop.dataset.reached !== "yes") stop.dataset.reached = marked ? "yes" : "without a mark";
      return [...document.querySelectorAll<HTMLElement>("[data-wanted]")].filter((one) => one.dataset.reached !== "yes").length;
    });
  }
  return page.evaluate(() => [...document.querySelectorAll<HTMLElement>("[data-wanted]")].filter((item) => item.dataset.reached !== "yes").map((item) => `${item.dataset.reached ?? "not reached"}: ${item.outerHTML.slice(0, 100)}`));
}

test("no page has an accessibility fault that a machine can find", async ({ browser }) => {
  let pages = 0;
  const found: string[] = [];
  const byKeyboard: string[] = [];
  const tooWide: string[] = [];
  const check = async (page: Page, address: string) => {
    await page.goto(address);
    const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
    pages += 1;
    found.push(...violations.map((fault) => `${address}: ${fault.id}, ${fault.nodes[0]?.html}`));
    byKeyboard.push(...(await walkWithTab(page)).map((fault) => `${address}: ${fault}`));
    const size = page.viewportSize()!;
    await page.setViewportSize(PHONE);
    const width = await page.evaluate(() => document.documentElement.scrollWidth);
    if (width > PHONE.width) tooWide.push(`${address}: ${width}`);
    await page.setViewportSize(size);
  };
  const visitor = await (await browser.newContext({ viewport: PHONE })).newPage();
  await check(visitor, "/sign-in");
  await check(visitor, "/start");
  const office = await openAs(browser, ACCOUNT.dispatcher);
  await check(office, "/board");
  await check(office, `/jobs/${ids.own}`);
  await check(office, "/search?q=Customer");
  await check(office, "/invoices");
  await check(office, "/messages");
  await check(office, "/account");
  await check(office, "/customers/new");
  await check(office, `/customers/${ids.customer}`);
  await check(office, `/customers/${ids.customer}/new-job`);
  await check(office, "/nowhere");
  const owner = await openAs(browser, ACCOUNT.owner);
  await check(owner, "/overview");
  await check(owner, "/loans");
  await check(owner, "/people");
  await check(owner, "/settings");
  const technician = await openAs(browser, ACCOUNT.technician, PHONE);
  await check(technician, "/day");
  await check(technician, `/day/${ids.own}`);
  const customer = await openAs(browser, ACCOUNT.customer, PHONE);
  await check(customer, "/visits");
  await check(customer, "/visits/new");
  await check(customer, `/quotes/${papers.own.quotes}`);
  await check(customer, `/invoices/${papers.own.invoices}`);
  await office.goto(`/jobs/${ids.own}`);
  await office.getByRole("button", { name: /Make a quote|Make a new version|Change/ }).click();
  const editor = await new AxeBuilder({ page: office }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  pages += 1;
  found.push(...editor.violations.map((fault) => `quote editor: ${fault.id}, ${fault.nodes[0]?.html}`));
  report("browser", `Accessibility faults found by the automatic check on ${pages} pages: ${found.length}`);
  report("browser", `The same pages with the Tab key: ${byKeyboard.length} links, buttons or boxes that are not reached or not marked. At ${PHONE.width} points: ${tooWide.length} pages too wide`);
  expect(found).toEqual([]);
  expect(byKeyboard).toEqual([]);
  expect(tooWide).toEqual([]);
});
