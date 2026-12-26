import "server-only";
import { join } from "node:path";
import PDFDocument from "pdfkit";
import { showUnits } from "@/lib/lines";
import { showDate, showMoney, showTax } from "@/lib/show";
import { Refused } from "./action";
import type { Database } from "./database";
import { invoiceById, quoteById, type ShownLine, type Totals } from "./documents";

const FONT = join(process.cwd(), "assets", "fonts", "LiberationSans-Regular.ttf");
const BOLD = join(process.cwd(), "assets", "fonts", "LiberationSans-Bold.ttf");
const INK = "#1b1f23", QUIET = "#59626d", LINE = "#c9ced6", GREEN = "#0f5c4d";
// US Letter in points, with margins of 0.8 inch.
const LEFT = 58, RIGHT = 612 - 58, WIDTH = RIGHT - LEFT, BOTTOM = 792 - 72;
const AMOUNT = 90;

export interface Paper extends Totals {
  title: string;
  /** What has to be seen first, for example "Draft" or "Paid on January 9, 2027". */
  state: string;
  from: string;
  to: string;
  facts: [name: string, value: string][];
  lines: ShownLine[];
  note: string;
  last: string;
  /** The moment the document was sent. It goes into the file, so the same document always gives the same file. */
  at: Date;
}

/** Draws a quote or an invoice. The parts are tagged, so that a screen reader can follow the table. */
export function drawPdf(paper: Paper): Promise<Buffer> {
  const doc = new PDFDocument({
    size: "LETTER", margins: { top: 58, bottom: 0, left: LEFT, right: 58 }, bufferPages: true, font: FONT,
    pdfVersion: "1.7", tagged: true, lang: "en-US", displayTitle: true,
    info: { Title: `${paper.title}, Tamberwick Heating and Cooling`, Author: "Tamberwick Heating and Cooling", CreationDate: paper.at, ModDate: paper.at },
  });
  const chunks: Buffer[] = [];
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on("data", (chunk: Buffer) => chunks.push(chunk)).on("end", () => resolve(Buffer.concat(chunks))).on("error", reject);
  });

  const root = doc.struct("Document");
  doc.addStructure(root);
  const add = (parent: PDFKit.PDFStructureElement, tag: string, draw: () => void) => parent.add(doc.struct(tag, {}, draw));
  const write = (text: string, x: number, y: number, options: PDFKit.Mixins.TextOptions & { bold?: boolean; size?: number; color?: string } = {}) => {
    const { bold, size = 10.5, color = INK, ...rest } = options;
    doc.font(bold ? BOLD : FONT).fontSize(size).fillColor(color).text(text, x, y, { lineGap: 2, ...rest });
    return doc.y;
  };
  const rule = (y: number, color = LINE) => doc.markContent("Artifact", { type: "Layout" }).moveTo(LEFT, y).lineTo(RIGHT, y).lineWidth(0.75).strokeColor(color).stroke().endMarkedContent();

  /** Each line of the text gets a tag of its own. Otherwise a screen reader would join the last word to the next. */
  const writeLines = (parent: PDFKit.PDFStructureElement, text: string, x: number, top: number, options: Parameters<typeof write>[3]) => {
    let below = top;
    for (const part of text.split("\n")) add(parent, "P", () => { below = write(part || " ", x, below, options); });
    return below;
  };

  const [company = "", ...address] = paper.from.split("\n");
  add(root, "H1", () => write(paper.title, LEFT, 58, { bold: true, size: 20 }));
  if (paper.state) add(root, "P", () => write(paper.state, LEFT, 86, { bold: true, color: GREEN, size: 11 }));
  writeLines(root, company, 330, 60, { bold: true, color: GREEN, width: RIGHT - 330, align: "right", size: 11.5 });
  writeLines(root, address.join("\n"), 330, 78, { color: QUIET, width: RIGHT - 330, align: "right" });

  let y = 140;
  const underAddress = writeLines(root, paper.to, LEFT, writeLines(root, "For", LEFT, y, { color: QUIET }), { width: 230 });
  for (const [name, value] of paper.facts) {
    writeLines(root, name, 330, y, { color: QUIET, width: 66 });
    y = writeLines(root, value, 400, y, { width: RIGHT - 400, align: "right" });
  }

  const table = doc.struct("Table");
  root.add(table);
  const row = (cells: [tag: string, text: string, amount: boolean, bold?: boolean, under?: string][], top: number) => {
    const element = doc.struct("TR");
    table.add(element);
    let deepest = top;
    for (const [tag, text, amount, bold, under] of cells) {
      const cell = doc.struct(tag);
      element.add(cell);
      const place = amount ? { x: RIGHT - AMOUNT, width: AMOUNT, align: "right" as const } : { x: LEFT, width: WIDTH - AMOUNT - 16, align: "left" as const };
      let below = writeLines(cell, text, place.x, top, { ...place, bold });
      if (under) below = writeLines(cell, under, place.x, below + 1, { ...place, color: QUIET, size: 9.5 });
      deepest = Math.max(deepest, below);
    }
    return deepest;
  };
  const head = (top: number) => {
    const end = row([["TH", "Item", false, true], ["TH", "Amount", true, true]], top) + 4;
    rule(end, INK);
    return end + 9;
  };

  y = head(Math.max(underAddress, y) + 34);
  for (const line of paper.lines) {
    const height = doc.font(FONT).fontSize(10.5).heightOfString(line.what, { width: WIDTH - AMOUNT - 16, lineGap: 2 }) + 30;
    if (y + height > BOTTOM) {
      doc.addPage();
      y = head(58);
    }
    y = row([["TD", line.what, false, false, showUnits(line)], ["TD", showMoney(line.amount), true]], y) + 6;
    rule(y);
    y += 9;
  }

  // The sum, the note and the last sentence stay together on one page.
  const noteHeight = paper.note ? doc.font(FONT).fontSize(10.5).heightOfString(paper.note, { width: WIDTH, lineGap: 2 }) + 24 : 0;
  if (y + 100 + noteHeight > BOTTOM) {
    doc.addPage();
    y = 58;
  }
  const sum = (name: string, cents: number, bold = false) => {
    y = row([["TH", name, false, bold], ["TD", showMoney(cents), true, bold]], y) + 6;
  };
  sum("Subtotal", paper.subtotal);
  sum(`Tax, ${showTax(paper.taxRate)}`, paper.tax);
  sum("Total", paper.total, true);
  if (paper.note) y = writeLines(root, paper.note, LEFT, y + 18, { width: WIDTH });
  writeLines(root, paper.last, LEFT, y + 18, { width: WIDTH, color: QUIET });

  const { count } = doc.bufferedPageRange();
  for (let page = 0; page < count; page++) {
    doc.switchToPage(page);
    doc.markContent("Artifact", { type: "Pagination" });
    write(`${paper.title}${count > 1 ? `, page ${page + 1} of ${count}` : ""}`, LEFT, 792 - 46, { size: 9, color: QUIET, width: WIDTH, lineBreak: false });
    doc.endMarkedContent();
  }
  root.end();
  doc.end();
  return done;
}

