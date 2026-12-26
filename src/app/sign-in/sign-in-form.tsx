"use client";

import { Fault, faulty } from "@/components/fault";
import { leaveTo } from "@/components/leave";
import { useSend } from "@/components/use-send";

export function SignInForm() {
  const { busy, problem, send } = useSend();
  return (
    <form
      className="form"
      noValidate
      onSubmit={async (event) => {
        event.preventDefault();
        if (await send("/api/sign-in", Object.fromEntries(new FormData(event.currentTarget)))) leaveTo("/");
      }}
    >
      {problem && <p className="notice" role="alert">{problem.message}</p>}
      <div>
        <label htmlFor="email">Email</label>
        <input id="email" name="email" type="email" autoComplete="username" {...faulty(problem, "email")} />
        <Fault problem={problem} field="email" />
      </div>
      <div>
        <label htmlFor="password">Password</label>
        <input id="password" name="password" type="password" autoComplete="current-password" {...faulty(problem, "password")} />
        <Fault problem={problem} field="password" />
      </div>
      <button disabled={busy}>{busy ? "Signing in" : "Sign in"}</button>
    </form>
  );
}
