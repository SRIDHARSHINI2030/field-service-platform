"use client";

import { useState } from "react";
import { useSend } from "./use-send";

/** Shows a fresh sign-in link. It cannot be shown again, because only a hash of it is kept. */
export function LinkBox({ link, name }: { link: string; name: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="card" role="status">
      <label htmlFor="link">Sign-in link for {name}</label>
      <input id="link" readOnly value={link} onFocus={(event) => event.currentTarget.select()} />
      <p className="quiet" style={{ margin: "8px 0" }}>
        Send this to {name} yourself, and to nobody else. It works once, for seven days, and is shown only now.
      </p>
      <button type="button" className="second" onClick={() => navigator.clipboard.writeText(link).then(() => setCopied(true))}>{copied ? "Copied" : "Copy the link"}</button>
    </div>
  );
}

/** Makes a new link for somebody who has none yet or forgot the password. */
export function MakeLink({ to, name }: { to: string; name: string }) {
  const { busy, problem, send } = useSend();
  const [link, setLink] = useState("");
  if (link) return <div style={{ flexBasis: "100%" }}><LinkBox link={link} name={name} /></div>;
  return (
    <>
      <button type="button" className="second" disabled={busy} onClick={async () => setLink((await send<{ link: string }>(to))?.link ?? "")}>Make a sign-in link</button>
      {problem && <p className="notice" role="alert" style={{ flexBasis: "100%", margin: 0 }}>{problem.message}</p>}
    </>
  );
}
