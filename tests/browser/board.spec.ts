// Booking, moving and canceling on the board: once with the mouse, once with the keyboard alone.

import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page } from "@playwright/test";
import pg from "pg";
import { report } from "../report.ts";
import { adminUrl, openAs, PHONE } from "./helpers.ts";

test.beforeAll(async () => {
  const admin = new pg.Client({ connectionString: adminUrl });
  await admin.connect();
  await admin.query("insert into job (branch_id, customer_id, kind_id) select branch_id, id, 1 from customer cross join generate_series(1, 4)");
  await admin.end();
});

/** Each test works on a day of its own. */
const dayAhead = (count: number) => new Date(Date.now() + count * 86_400_000).toISOString().slice(0, 10);
const booking = (page: Page, text: RegExp) => page.getByRole("button", { name: text });

/** Picks something up in its middle and lets it go at a time in a technician's row. */
async function drag(page: Page, item: Locator, technician: string, hour: number, minutes = 0) {
  await item.scrollIntoViewIfNeeded();
  const from = (await item.boundingBox())!;
  const row = page.locator("[data-technician]").nth(["Technician A5", "Technician B5", "Technician C5"].indexOf(technician));
  const to = (await row.boundingBox())!;
  // The rows run from 8 AM to 5 PM. A booking is held in its middle, so half its length is added.
  const x = to.x + ((hour - 8 + minutes / 120 + 0.02) / 9) * to.width;
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + from.width / 2 + 20, from.y + from.height / 2 + 5, { steps: 3 });
  await page.mouse.move(x, to.y + to.height / 2, { steps: 8 });
  await page.mouse.up();
}

test("with the mouse: book, move, meet a taken time, take back, cancel", async ({ browser }) => {
  const page = await openAs(browser, "dispatcher.a5");
  await page.goto(`/board?day=${dayAhead(20)}`);
  const cards = page.getByRole("region", { name: /To book/ }).getByRole("button");

  await drag(page, cards.first(), "Technician A5", 9);
  await expect(page.getByText(/J-\d+ is booked for Technician A5, .* at 9:00 AM\./)).toBeVisible();
  await drag(page, cards.first(), "Technician B5", 13);
  await expect(page.getByText(/is booked for Technician B5, .* at 1:00 PM\./)).toBeVisible();

  await drag(page, booking(page, /9:00 AM to 11:00 AM/), "Technician C5", 10, 120);
  await expect(page.getByText(/is moved to Technician C5, .* at 10:00 AM\./)).toBeVisible();
  await expect(booking(page, /10:00 AM to 12:00 PM, booked/)).toBeVisible();

  // On top of the other booking: refused, and it stays where it was.
  await drag(page, booking(page, /10:00 AM to 12:00 PM/), "Technician B5", 12, 120);
  await expect(page.getByText("Not moved. Technician B5 is taken at 12:00 PM.")).toBeVisible();
  await expect(booking(page, /10:00 AM to 12:00 PM, booked/)).toBeVisible();
  await page.getByRole("button", { name: "Move to 3:30 PM" }).or(page.getByRole("button", { name: /^Move to/ })).first().click();
  await expect(page.getByText(/is moved to Technician B5/)).toBeVisible();

  // Letting go outside the rows changes nothing.
  const other = booking(page, /1:00 PM to 3:00 PM, booked/);
  const box = (await other.boundingBox())!;
  await page.mouse.move(box.x + 10, box.y + 10);
  await page.mouse.down();
  await page.mouse.move(300, 20, { steps: 5 });
  await page.mouse.up();
  await expect(other).toBeVisible();

  await other.click();
  await page.getByRole("button", { name: "Back to “To book”" }).click();
  await expect(page.getByText(/is back in “To book”\./)).toBeVisible();
  await expect(other).toHaveCount(0);

  await cards.first().click();
  await page.getByRole("button", { name: "Cancel job" }).click();
  await page.getByRole("button", { name: "Yes, cancel it" }).click();
  const line = page.getByText(/J-\d+ is canceled\./);
  await expect(line).toBeVisible();

  // Canceled by mistake: find it by its number and open it again.
  const number = /J-(\d+)/.exec(await line.innerText())![1]!;
  await page.getByRole("searchbox", { name: "Find a job or customer" }).fill(`J-${number}`);
  await page.keyboard.press("Enter");
  await page.getByRole("link", { name: new RegExp(`J-${number}`) }).click();
  await page.getByRole("button", { name: "Put back in “To book”" }).click();
  await expect(page.getByText("Waiting to be booked")).toBeVisible();
  await page.getByRole("link", { name: "Show on the board" }).click();
  await expect(page.getByText(new RegExp(`^J-${number}`)).first()).toBeVisible();
  report("browser", "Book, move, take back, cancel and open again with the mouse: passed");
});

