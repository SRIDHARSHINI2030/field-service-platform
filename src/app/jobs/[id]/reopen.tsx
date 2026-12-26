"use client";

import { useRouter } from "next/navigation";
import { useSend } from "@/components/use-send";

export function Reopen({ jobId }: { jobId: number }) {
  const router = useRouter();
  const { busy, problem, send } = useSend();
  return (
    <>
      <button className="second" disabled={busy} onClick={async () => { if (await send(`/api/jobs/${jobId}/reopen`)) router.refresh(); }}>
        Put back in “To book”
      </button>
      {problem && <p className="notice" role="alert">{problem.message}</p>}
    </>
  );
}
