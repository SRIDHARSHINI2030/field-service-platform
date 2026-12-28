// The website as a stranger on the internet would try it.

import { readdirSync, readFileSync } from "node:fs";
import { expect, request, test } from "@playwright/test";
import pg from "pg";
import { PERMISSIONS } from "../../src/server/permissions.ts";
import { report } from "../report.ts";
import { adminUrl, DESK, openAs, password, STRICT } from "./helpers.ts";

const email = "dispatcher.b1@example.com";
/** Somebody at another network address, as the proxy in front of the website would write it. */
const from = (baseURL: string, address: string) => request.newContext({ baseURL, extraHTTPHeaders: { Origin: baseURL, "X-Forwarded-For": address } });

test("60 wrong passwords at once: 5 are looked at, and the person can still sign in from elsewhere", async ({ baseURL }) => {
  const stranger = await from(baseURL!, "203.0.113.9");
  const answers = await Promise.all(Array.from({ length: 60 }, () => stranger.post("/api/sign-in", { data: { email, password: "a wrong password" } })));
  const count = (status: number) => answers.filter((answer) => answer.status() === status).length;
  expect([count(400), count(429)]).toEqual([5, 55]);
  const now = await stranger.post("/api/sign-in", { data: { email, password } });
  expect(now.status()).toBe(429);
  expect((await now.json()).message).toMatch(/^Too many wrong passwords\. Please wait 1[45] minutes/);
  // What the visitor writes into the header stands before the proxy's own entry and does not help.
  const liar = await request.newContext({ baseURL: baseURL!, extraHTTPHeaders: { Origin: baseURL!, "X-Forwarded-For": "192.0.2.55, 203.0.113.9" } });
  expect((await liar.post("/api/sign-in", { data: { email, password } })).status()).toBe(429);
  expect((await (await from(baseURL!, "203.0.113.10")).post("/api/sign-in", { data: { email, password } })).status()).toBe(200);
  report("browser", `60 wrong passwords at once through the website: ${count(400)} looked at, ${count(429)} told to wait. The same person signs in from another address: yes`);
});

test("an unknown address, a wrong password and an account without one get the same answer", async ({ baseURL }) => {
  const admin = new pg.Client({ connectionString: adminUrl });
  await admin.connect();
  await admin.query("insert into app_user (branch_id, role, name, email) values (3, 'dispatcher', 'No Password', 'no.password@example.com')");
  await admin.end();
  const said = new Set<string>();
  for (const [i, who] of ["nobody@example.com", "no.password@example.com", "dispatcher.a3@example.com"].entries()) {
    const answer = await (await from(baseURL!, `203.0.113.${20 + i}`)).post("/api/sign-in", { data: { email: who, password: "a wrong password" } });
    said.add(`${answer.status()} ${await answer.text()}`);
  }
  expect([...said]).toHaveLength(1);
});

test("very long texts are cut off", async ({ baseURL }) => {
  const visitor = await from(baseURL!, "203.0.113.40");
  expect((await visitor.post("/api/sign-in", { data: { email, password: "x".repeat(150_000) } })).status()).toBe(413);
  expect((await visitor.post("/api/card-messages", { data: Buffer.alloc(5_000_000, "x") })).status()).toBe(413);
  expect((await visitor.post("/api/card-messages", { data: Buffer.alloc(400_000, "x") })).status()).toBe(400);
});

test("every page and route tells the browser the same rules, and opens itself to no other website", async ({ baseURL }) => {
  const visitor = await request.newContext({ baseURL: baseURL!, extraHTTPHeaders: { Origin: "https://example.org" } });
  let checked = 0;
  for (const route of Object.keys(PERMISSIONS)) {
    const [method, address] = route.split(" ") as [string, string];
    const url = address.replace("[id]", "1");
    const answer = method === "POST" ? await visitor.post(url, { data: {} }) : await visitor.get(url, { maxRedirects: 0 });
    const headers = answer.headers();
    expect(headers["content-security-policy"], route).toContain("frame-ancestors 'none'");
    expect(headers["content-security-policy"], route).toContain("object-src 'none'");
    expect(headers["strict-transport-security"], route).toBe("max-age=63072000");
    expect(headers["x-content-type-options"], route).toBe("nosniff");
    expect(headers["access-control-allow-origin"], route).toBeUndefined();
    expect(headers["x-powered-by"], route).toBeUndefined();
    if (method === "POST") expect(answer.status(), route).toBe(address === "/api/card-messages" ? 400 : 403);
    checked += 1;
  }
  for (const file of ["/.git/config", "/.env", "/.env.example", "/package.json", "/db/001_tables.sql", "/assets/common-passwords.txt", "/_next/../.env"]) expect((await visitor.get(file)).status(), file).toBe(404);
  report("browser", `Rules for the browser on ${checked} pages and routes: complete. Requests from another website: all refused`);
});

