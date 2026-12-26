import type { Metadata } from "next";
import Link from "next/link";
import * as z from "zod";
import { Header } from "@/components/header";
import { forPage } from "@/server/page";
import { AddPerson } from "./add-person";
import { PersonRow, type Person } from "./person-row";

export const metadata: Metadata = { title: "People" };

const search = z.object({ branch: z.coerce.number().int().positive().max(32767).optional().catch(undefined) });

export default async function PeoplePage({ searchParams }: PageProps<"/people">) {
  const wanted = search.parse(await searchParams);
  const { me, data } = await forPage("PAGE /people", async (db) => {
    const branches = (await db.query<{ id: number; name: string }>("select id, name from branch order by id")).rows;
    const branch = branches.find(({ id }) => id === wanted.branch) ?? branches[0]!;
    const people = await db.query<Person>(
      `select id, name, email, role, active, has_password as "hasPassword" from app_user
       where branch_id = $1 and role in ('dispatcher', 'technician') order by active desc, role, name`,
      [branch.id],
    );
    return { branches, branch, people: people.rows };
  });
  const { branches, branch, people } = data;

  return (
    <>
      <Header me={me} />
      <main style={{ maxWidth: 760 }}>
        <h1>People</h1>
        <p className="quiet">Dispatchers and technicians. Customers get their account from the branch.</p>
        <nav className="chips" aria-label="Branch">
          {branches.map(({ id, name }) => (
            <Link key={id} className={id === branch.id ? "button" : "button second"} aria-current={id === branch.id ? "page" : undefined} href={`/people?branch=${id}`}>{name}</Link>
          ))}
        </nav>

        <h2>{branch.name}</h2>
        {people.length === 0 && <p className="quiet">Nobody yet.</p>}
        <ul className="cards">
          {people.map((person) => <PersonRow key={person.id} person={person} />)}
        </ul>

        <h2>Add somebody in {branch.name}</h2>
        <AddPerson key={branch.id} branchId={branch.id} />
      </main>
    </>
  );
}
