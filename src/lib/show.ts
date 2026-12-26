// Times come from the database as the local time of the branch, already converted. These functions
// only write them the American way and must not shift them into the time zone of the browser.

const DAY = new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
const LONG_DAY = new Intl.DateTimeFormat("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
const MONEY = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

/** "2027-01-19" to "Tue, Jan 19" */
export const showDay = (day: string) => DAY.format(new Date(`${day}T00:00:00Z`));

/** "2027-01-19" to "Tuesday, January 19, 2027" */
export const showLongDay = (day: string) => LONG_DAY.format(new Date(`${day}T00:00:00Z`));

/** "13:30" to "1:30 PM" */
export function showTime(time: string) {
  const [hours, minutes] = time.split(":").map(Number) as [number, number];
  return `${hours % 12 || 12}:${String(minutes).padStart(2, "0")} ${hours < 12 ? "AM" : "PM"}`;
}

export const showMoney = (cents: number) => MONEY.format(cents / 100);

/** 95 to "1 h 35 min" */
export function showMinutes(minutes: number) {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return [hours ? `${hours} h` : "", rest ? `${rest} min` : ""].filter(Boolean).join(" ");
}

/** "2027-01-19" to "January 19, 2027" */
export const showDate = (day: string) => LONG_DAY.format(new Date(`${day}T00:00:00Z`)).replace(/^\w+, /, "");

export const showTax = (rate: string | number) => `${(Number(rate) * 100).toFixed(2)} %`;

export const addDays = (day: string, count: number) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + count * 86_400_000).toISOString().slice(0, 10);

/** "09:30" to 570 */
export const toMinutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));

export const toTime = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
