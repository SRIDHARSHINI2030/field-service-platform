import type pg from "pg";

export interface Outcome {
  ok: boolean;
  code: string;
  /** How long the answer took, and what the database said. */
  ms: number;
  message: string;
}

/**
 * Lets several people act at the same moment. All transactions are open before any of them does
 * something, and each one ends as soon as it has its answer. "act" gives false if nothing was changed.
 * Somebody's message always leaves first, so with "round" the people take turns at that. The card company
 * has no key, because it does not sign in.
 */
export async function together(web: pg.Pool, people: { key: string | null; act: (db: pg.PoolClient) => Promise<boolean> }[], round = 0): Promise<Outcome[]> {
  const clients = await Promise.all(people.map(() => web.connect()));
  try {
    for (const [i, client] of clients.entries()) {
      await client.query("begin");
      const { key } = people[i]!;
      if (key) await client.query("select app.begin_work($1)", [key]);
    }
    const act = async (i: number): Promise<Outcome> => {
      const client = clients[i]!;
      const start = performance.now();
      try {
        const ok = await people[i]!.act(client);
        await client.query("commit");
        return { ok, code: "", ms: performance.now() - start, message: "" };
      } catch (error) {
        const { code = "", message, detail = "", constraint } = error as pg.DatabaseError;
        await client.query("rollback");
        return { ok: false, code: constraint ?? code, ms: performance.now() - start, message: `${message} ${detail}` };
      }
    };
    const turn = clients.map((_, i) => (i + round) % clients.length);
    const answers = await Promise.all(turn.map(act));
    return clients.map((_, i) => answers[turn.indexOf(i)]!);
  } finally {
    for (const client of clients) client.release();
  }
}
