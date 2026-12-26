"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Fault, faulty } from "@/components/fault";
import { useSend } from "@/components/use-send";

const PARTS = [["morning", "Morning"], ["afternoon", "Afternoon"], ["any", "Any time"]] as const;

export function VisitForm({ kinds, today, requestKey }: { kinds: { id: number; name: string }[]; today: string; requestKey: string }) {
  const router = useRouter();
  const { busy, problem, send } = useSend();
  // One key for as long as this form is open, also if the page is drawn again in between.
  const [key] = useState(requestKey);

  return (
    <form
      className="form"
      noValidate
      onSubmit={async (event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        const kind = form.get("kindId");
        const sent = await send("/api/visits", {
          kindId: kind ? Number(kind) : undefined,
          details: form.get("details"),
          wantedOn: form.get("wantedOn"),
          wantedPart: form.get("wantedPart"),
          requestKey: key,
        });
        if (sent) {
          router.push("/visits");
          router.refresh();
        }
      }}
    >
      {problem && <p className="notice" role="alert">{problem.message}</p>}
      <fieldset {...faulty(problem, "kindId")}>
        <legend>What is wrong?</legend>
        <div className="chips">
          {kinds.map((kind) => <label key={kind.id}><input type="radio" name="kindId" value={kind.id} />{kind.name}</label>)}
        </div>
        <Fault problem={problem} field="kindId" />
      </fieldset>
      <div>
        <label htmlFor="details">Tell us more</label>
        <textarea id="details" name="details" maxLength={1000} {...faulty(problem, "details")} />
        <Fault problem={problem} field="details" />
      </div>
      <div>
        <label htmlFor="wantedOn">Which day suits you?</label>
        <input id="wantedOn" name="wantedOn" type="date" min={today} defaultValue={today} {...faulty(problem, "wantedOn")} />
        <Fault problem={problem} field="wantedOn" />
      </div>
      <fieldset>
        <legend>What time of day?</legend>
        <div className="chips">
          {PARTS.map(([value, name]) => <label key={value}><input type="radio" name="wantedPart" value={value} defaultChecked={value === "any"} />{name}</label>)}
        </div>
      </fieldset>
      <button disabled={busy}>{busy ? "Sending" : "Send request"}</button>
    </form>
  );
}
