// The owner's overview shows what stands in the database, on a desk and on a phone.

import { expect, test } from "@playwright/test";
import pg from "pg";
import { showDollars, showMoney } from "../../src/lib/show.ts";
import { report } from "../report.ts";
import { adminUrl, openAs, PHONE } from "./helpers.ts";

test("the owner sees all branches right after signing in", async ({ browser }) => {
  const owner = await openAs(browser, "olive.owner");
  await expect(owner.getByRole("heading", { name: "All five branches" })).toBeVisible();
  const money = owner.getByRole("region", { name: "Money, by branch" });
  const admin = new pg.Client({ connectionString: adminUrl });
  await admin.connect();
  const { rows } = await admin.query<{ name: string; billed: number; unpaid: number }>(
    `select b.name,
            (select coalesce(sum(total_cents), 0)::int from invoice where branch_id = b.id and status in ('sent', 'paid')
              and date_trunc('month', sent_at at time zone b.time_zone) = date_trunc('month', now() at time zone 'America/Kentucky/Louisville')) as billed,
            (select coalesce(sum(total_cents), 0)::int from invoice where branch_id = b.id and status = 'sent') as unpaid
     from branch b order by b.id`);
  await admin.end();
  expect(rows).toHaveLength(5);
  for (const { name, billed, unpaid } of rows) {
    const row = money.getByRole("row", { name: new RegExp(`^${name}`) });
    await expect(row.getByRole("cell").nth(0)).toContainText(showMoney(billed));
    await expect(row.getByRole("cell").nth(1).getByRole("link")).toHaveText(showMoney(unpaid));
  }
  const all = rows.reduce((sum, row) => sum + row.billed, 0);
  expect(all).toBeGreaterThan(0);
  await expect(owner.getByRole("listitem").filter({ hasText: /billed in/ })).toContainText(showDollars(all));
  report("browser", `Owner's overview: ${rows.length} branches, billed and not paid as in the database, ${showMoney(all)} billed`);

  await owner.getByRole("link", { name: "Month before" }).click();
  await expect(owner.getByRole("link", { name: "Next month" })).toBeVisible();
  await owner.getByRole("link", { name: "Next month" }).click();
  await expect(owner.getByRole("link", { name: "Next month" })).toHaveCount(0);
  await money.getByRole("row", { name: /^Nashville/ }).getByRole("link").click();
  await expect(owner.getByRole("heading", { name: "Invoices, Nashville" })).toBeVisible();
  await owner.goto("/overview?month=2026-13");
  await expect(owner.getByRole("heading", { name: "All five branches" })).toBeVisible();
});

test("a job that nobody has started shows up as late, also on a phone", async ({ browser }) => {
  const admin = new pg.Client({ connectionString: adminUrl });
  await admin.connect();
  // The job that was booked for yesterday, for technician B in Lexington.
  const { rows } = await admin.query("select j.number from job j join booking b on b.job_id = j.id join technician t on t.id = b.technician_id where t.name = 'Technician B3' and j.status = 'booked' order by b.starts_at limit 1");
  await admin.end();
  const owner = await openAs(browser, "olive.owner", PHONE);
  const late = owner.getByRole("region", { name: /^Late now/ });
  await expect(late.getByRole("listitem").filter({ hasText: `J-${rows[0].number}` }).filter({ hasText: "Lexington, Technician B3" })).toBeVisible();
  expect(await owner.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  await late.getByRole("listitem").filter({ hasText: "Technician B3" }).getByRole("link").click();
  await expect(owner.getByRole("heading", { name: new RegExp(`^J-${rows[0].number}`) })).toBeVisible();
});