test("signing in gives a new key each time, ends the old one, and the key is out of reach for scripts", async ({ browser, baseURL }) => {
  const page = await openAs(browser, "customer.a3");
  const key = async () => (await page.context().cookies()).find((cookie) => cookie.name.endsWith("fsp_session"))!;
  const first = await key();
  expect(first).toMatchObject({ httpOnly: true, sameSite: "Lax", path: "/" });
  expect(await page.evaluate(() => document.cookie)).toBe("");
  await page.context().request.post("/api/sign-in", { data: { email: "customer.a3@example.com", password }, headers: { Origin: baseURL! } });
  const second = await key();
  expect(second.value).not.toBe(first.value);
  const thief = await request.newContext({ baseURL: baseURL!, extraHTTPHeaders: { Cookie: `fsp_session=${first.value}` } });
  expect((await thief.get("/visits", { maxRedirects: 0 })).status()).toBe(307);
  await page.reload();
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/sign-in$/);
  const late = await request.newContext({ baseURL: baseURL!, extraHTTPHeaders: { Cookie: `fsp_session=${second.value}` } });
  expect((await late.get("/visits", { maxRedirects: 0 })).status()).toBe(307);
});

test("on a real address the cookie only travels over https and belongs to this website alone", async () => {
  const visitor = await from(STRICT, "203.0.113.50");
  const answer = await visitor.post("/api/sign-in", { data: { email: "customer.a5@example.com", password } });
  expect(answer.status()).toBe(200);
  expect(answer.headers()["set-cookie"]).toMatch(/^__Host-fsp_session=[\w-]{43}; Path=\/; .*Max-Age=43200; Secure; HttpOnly; SameSite=lax$/i);
  expect((await visitor.get("/sign-in")).headers()["content-type"]).toBe("text/html; charset=utf-8");
});

test("after signing out nothing is left on the screen, also with the back button and in a second window", async ({ browser }) => {
  const page = await openAs(browser, "customer.b3");
  await page.goto("/visits/new");
  await expect(page.getByText("31 Main Street")).toBeVisible();
  const second = await page.context().newPage();
  await second.goto("/visits/new");
  await expect(second.getByText("31 Main Street")).toBeVisible();
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/sign-in$/);
  await expect(second).toHaveURL(/\/sign-in$/);
  await page.goBack();
  await expect(page).toHaveURL(/\/sign-in$/);
  await expect(page.getByText("31 Main Street")).toHaveCount(0);
});

test("a page leaves the screen when the session has run out", async ({ browser }) => {
  const page = await openAs(browser, "customer.b5");
  const admin = new pg.Client({ connectionString: adminUrl });
  await admin.connect();
  await admin.query("update session s set expires_at = now() + interval '3 seconds' from app_user u where u.id = s.user_id and u.email = 'customer.b5@example.com'");
  await admin.end();
  await page.goto("/visits/new");
  await expect(page.getByText("51 Main Street")).toBeVisible();
  await expect(page).toHaveURL(/\/sign-in$/, { timeout: 8_000 });
});

test("text that looks like a program is shown as text, everywhere it appears", async ({ browser }) => {
  const evil = `<img src=x onerror="window.broken=1"><script>window.broken=1</script>`;
  const office = await openAs(browser, "dispatcher.a1", DESK);
  await office.goto("/customers/new");
  await office.getByLabel("Name").fill(evil);
  await office.getByLabel("Phone", { exact: true }).fill("502 555 0166");
  await office.getByLabel("Street and number").fill(`javascript:window.broken=1`);
  await office.getByLabel("City").fill(evil);
  await office.getByRole("button", { name: "Save" }).click();
  await expect(office.getByRole("heading", { name: "<img src=x" })).toBeVisible();
  await office.getByRole("link", { name: "New job" }).click();
  await office.getByText("No heat").click();
  await office.getByLabel("What did the customer say?").fill(evil);
  await office.getByRole("button", { name: "Save job" }).click();
  await office.getByRole("link", { name: /J-\d+, No heat/ }).click();
  await expect(office.getByText(`“${evil}”`)).toBeVisible();
  const places = [office.url(), "/board", `/search?q=${encodeURIComponent(evil.slice(0, 40))}`, "/search?q=onerror"];
  for (const place of places) {
    await office.goto(place);
    await expect(office.getByRole("heading", { level: 1 })).toBeVisible();
    expect(await office.evaluate(() => (window as { broken?: number }).broken), place).toBeUndefined();
  }
  report("browser", `Text that looks like a program, in 4 boxes and on ${places.length + 1} pages: shown as text, never run`);
});

test("no secret is in what the browser gets", async () => {
  const found: string[] = [];
  for (const file of readdirSync(".next/static", { recursive: true, encoding: "utf8" })) {
    if (!/\.(js|css|json|txt|html)$/.test(file)) continue;
    const text = readFileSync(`.next/static/${file}`, "utf8");
    if (/sk_test|STRIPE_|DATABASE_|postgres:\/\/|scrypt\$/.test(text)) found.push(file);
  }
  expect(found).toEqual([]);
});