test("with the keyboard alone: book, move, cancel", async ({ browser }) => {
  const page = await openAs(browser, "dispatcher.b4");
  await page.goto(`/board?day=${dayAhead(21)}`);
  const pressed: string[] = [];
  const press = async (key: string) => { pressed.push(key); await page.keyboard.press(key); };
  /** Goes on with the Tab key until the focus is on something with this name. */
  const tabTo = async (name: RegExp, key = "Tab") => {
    for (let i = 0; i < 60; i++) {
      await press(key);
      const focused = await page.evaluate(() => {
        const element = document.activeElement as HTMLElement | null;
        const label = element instanceof HTMLInputElement || element instanceof HTMLSelectElement ? element.labels?.[0]?.innerText : "";
        return (label || element?.innerText || "").replace(/\s+/g, " ").trim();
      });
      if (name.test(focused)) return;
    }
    throw new Error(`The Tab key never reached ${name}`);
  };

  await tabTo(/No heat J-\d+/);
  await press("Enter");
  await expect(page.getByLabel("Technician", { exact: true })).toBeFocused();
  await page.keyboard.type("Technician B4");
  await tabTo(/^Start$/);
  await page.keyboard.type("11:00");
  await tabTo(/^Book$/);
  await press("Enter");
  const message = page.getByText(/is booked for Technician B4, .* at 11:00 AM\./);
  await expect(message).toBeFocused();

  await tabTo(/^No heat Customer .*11:00 AM to 1:00 PM/);
  await press("Enter");
  await expect(page.getByLabel("Technician", { exact: true })).toBeFocused();
  await tabTo(/^Start$/);
  await page.keyboard.type("2:00");
  await tabTo(/^Move$/);
  await press("Enter");
  await expect(page.getByText(/is moved to Technician B4, .* at 2:00 PM\./)).toBeFocused();

  await tabTo(/^No heat Customer .*2:00 PM to 4:00 PM/);
  await press("Enter");
  await expect(page.getByLabel("Technician", { exact: true })).toBeFocused();
  const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  expect(violations.map((fault) => `${fault.id} ${fault.nodes[0]?.html}`)).toEqual([]);
  await press("Escape");
  await expect(page.getByRole("button", { name: "Cancel job" })).toHaveCount(0);
  await tabTo(/^No heat Customer .*2:00 PM to 4:00 PM/);
  await press("Enter");
  await expect(page.getByLabel("Technician", { exact: true })).toBeFocused();
  await tabTo(/^Cancel job$/);
  await press("Enter");
  await tabTo(/^Yes, cancel it$/, "Shift+Tab");
  await press("Enter");
  await expect(page.getByText(/J-\d+ is canceled\./)).toBeFocused();
  report("browser", `Book, move and cancel with the keyboard alone: passed, no mouse and no touch used, ${pressed.length} keys pressed`);
});

test("a dispatcher who works on an old picture of the board is told", async ({ browser }) => {
  const [one, two] = [await openAs(browser, "dispatcher.a4"), await openAs(browser, "dispatcher.b4")];
  const day = dayAhead(22);
  await one.goto(`/board?day=${day}`);
  await one.getByRole("button", { name: /No heat J-/ }).first().click();
  await one.getByLabel("Start").selectOption({ label: "9:00 AM" });
  await one.getByRole("button", { name: "Book", exact: true }).click();
  await two.goto(`/board?day=${day}`);
  await booking(two, /9:00 AM to 11:00 AM/).click();
  // The second window stops hearing from the server, and then the first one moves the booking.
  await two.route("**/api/board**", (route) => route.abort());
  await booking(one, /9:00 AM to 11:00 AM/).click();
  await one.getByLabel("Start").selectOption({ label: "1:00 PM" });
  await one.getByRole("button", { name: "Move", exact: true }).click();
  await expect(one.getByText(/is moved to/)).toBeVisible();

  await two.getByLabel("Start").selectOption({ label: "3:00 PM" });
  await two.unroute("**/api/board**");
  await two.route("**/api/board**", (route) => route.abort(), { times: 1 });
  await two.getByRole("button", { name: "Move", exact: true }).click();
  await expect(two.getByText("Not moved. Someone else has changed this booking.")).toBeVisible();
});

