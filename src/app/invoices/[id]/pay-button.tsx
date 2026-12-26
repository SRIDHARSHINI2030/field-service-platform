"use client";

import type { ReactNode } from "react";
import { leaveTo } from "@/components/leave";
import { useSend } from "@/components/use-send";

/** Goes to the payment page of the card company. No card number ever reaches this website. */
export function PayButton({ invoiceId, children }: { invoiceId: number; children: ReactNode }) {
  const { busy, problem, send } = useSend();
  return (
    <>
      <button style={{ width: "100%" }} disabled={busy} onClick={async () => {
        const answer = await send<{ url: string }>(`/api/invoices/${invoiceId}/pay`);
        if (answer) leaveTo(answer.url);
      }}>{children}</button>
      {problem && <p className="notice" role="alert" style={{ marginTop: 12 }}>{problem.message}</p>}
    </>
  );
}
