"use client";

import { useRouter } from "next/navigation";
import type { ReactNode } from "react";
import { useSend } from "./use-send";

/** A button that sends one step to the server and then shows the page as it is now. */
export function StepButton({ to, body, second, children }: { to: string; body?: object; second?: boolean; children: ReactNode }) {
  const router = useRouter();
  const { busy, problem, send } = useSend();
  return (
    <>
      <button className={second ? "second" : undefined} disabled={busy} onClick={async () => { if (await send(to, body)) router.refresh(); }}>{children}</button>
      {problem && <p className="notice" role="alert" style={{ flexBasis: "100%", margin: 0 }}>{problem.message}</p>}
    </>
  );
}
