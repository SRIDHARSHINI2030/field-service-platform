"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { Fault, faulty } from "@/components/fault";
import { LinkBox } from "@/components/link-box";
import { useSend } from "@/components/use-send";

export function AddPerson({ branchId }: { branchId: number }) {
  const router = useRouter();
  const form = useRef<HTMLFormElement>(null);
  const { busy, problem, send } = useSend();
  const [added, setAdded] = useState<{ name: string; link: string } | null>(null);

  return (
    <form
      className="form"
      noValidate
      ref={form}
      onSubmit={async (event) => {
        event.preventDefault();
        setAdded(null);
        const values = new FormData(event.currentTarget);
        const made = await send<{ link: string }>("/api/people", { name: values.get("name"), email: values.get("email"), role: values.get("role") ?? undefined, branchId });
        if (made) {
          setAdded({ name: String(values.get("name")), link: made.link });
          form.current?.reset();
          router.refresh();
        }
      }}
    >
      {problem && <p className="notice" role="alert">{problem.message}</p>}
      {added && <LinkBox link={added.link} name={added.name} />}
      <fieldset {...faulty(problem, "role")}>
        <legend>What does the person do?</legend>
        <div className="chips">
          <label><input type="radio" name="role" value="technician" />Technician</label>
          <label><input type="radio" name="role" value="dispatcher" />Dispatcher</label>
        </div>
        <Fault problem={problem} field="role" />
      </fieldset>
      <div>
        <label htmlFor="name">Name</label>
        <input id="name" name="name" maxLength={100} autoComplete="off" {...faulty(problem, "name")} />
        <Fault problem={problem} field="name" />
      </div>
      <div>
        <label htmlFor="email">Email</label>
        <input id="email" name="email" type="email" maxLength={200} autoComplete="off" {...faulty(problem, "email")} />
        <Fault problem={problem} field="email" />
      </div>
      <button disabled={busy} style={{ justifySelf: "start" }}>{busy ? "Saving" : "Add and make a sign-in link"}</button>
    </form>
  );
}
