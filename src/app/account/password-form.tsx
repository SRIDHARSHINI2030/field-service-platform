"use client";

import { useRef, useState } from "react";
import { Fault, faulty } from "@/components/fault";
import { NewPassword } from "@/components/new-password";
import { useSend } from "@/components/use-send";

export function PasswordForm({ email }: { email: string }) {
  const form = useRef<HTMLFormElement>(null);
  const { busy, problem, send } = useSend();
  const [saved, setSaved] = useState(false);
  return (
    <form
      className="form"
      noValidate
      ref={form}
      onSubmit={async (event) => {
        event.preventDefault();
        setSaved(false);
        if (await send("/api/account", Object.fromEntries(new FormData(event.currentTarget)))) {
          form.current?.reset();
          setSaved(true);
        }
      }}
    >
      {problem && <p className="notice" role="alert">{problem.message}</p>}
      {saved && <p className="card" role="status">Your new password is saved. You were signed out everywhere else.</p>}
      {/* Tells a password manager which account this is. */}
      <input type="hidden" name="username" autoComplete="username" value={email} readOnly />
      <div>
        <label htmlFor="current">Password now</label>
        <input id="current" name="current" type="password" autoComplete="current-password" {...faulty(problem, "current")} />
        <Fault problem={problem} field="current" />
      </div>
      <NewPassword problem={problem} />
      <button disabled={busy}>{busy ? "Saving" : "Save new password"}</button>
    </form>
  );
}
