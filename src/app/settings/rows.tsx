"use client";

import { useRouter } from "next/navigation";
import type { FormEvent, ReactNode } from "react";
import { Fault, faulty } from "@/components/fault";
import { useSend, type Problem } from "@/components/use-send";
import { fromCents, toCents, toWhole } from "@/lib/read";
import styles from "./settings.module.css";

export interface BranchSettings { id: number; name: string; taxRate: string; labor: number; travel: number }
export interface Part { id: number; name: string; price: number; offered: boolean }

const text = (form: HTMLFormElement, field: string) => String(new FormData(form).get(field) ?? "");

function Box({ id, field, title, value = "", problem, number }: { id: string; field: string; title: string; value?: string; problem: Problem | null; number?: boolean }) {
  return (
    <div>
      <label htmlFor={id}>{title}</label>
      <input id={id} name={field} defaultValue={value} inputMode={number ? "decimal" : undefined} maxLength={100} autoComplete="off" {...faulty(problem, field)} />
      <Fault problem={problem} field={field} />
    </div>
  );
}

/** One line with its own "Save", so that a mistake in one place does not hold up the others. */
function Row({ title, problem, onSubmit, children }: { title: string; problem: Problem | null; onSubmit: (form: HTMLFormElement) => void; children: ReactNode }) {
  return (
    <form
      noValidate
      aria-label={title}
      className={styles.row}
      onSubmit={(event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        onSubmit(event.currentTarget);
      }}
    >
      {children}
      {problem && !problem.fields && <p className={`notice ${styles.wide}`} role="alert">{problem.message}</p>}
    </form>
  );
}

export function BranchRow({ branch }: { branch: BranchSettings }) {
  const router = useRouter();
  const { busy, problem, send } = useSend();
  const save = async (form: HTMLFormElement) => {
    const tax = text(form, "tax").trim();
    const sent = await send(`/api/settings/branches/${branch.id}`, {
      tax: /^\d+(\.\d+)?$/.test(tax) ? Number(tax) : null, labor: toCents(text(form, "labor")), travel: toWhole(text(form, "travel")),
    });
    if (sent) router.refresh();
  };
  const at = `branch${branch.id}`;
  return (
    <Row title={branch.name} problem={problem} onSubmit={save}>
      <strong className={styles.title}>{branch.name}</strong>
      <Box id={`${at}tax`} field="tax" title="Sales tax, %" value={String(Number((Number(branch.taxRate) * 100).toFixed(3)))} problem={problem} number />
      <Box id={`${at}labor`} field="labor" title="Hour of work, $" value={fromCents(branch.labor)} problem={problem} number />
      <Box id={`${at}travel`} field="travel" title="Drive, minutes" value={String(branch.travel)} problem={problem} number />
      <button className="second" disabled={busy} aria-label={`Save ${branch.name}`}>Save</button>
    </Row>
  );
}

export function PartRow({ part }: { part: Part }) {
  const router = useRouter();
  const { busy, problem, send } = useSend();
  const save = async (body: object) => {
    if (await send(`/api/settings/parts/${part.id}`, { name: part.name, price: part.price, offered: part.offered, ...body })) router.refresh();
  };
  if (!part.offered) {
    return (
      <Row title={part.name} problem={problem} onSubmit={() => save({ offered: true })}>
        <span className={`quiet ${styles.off}`}>{part.name}, not on the list any more</span>
        <button className="second" disabled={busy} aria-label={`Put back ${part.name}`}>Put back</button>
      </Row>
    );
  }
  return (
    <Row title={part.name} problem={problem} onSubmit={(form) => save({ name: text(form, "name"), price: toCents(text(form, "price")) })}>
      <div className={styles.name}><Box id={`part${part.id}name`} field="name" title="Part" value={part.name} problem={problem} /></div>
      <Box id={`part${part.id}price`} field="price" title="Price, $" value={fromCents(part.price)} problem={problem} number />
      <button className="second" disabled={busy} aria-label={`Save ${part.name}`}>Save</button>
      <button type="button" className="second" disabled={busy} aria-label={`Take off ${part.name}`} onClick={() => save({ offered: false })}>Take off</button>
    </Row>
  );
}

export function AddPart() {
  const router = useRouter();
  const { busy, problem, send } = useSend();
  return (
    <Row
      title="New part"
      problem={problem}
      onSubmit={async (form) => {
        if (!(await send("/api/settings/parts", { name: text(form, "name"), price: toCents(text(form, "price")) }))) return;
        form.reset();
        router.refresh();
      }}
    >
      <div className={styles.name}><Box id="newname" field="name" title="Part" problem={problem} /></div>
      <Box id="newprice" field="price" title="Price, $" problem={problem} number />
      <button disabled={busy}>Add</button>
    </Row>
  );
}
