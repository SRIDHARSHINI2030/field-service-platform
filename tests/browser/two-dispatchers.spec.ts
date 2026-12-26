// The same second, seen from two windows and through the website.

import { expect, request, test } from "@playwright/test";
import pg from "pg";
import { report } from "../report.ts";
import { adminUrl, openAs, password } from "./helpers.ts";

const ROUNDS = 200;

test("the second dispatcher is told at once and gets the next free times", async ({ browser }) => {
  const windows = await Promise.all([openAs(browser, "dispatcher.a3"), openAs(browser, "dispatcher.b3")]);
  for (const [i, page] of windows.entries()) {
    await page.getByRole("link", { name: "Next day" }).click();
    await page.getByRole("button", { name: /No heat/ }).nth(i).click();
    await page.getByLabel("Technician", { exact: true }).selectOption({ label: "Technician C3" });
    await page.getByLabel("Start").selectOption({ label: "10:00 AM" });
  }
  const pressed = Date.now();
  await Promise.all(windows.map((page) => page.getByRole("button", { name: "Book", exact: true }).click()));
  const refused = await Promise.any(windows.map(async (page) => {
    await page.getByRole("alert").filter({ hasText: "Not booked" }).waitFor();
    return page;
  }));
  const wait = Date.now() - pressed;
  const winner = windows.find((page) => page !== refused)!;
  await expect(winner.getByText(/is booked for Technician C3/)).toBeVisible();
  await expect(winner.getByRole("alert").filter({ hasText: "Not booked" })).toHaveCount(0);
  await expect(refused.getByText("Technician C3 is taken at 10:00 AM.")).toBeVisible();
  report("browser", `Two windows, same technician, same time: the second one was told after ${wait} ms`);
  expect(wait).toBeLessThan(1000);

  // No heat takes two hours, and the drive 30 minutes: free again at 12:30.
  await refused.getByRole("button", { name: /12:30 PM/ }).click();
  await expect(refused.getByText(/is booked for Technician C3, .* at 12:30 PM/)).toBeVisible();
});

test(`${ROUNDS} rounds of two requests at once through the website`, async ({ baseURL }) => {
  const admin = new pg.Client({ connectionString: adminUrl });
  await admin.connect();
  const jobs = await admin.query(
    "insert into job (branch_id, customer_id, kind_id) select 4, (select min(id) from customer where branch_id = 4), 1 from generate_series(1, $1) returning id",
    [ROUNDS * 2],
  );
  const technician = await admin.query("select id from technician where name = 'Technician C4'");
  const desks = await Promise.all(["a", "b"].map(async (letter) => {
    const desk = await request.newContext({ baseURL, extraHTTPHeaders: { Origin: baseURL! } });
    expect((await desk.post("/api/sign-in", { data: { email: `dispatcher.${letter}4@example.com`, password } })).ok()).toBe(true);
    return desk;
  }));

  const count: Record<number, number> = {};
  let slowest = 0;
  for (let round = 0; round < ROUNDS; round++) {
    const day = new Date(Date.UTC(2031, 0, 1 + round)).toISOString().slice(0, 10);
    const start = performance.now();
    const answers = await Promise.all(desks.map((desk, i) =>
      desk.post("/api/bookings", { data: { jobId: Number(jobs.rows[round * 2 + i].id), technicianId: Number(technician.rows[0].id), day, time: "09:00" } })));
    slowest = Math.max(slowest, performance.now() - start);
    for (const answer of answers) count[answer.status()] = (count[answer.status()] ?? 0) + 1;
  }
  const saved = await admin.query("select count(*)::int as n, count(distinct starts_at)::int as days from booking where technician_id = $1 and starts_at > '2030-12-31'", [technician.rows[0].id]);
  await admin.end();
  report("browser", `${ROUNDS} rounds of two requests at once through the website: booked ${count[200]}, refused ${count[409]}, slowest round ${slowest.toFixed(0)} ms`);
  expect(count).toEqual({ 200: ROUNDS, 409: ROUNDS });
  expect(saved.rows[0]).toEqual({ n: ROUNDS, days: ROUNDS });
  expect(slowest).toBeLessThan(1000);
});
