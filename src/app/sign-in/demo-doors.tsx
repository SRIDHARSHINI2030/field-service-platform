"use client";

import { leaveTo } from "@/components/leave";
import { useSend } from "@/components/use-send";

export function DemoDoors({ doors }: { doors: { who: string; what: string; email: string; password: string }[] }) {
  const { busy, problem, send } = useSend();
  return (
    <>
      {problem && <p className="notice" role="alert">{problem.message}</p>}
      <ul className="cards">
        {doors.map(({ who, what, email, password }) => (
          <li className="card" key={email}>
            <button disabled={busy} onClick={async () => (await send("/api/sign-in", { email, password })) && leaveTo("/")}>{who}</button>
            <p>{what}</p>
          </li>
        ))}
      </ul>
    </>
  );
}
