import { Fault, faulty } from "./fault";
import type { Problem } from "./use-send";

export function NewPassword({ problem }: { problem: Problem | null }) {
  return (
    <div>
      <label htmlFor="password">New password</label>
      <p className="quiet" id="password-hint" style={{ margin: "0 0 4px" }}>12 characters or more. Three or four words are easy to remember.</p>
      <input id="password" name="password" type="password" autoComplete="new-password" aria-describedby="password-hint" {...faulty(problem, "password")} />
      <Fault problem={problem} field="password" />
    </div>
  );
}
