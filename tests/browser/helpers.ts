import { expect, type Browser, type Page } from "@playwright/test";

const secret = process.env.TEST_SECRET!;
export const password = secret;
export const adminUrl = `postgres://fsp_admin:${secret}@127.0.0.1:5448/browser_test`;
export const webUrl = `postgres://fsp_web:${secret}@127.0.0.1:5448/browser_test`;

export const STAND_IN = "http://127.0.0.1:3211";
/** The same website a second time, set up as it is on a real address with https. */
export const STRICT = "http://127.0.0.1:3212";

export const PHONE = { width: 360, height: 740 };
export const DESK = { width: 1366, height: 800 };

/** A window of its own, signed in as this person. */
export async function openAs(browser: Browser, name: string, viewport = DESK): Promise<Page> {
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(`${name}@example.com`);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
  return page;
}
