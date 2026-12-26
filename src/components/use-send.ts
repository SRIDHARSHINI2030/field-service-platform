"use client";

import { useState } from "react";

export interface Problem {
  message: string;
  fields?: Record<string, string[] | undefined>;
  free?: { day: string; time: string }[];
}

/** Sends a form as JSON and keeps what the person has to know if it did not work. */
export function useSend() {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);

  async function send(address: string, body: object = {}) {
    setBusy(true);
    setProblem(null);
    try {
      const answer = await fetch(address, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      if (answer.ok) return true;
      setProblem(await answer.json());
    } catch {
      setProblem({ message: "No connection. Nothing was sent, and what you typed is still here. Please try again." });
    } finally {
      setBusy(false);
    }
    return false;
  }

  return { busy, problem, send, clear: () => setProblem(null) };
}
