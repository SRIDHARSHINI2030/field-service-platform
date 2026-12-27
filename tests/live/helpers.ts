import { expect, type Browser } from "@playwright/test";

export const OWNER = "postgres://neondb_owner:only-for-tests-of-the-demo@127.0.0.1:5458/neondb";

/** A window of its own, in which a visitor has pressed the button of this role. */
export async function openAs(browser: Browser, role: string, viewport = { width: 1366, height: 800 }) {
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  await page.goto("/");
  await page.getByRole("button", { name: role }).click();
  await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
  return page;
}
