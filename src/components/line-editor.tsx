"use client";

import { useRouter } from "next/navigation";
import { useId, useState, type FormEvent } from "react";
import { addUp, type Line } from "@/lib/lines";
import { showMoney, showTax } from "@/lib/show";
import { useSend } from "./use-send";
import styles from "./line-editor.module.css";

export interface Prices { parts: { id: number; name: string; price: number }[]; laborPrice: number; taxRate: string }
interface Row { key: number; kind: Line["kind"]; partId: number | null; what: string; hours: string; minutes: string; count: string; price: string }

const toRow = (line: Line, key: number): Row => ({
  key, kind: line.kind, partId: line.partId, what: line.what, hours: String(Math.floor(line.units / 60)), minutes: String(line.units % 60), count: String(line.units), price: Number.isFinite(line.price) ? (line.price / 100).toFixed(2) : "",
});

/** "1,234.5" to 123450. An empty or wrong entry gives NaN, which the server turns down with a message. */
const toCents = (text: string) => (/^\d{1,3}(,?\d{3})*(\.\d{0,2})?$/.test(text.trim()) ? Math.round(Number(text.replaceAll(",", "")) * 100) : NaN);
const toWhole = (text: string) => (/^\d+$/.test(text.trim()) ? Number(text) : NaN);

const toLine = (row: Row): Line => ({
  kind: row.kind, partId: row.partId, what: row.what,
  units: row.kind === "labor" ? toWhole(row.hours || "0") * 60 + toWhole(row.minutes || "0") : toWhole(row.count),
  price: toCents(row.price),
});

/** Writes the lines of a quote or an invoice. "body" is what is sent along with them. */
export function LineEditor({ to, body, start, note, prices, done }: { to: string; body: object; start: Line[]; note?: string; prices: Prices; done: () => void }) {
  const router = useRouter();
  const { busy, problem, send } = useSend();
  const [rows, setRows] = useState(() => start.map(toRow));
  const [words, setWords] = useState(note);
  const [next, setNext] = useState(start.length);
  const id = useId();

  const add = (line: Line) => {
    setRows([...rows, toRow(line, next)]);
    setNext(next + 1);
  };
  const change = (key: number, change: Partial<Row>) => setRows(rows.map((row) => (row.key === key ? { ...row, ...change } : row)));

  const lines = rows.map(toLine);
  const { amounts, subtotal, tax, total } = addUp(lines, Number(prices.taxRate));
  /** After a save that was turned down, the boxes to correct are marked. */
  const wrong = (bad: boolean) => (problem?.fields && bad) || undefined;
  const show = (cents: number) => (Number.isFinite(cents) ? showMoney(cents) : "–");

  async function save(event: FormEvent) {
    event.preventDefault();
    if (await send(to, { ...body, ...(words !== undefined && { note: words }), lines })) {
      router.refresh();
      done();
    }
  }

  return (
    <form onSubmit={save} noValidate>
      {rows.map((row, i) => (
        <fieldset key={row.key} className={styles.line}>
          <legend className="only-read">Line {i + 1}</legend>
          <div>
            {row.kind === "labor" && <><strong>Labor</strong><br /><span className="quiet">Price for one hour</span></>}
            {row.kind === "part" && (
              <>
                <label htmlFor={`${id}${row.key}what`}>Part</label>
                <select id={`${id}${row.key}what`} aria-invalid={wrong(!row.partId)} value={row.partId ?? ""} onChange={(event) => {
                  const part = prices.parts.find((item) => item.id === Number(event.target.value));
                  change(row.key, { partId: part?.id ?? null, what: part?.name ?? "", price: part ? (part.price / 100).toFixed(2) : "" });
                }}>
                  <option value="">Choose</option>
                  {prices.parts.map((part) => <option key={part.id} value={part.id}>{part.name}</option>)}
                </select>
              </>
            )}
            {row.kind === "other" && (
              <>
                <label htmlFor={`${id}${row.key}what`}>What</label>
                <input id={`${id}${row.key}what`} aria-invalid={wrong(!row.what.trim())} value={row.what} maxLength={200} onChange={(event) => change(row.key, { what: event.target.value })} />
              </>
            )}
          </div>
          {row.kind === "labor" ? (
            <div className={styles.time}>
              {(["hours", "minutes"] as const).map((unit) => (
                <div key={unit}>
                  <label htmlFor={`${id}${row.key}${unit}`}>{unit === "hours" ? "Hours" : "Minutes"}</label>
                  <input id={`${id}${row.key}${unit}`} inputMode="numeric" aria-invalid={wrong(!(lines[i]!.units >= 1))} value={row[unit]} onChange={(event) => change(row.key, { [unit]: event.target.value })} />
                </div>
              ))}
            </div>
          ) : (
            <div>
              <label htmlFor={`${id}${row.key}count`}>Quantity</label>
              <input id={`${id}${row.key}count`} inputMode="numeric" aria-invalid={wrong(!(lines[i]!.units >= 1))} value={row.count} onChange={(event) => change(row.key, { count: event.target.value })} />
            </div>
          )}
          <div>
            <label htmlFor={`${id}${row.key}price`}>Price, $</label>
            <input id={`${id}${row.key}price`} inputMode="decimal" aria-invalid={wrong(!Number.isFinite(lines[i]!.price))} value={row.price} onChange={(event) => change(row.key, { price: event.target.value })} />
          </div>
          <div className={styles.amount}><span className="only-read">Amount </span>{show(amounts[i]!)}</div>
          <button type="button" className="second" aria-label={`Remove line ${i + 1}`} onClick={() => setRows(rows.filter((other) => other.key !== row.key))}>Remove</button>
        </fieldset>
      ))}

      <div className="chips" style={{ marginTop: 12 }}>
        <button type="button" className="second" onClick={() => add({ kind: "labor", partId: null, what: "Labor", units: 60, price: prices.laborPrice })}>Add labor</button>
        <button type="button" className="second" onClick={() => add({ kind: "part", partId: null, what: "", units: 1, price: NaN })}>Add part</button>
        <button type="button" className="second" onClick={() => add({ kind: "other", partId: null, what: "", units: 1, price: NaN })}>Add something else</button>
      </div>

      <div className={styles.sum}>
        <span>Subtotal</span><span>{show(subtotal)}</span>
        <span>Tax, {showTax(prices.taxRate)}</span><span>{show(tax)}</span>
        <strong>Total</strong><strong>{show(total)}</strong>
      </div>

      {words !== undefined && (
        <div style={{ marginBottom: 16 }}>
          <label htmlFor={`${id}note`}>Note for the customer</label>
          <textarea id={`${id}note`} value={words} maxLength={1000} onChange={(event) => setWords(event.target.value)} />
        </div>
      )}
      {problem && (
        <p className="notice" role="alert">
          {typeof problem.where?.[1] === "number" && `Line ${problem.where[1] + 1}: `}{problem.fields?.lines?.[0] ?? problem.fields?.note?.[0] ?? problem.message}
        </p>
      )}
      <div className="chips">
        <button disabled={busy}>Save draft</button>
        <button type="button" className="second" onClick={done}>Close without saving</button>
      </div>
    </form>
  );
}
