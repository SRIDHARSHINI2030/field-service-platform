"use client";

import { useRouter } from "next/navigation";
import { Fault, faulty } from "@/components/fault";
import { useSend } from "@/components/use-send";

export interface Customer { name: string; phone: string; secondPhone: string; street: string; city: string; email: string | null }

const FIELDS = [["name", "Name", "text", 100], ["phone", "Phone", "tel", 25], ["secondPhone", "Second phone, can stay empty", "tel", 25], ["street", "Street and number", "text", 200], ["city", "City", "text", 100], ["email", "Email", "email", 200]] as const;

/** For a new customer without "id", otherwise to change one. */
export function CustomerForm({ id, customer, done }: { id?: number; customer?: Customer; done?: () => void }) {
  const router = useRouter();
  const { busy, problem, send } = useSend();
  return (
    <form
      className="form"
      noValidate
      onSubmit={async (event) => {
        event.preventDefault();
        const saved = await send<{ id?: number }>(id ? `/api/customers/${id}` : "/api/customers", Object.fromEntries(new FormData(event.currentTarget)));
        if (!saved) return;
        if (saved.id) router.push(`/customers/${saved.id}`);
        router.refresh();
        done?.();
      }}
    >
      {problem && <p className="notice" role="alert">{problem.message}</p>}
      {FIELDS.map(([field, title, type, longest]) => (
        <div key={field}>
          <label htmlFor={field}>{title}</label>
          {field === "email" && <p className="quiet" style={{ margin: "0 0 4px" }} id="email-hint">Only for customers who want to accept quotes and pay online. It can stay empty.</p>}
          <input id={field} name={field} type={type} maxLength={longest} defaultValue={customer?.[field] ?? ""} autoComplete="off" {...(field === "email" && { "aria-describedby": "email-hint" })} {...faulty(problem, field)} />
          <Fault problem={problem} field={field} />
        </div>
      ))}
      <div className="chips">
        <button disabled={busy}>{busy ? "Saving" : "Save"}</button>
        {done && <button type="button" className="second" onClick={done}>Close without saving</button>}
      </div>
    </form>
  );
}
