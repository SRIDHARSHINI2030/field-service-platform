import { appendFileSync } from "node:fs";

/** Keeps what a test measured, so that the numbers in the documents can be traced to a run. */
export function report(file: string, line: string) {
  appendFileSync(`test-results/logs/${file}.txt`, `${line}\n`);
}