const ANSWER = "You can accept or decline this quote online, under My visits.";
const QUOTE_STATE = { draft: "Draft, not sent yet", sent: "", accepted: "Accepted on", declined: "Declined on", replaced: "Replaced by a newer quote", withdrawn: "No longer valid" };

/** Gives the PDF file of a quote or an invoice that this person can see. */
export async function sendPdf(work: <T>(run: (db: Database) => Promise<T>) => Promise<T>, table: "quote" | "invoice", id: number): Promise<Response> {
  const paper = await work(async (db): Promise<Paper | null> => {
    const { rows } = await db.query<{ from: string; to: string; job: string; at: Date; today: string }>(
      `select coalesce(nullif(d.sent_from, ''), app.letterhead(d.branch_id)) as "from", coalesce(nullif(d.sent_to, ''), app.addressee(d.job_id)) as "to",
              'J-' || j.number || ', ' || k.name as job, coalesce(d.sent_at, d.created_at) as at, (coalesce(d.sent_at, now()) at time zone b.time_zone)::date as today
       from ${table} d join job j on j.id = d.job_id join job_kind k on k.id = j.kind_id join branch b on b.id = d.branch_id where d.id = $1`, [id]);
    const facts = rows[0];
    if (!facts) return null;
    const { from, to, job, at, today } = facts;
    if (table === "quote") {
      const quote = (await quoteById(db, id))!;
      const state = QUOTE_STATE[quote.status] + (quote.status === "accepted" || quote.status === "declined" ? ` ${showDate(quote.answeredOn!)}` : "");
      return { ...quote, title: `Quote ${quote.version}`, state, from, to, at, facts: [["Job", job], ["Date", showDate(today)]], last: { accepted: "We will bill what this quote says.", draft: ANSWER, sent: ANSWER, declined: "", replaced: "", withdrawn: "" }[quote.status] };
    }
    const invoice = (await invoiceById(db, id))!;
    const state = { draft: "Draft, not sent yet", sent: "", paid: `Paid on ${showDate(invoice.paidOn ?? today)}`, void: "Canceled, please do not pay" }[invoice.status];
    const due = invoice.dueOn && invoice.status === "sent" ? showDate(invoice.dueOn) : null;
    return {
      ...invoice, title: `Invoice ${invoice.number}`, state, from, to, at, note: invoice.quoteVersion ? `As agreed in quote ${invoice.quoteVersion}.` : "",
      facts: [["Job", job], ["Date", showDate(today)], ...(due ? [["To pay by", due] as [string, string]] : [])],
      last: due ? "You can pay by card online, under My visits." : "Thank you for your business.",
    };
  });
  if (!paper) throw new Refused(404, "This was not found.");
  return new Response(new Uint8Array(await drawPdf(paper)), {
    headers: {
      "Content-Type": "application/pdf", "Cache-Control": "private, no-store",
      "Content-Disposition": `inline; filename="${paper.title.replaceAll(" ", "-")}.pdf"`,
    },
  });
}
