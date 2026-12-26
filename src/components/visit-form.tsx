"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Fault, faulty } from "./fault";
import { useSend } from "./use-send";

const PARTS = [["morning", "Morning"], ["afternoon", "Afternoon"], ["any", "Any time"]] as const;

interface Props {
  to: string;
  back: string;
  kinds: { id: number; name: string }[];
  today: string;
  requestKey: string;
  words: { kind: string; details: string; day: string; send: string };
}

/** A customer fills this in alone, or the office does it during a phone call. */
export function VisitForm({ to, back, kinds, today, requestKey, words }: Props) {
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
        const sent = await send(to, {
          kindId: kind ? Number(kind) : undefined,
          details: form.get("details"),
          wantedOn: form.get("wantedOn"),
          wantedPart: form.get("wantedPart"),
          requestKey: key,
        });
        if (sent) {
          router.push(back);
          router.refresh();
        }
      }}
    >
      {problem && <p className="notice" role="alert">{problem.message}</p>}
      <fieldset {...faulty(problem, "kindId")}>
        <legend>{words.kind}</legend>
        <div className="chips">
          {kinds.map((kind) => <label key={kind.id}><input type="radio" name="kindId" value={kind.id} />{kind.name}</label>)}
        </div>
        <Fault problem={problem} field="kindId" />
      </fieldset>
      <div>
        <label htmlFor="details">{words.details}</label>
        <textarea id="details" name="details" maxLength={1000} {...faulty(problem, "details")} />
        <Fault problem={problem} field="details" />
      </div>
      <div>
        <label htmlFor="wantedOn">{words.day}</label>
        <input id="wantedOn" name="wantedOn" type="date" min={today} defaultValue={today} {...faulty(problem, "wantedOn")} />
        <Fault problem={problem} field="wantedOn" />
      </div>
      <fieldset>
        <legend>What time of day?</legend>
        <div className="chips">
          {PARTS.map(([value, name]) => <label key={value}><input type="radio" name="wantedPart" value={value} defaultChecked={value === "any"} />{name}</label>)}
        </div>
      </fieldset>
      <button disabled={busy}>{busy ? "Sending" : words.send}</button>
    </form>
  );
}
