"use client";

import { useEffect } from "react";

/** Tells the office that the customer has seen the quote. If that fails, nobody has to know. */
export function Opened({ quoteId }: { quoteId: number }) {
  useEffect(() => {
    fetch(`/api/quotes/${quoteId}/open`, { method: "POST" }).catch(() => {});
  }, [quoteId]);
  return null;
}
