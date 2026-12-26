// The PDF file says the same as the database, breaks long lists in the right place, and is always the same file.

import { writeFileSync } from "node:fs";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { expect, test } from "vitest";
import { addUp, type Line } from "../src/lib/lines.ts";
import { showMoney } from "../src/lib/show.ts";
import { drawPdf, type Paper } from "../src/server/pdf.ts";
import { report } from "./report.ts";

function paper(lines: Line[], more: Partial<Paper> = {}): Paper {
  const { amounts, subtotal, tax, total } = addUp(lines, 0.06);
  return {
    title: "Quote 2", state: "", from: "Tamberwick Heating and Cooling\n410 Foundry Lane, Louisville, KY\n502 555 0100", to: "Helen Abbott\n77 Quarry Lane\nLouisville",
    facts: [["Job", "J-20431, Blower motor"], ["Date", "January 19, 2027"]], lines: lines.map((line, i) => ({ ...line, amount: amounts[i]! })),
    note: "", last: "You can accept or decline this quote online, under My visits.", at: new Date("2027-01-19T18:40:00Z"), taxRate: "0.06000", subtotal, tax, total, ...more,
  };
}

async function read(file: Buffer) {
  const document = await getDocument({ data: new Uint8Array(file), useSystemFonts: false, verbosity: 0 }).promise;
  const pages = [];
  for (let n = 1; n <= document.numPages; n++) {
    const page = await document.getPage(n);
    const { items } = await page.getTextContent();
    const texts = items.flatMap((item) => ("str" in item && item.str.trim() ? [{ text: item.str, x: item.transform[4] as number, y: item.transform[5] as number, right: (item.transform[4] as number) + item.width }] : []));
    pages.push(texts);
  }
  return { pages, info: await document.getMetadata(), marked: (await document.getMarkInfo()) as Map<string, boolean> | null };
}

const MOTOR: Line[] = [
  { kind: "part", partId: 5, what: "Blower motor", units: 1, price: 38500 },
  { kind: "labor", partId: null, what: "Labor", units: 180, price: 11000 },
  { kind: "part", partId: 3, what: "Run capacitor", units: 1, price: 2450 },
];

test("the quote from the brief", async () => {
  const file = await drawPdf(paper(MOTOR));
  writeFileSync("test-results/quote.pdf", file);
  const { pages, info, marked } = await read(file);
  const words = pages[0]!.map((item) => item.text);
  expect(pages).toHaveLength(1);
  for (const text of ["Quote 2", "Helen Abbott", "$385.00", "3 h at $110.00 an hour", "$330.00", "$24.50", "$739.50", "Tax, 6.00 %", "$44.37", "$783.87"]) expect(words).toContain(text);
  expect(info.info).toMatchObject({ Title: "Quote 2, Tamberwick Heating and Cooling", Language: "en-US" });
  expect(marked?.get("Marked")).toBe(true);
});

test("fifty lines, long words and names with accents", async () => {
  const lines: Line[] = Array.from({ length: 50 }, (_, i) => ({ kind: "other", partId: null, what: i % 7 ? `Item ${i + 1}` : `Item ${i + 1}, ${"a long description that needs more than one line on the paper ".repeat(3).trim()}`, units: i + 1, price: 1235 }));
  const given = paper(lines, { to: "Nguyễn Thị Ánh Łukasiewicz-Björnsdóttir\n1 Main Street\nLouisville", note: "Valid for all three units on the roof.\nWork starts at eight.", state: "Accepted on January 20, 2027" });
  const file = await drawPdf(given);
  writeFileSync("test-results/long-quote.pdf", file);
  const { pages } = await read(file);
  const all = pages.flat();
  expect(pages.length).toBeGreaterThan(2);
  for (const [i, line] of given.lines.entries()) {
    const pagesWithLine = pages.filter((page) => page.some((item) => new RegExp(`^Item ${i + 1}(,|$)`).test(item.text)));
    expect(pagesWithLine, `line ${i + 1}`).toHaveLength(1);
    expect(pagesWithLine[0]!.some((item) => item.text === showMoney(line.amount))).toBe(true);
  }
  for (const page of pages) expect(page.some((item) => /page \d of \d/.test(item.text))).toBe(true);
  expect(all.some((item) => item.text.includes("Nguyễn Thị Ánh"))).toBe(true);
  // Nothing sticks out of the paper, and only the page number stands below the last line.
  expect(all.filter((item) => item.x < 57 || item.right > 555.5 || (item.y < 72 && !item.text.includes("page")))).toEqual([]);
  report("pdf", `Quote with 50 lines: ${pages.length} pages, every line once with its amount, nothing outside the margins`);
});

test("the same document always gives the same file", async () => {
  const [first, second] = [await drawPdf(paper(MOTOR)), await drawPdf(paper(MOTOR))];
  expect(first.equals(second)).toBe(true);
  report("pdf", `The same quote drawn twice: ${first.length} bytes, equal in every byte`);
});
