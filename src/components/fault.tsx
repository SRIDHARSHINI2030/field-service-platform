import type { Problem } from "./use-send";

/** The message under one field. The field points to it with aria-describedby. */
export function Fault({ problem, field }: { problem: Problem | null; field: string }) {
  const text = problem?.fields?.[field]?.[0];
  return text ? <p className="fault" id={`${field}-fault`}>{text}</p> : null;
}

export const faulty = (problem: Problem | null, field: string) =>
  problem?.fields?.[field] ? { "aria-invalid": true, "aria-describedby": `${field}-fault` } : {};
