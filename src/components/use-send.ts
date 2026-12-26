"use client";

import { useState } from "react";

export interface Problem {
  message: string;
  fields?: Record<string, string[] | undefined>;
  /** The way to the first wrong field, for example ["lines", 2, "price"]. */
  where?: (string | number)[];
  free?: { day: string; time: string }[];
}

/** Sends a form as JSON and keeps what the person has to know if it did not work. */
export function useSend() {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);

  /** Gives the answer, or null if it did not work. */
  async function send<Answer = object>(address: string, body: object = {}): Promise<Answer | null> {
    setBusy(true);
    setProblem(null);
    try {
      const answer = await fetch(address, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      if (answer.ok) return (await answer.json()) as Answer;
      setProblem(await answer.json());
    } catch {
      setProblem({ message: "No connection. Nothing was sent, and what you typed is still here. Please try again." });
    } finally {
      setBusy(false);
    }
    return null;
  }

  return { busy, problem, send, clear: () => setProblem(null) };
}
