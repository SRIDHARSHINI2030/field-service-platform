"use client";

import { leaveTo } from "./leave";
import { useSend } from "./use-send";

export function SignOut() {
  const { busy, send } = useSend();
  return (
    <button
      className="second"
      disabled={busy}
      onClick={async () => {
        if (await send("/api/sign-out")) leaveTo("/sign-in");
      }}
    >
      Sign out
    </button>
  );
}
