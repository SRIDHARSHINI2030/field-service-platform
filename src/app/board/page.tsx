import type { Metadata } from "next";
import Link from "next/link";
import * as z from "zod";
import { Header } from "@/components/header";
import { addDays, showLongDay } from "@/lib/show";
import { loadBoard } from "@/server/board";
import { forPage } from "@/server/page";
import { Board } from "./board";

export const metadata: Metadata = { title: "Board" };

const search = z.object({
  day: z.iso.date().optional().catch(undefined),
  branch: z.coerce.number().int().positive().max(32767).optional().catch(undefined),
  job: z.coerce.number().int().positive().optional().catch(undefined),
});

export default async function BoardPage({ searchParams }: PageProps<"/board">) {
  const wanted = search.parse(await searchParams);
  const { me, data: board } = await forPage("PAGE /board", (db) => loadBoard(db, wanted));
  const link = (day: string, branch = board.branch.id) => `/board?branch=${branch}&day=${day}`;

  return (
    <>
      <Header me={me} />
      <main>
        <div className="top">
          <div>
            <h1>{showLongDay(board.day)}</h1>
            {board.branches.length === 1 && <span className="quiet">{board.branch.name}</span>}
          </div>
          <nav aria-label="Day" className="chips">
            <Link className="button second" href={link(addDays(board.day, -1))}>Day before</Link>
            <Link className="button second" href={link(board.today)}>Today</Link>
            <Link className="button second" href={link(addDays(board.day, 1))}>Next day</Link>
          </nav>
        </div>
        {board.branches.length > 1 && (
          <nav aria-label="Branch" className="chips" style={{ marginTop: 12 }}>
            {board.branches.map(({ id, name }) => (
              <Link key={id} className={id === board.branch.id ? "button" : "button second"} aria-current={id === board.branch.id ? "page" : undefined} href={link(board.day, id)}>
                {name}
              </Link>
            ))}
          </nav>
        )}
        <Board key={`${board.branch.id} ${board.day} ${wanted.job}`} first={board} canChange={me.role === "dispatcher"} firstJob={wanted.job ?? null} />
      </main>
    </>
  );
}
