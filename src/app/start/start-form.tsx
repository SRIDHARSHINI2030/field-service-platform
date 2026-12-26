"use client";

import { useEffect, useRef, useState } from "react";
import { leaveTo } from "@/components/leave";
import { NewPassword } from "@/components/new-password";
import { useSend } from "@/components/use-send";

/** The code stands after the # in the address. Only this page sees it, the server gets it with the form. */
export function StartForm() {
  const { busy, problem, send } = useSend();
  const [person, setPerson] = useState<{ name: string; email: string } | null>(null);
  const code = useRef("");

  useEffect(() => {
    // In development React runs this twice, and the second time the code is already out of the address.
    if (!code.current) code.current = window.location.hash.slice(1);
    window.history.replaceState(null, "", "/start");
    void send<{ name: string; email: string }>("/api/start/look", { code: code.current }).then(setPerson);
    // Only once, when the page opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!person) return problem ? <p className="notice" role="alert">{problem.message}</p> : <p className="quiet">One moment</p>;
  return (
    <form
      className="form"
      noValidate
      onSubmit={async (event) => {
        event.preventDefault();
        if (await send("/api/start", { code: code.current, password: new FormData(event.currentTarget).get("password") })) leaveTo("/");
      }}
    >
      <p style={{ margin: 0 }}>Welcome, {person.name}. Choose a password for your account. You sign in with <strong>{person.email}</strong>.</p>
      {problem && <p className="notice" role="alert">{problem.message}</p>}
      <input type="hidden" name="username" autoComplete="username" value={person.email} readOnly />
      <NewPassword problem={problem} />
      <button disabled={busy}>{busy ? "Saving" : "Save and sign in"}</button>
    </form>
  );
}