test("the owner lends a technician, both branches book, and neither sees the other's job", async ({ browser }) => {
  const owner = await openAs(browser, "olive.owner");
  const [evansville, bowlingGreen] = [await openAs(browser, "dispatcher.a4"), await openAs(browser, "dispatcher.b5")];
  const day = dayAhead(23);

  await owner.getByRole("link", { name: "Lending" }).click();
  await expect(owner.getByRole("heading", { name: "Lend a technician" })).toBeVisible();
  await owner.getByLabel("Technician", { exact: true }).selectOption({ label: "Technician C4" });
  await owner.getByLabel("To branch").selectOption({ label: "Evansville" });
  await owner.getByLabel("First day").fill(day);
  await owner.getByLabel("Last day").fill(dayAhead(22));
  await owner.getByRole("button", { name: "Lend", exact: true }).click();
  await expect(owner.getByText("The last day is before the first day.")).toBeVisible();
  await owner.getByLabel("Last day").fill(day);
  await owner.getByRole("button", { name: "Lend", exact: true }).click();
  await expect(owner.getByText("This technician already belongs to Evansville.")).toBeVisible();
  await owner.getByLabel("To branch").selectOption({ label: "Bowling Green" });
  await owner.getByRole("button", { name: "Lend", exact: true }).click();
  await expect(owner.getByText(/Evansville to Bowling Green/)).toBeVisible();

  const bookFor = async (page: Page, time: string) => {
    await page.goto(`/board?day=${day}`);
    await page.getByRole("button", { name: /No heat J-/ }).first().click();
    await page.getByLabel("Technician", { exact: true }).selectOption({ index: (await page.getByLabel("Technician", { exact: true }).locator("option").allInnerTexts()).findIndex((text) => text.startsWith("Technician C4")) });
    await page.getByLabel("Start").selectOption({ label: time });
    await page.getByRole("button", { name: "Book", exact: true }).click();
  };
  await bookFor(evansville, "9:00 AM");
  await expect(evansville.getByText(/is booked for Technician C4/)).toBeVisible();
  await expect(evansville.getByText(/also in Bowling Green/)).toBeVisible();

  await bookFor(bowlingGreen, "10:00 AM");
  await expect(bowlingGreen.getByText("Not booked. Technician C4 is taken at 10:00 AM.")).toBeVisible();
  await expect(bowlingGreen.getByText(/^from Evansville/)).toBeVisible();
  await expect(bowlingGreen.getByText(/Busy for the other branch, 9:00 AM to 11:30 AM/)).toBeVisible();
  await expect(bowlingGreen.getByText("Customer A4")).toHaveCount(0);
  await bowlingGreen.getByRole("button", { name: "Book 11:30 AM" }).click();
  await expect(bowlingGreen.getByText(/is booked for Technician C4, .* at 11:30 AM/)).toBeVisible();
  await expect(evansville.getByText(/Busy for the other branch, 11:30 AM to 2:00 PM/)).toBeVisible({ timeout: 5000 });

  // One day later the loan is over.
  await bowlingGreen.goto(`/board?day=${dayAhead(24)}`);
  await expect(bowlingGreen.getByText("Technician C4")).toHaveCount(0);

  await owner.getByRole("button", { name: "Cancel the loan of Technician C4" }).click();
  await expect(owner.getByText(/still has jobs booked/)).toBeVisible();
  report("browser", "Lending through the website: both branches book, each sees only Busy, the loan cannot be canceled under a booked job: passed");
});

test("the board can be used on a phone", async ({ browser }) => {
  const page = await openAs(browser, "dispatcher.a2", PHONE);
  await page.goto(`/board?day=${dayAhead(25)}`);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(PHONE.width);
  await page.getByRole("button", { name: /No heat J-/ }).first().click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(PHONE.width);
  await page.getByRole("button", { name: "Book", exact: true }).click();
  await expect(page.getByText(/is booked for/)).toBeVisible();

  // On a tablet the name and the button go to the second line together.
  await page.setViewportSize({ width: 860, height: 740 });
  const [name, button] = await Promise.all([page.getByRole("link", { name: "Dispatcher A2" }), page.getByRole("button", { name: "Sign out" })].map((item) => item.boundingBox()));
  expect(Math.abs(name!.y - button!.y)).toBeLessThan(button!.height);
  expect(button!.x).toBeGreaterThan(name!.x);
});
