import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import * as z from "zod";
import { addressOf } from "./address";
import { readText } from "./body";
import { work, type Database, type Me } from "./database";
import { mayUse, type Action } from "./permissions";
import { sessionKey } from "./session";
import { toId } from "./page";

/** An answer the person can do something about. Everything else is a fault and only goes to the log. */
export class Refused extends Error {
  readonly status: 400 | 401 | 403 | 404 | 409 | 413 | 429 | 503;
  readonly extra: object;

  constructor(status: Refused["status"], message: string, extra: object = {}) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}

interface Call<Input> {
  input: Input;
  id: number;
  /** The address of this website as the browser sees it, for example https://example.com. */
  origin: string;
  /** The network address of the person. */
  address: string;
  /** Runs one transaction as the person signed in. */
  work: <T>(run: (db: Database, me: Me) => Promise<T>) => Promise<T>;
}

// The longest form, a quote with 50 lines, has about 20,000 characters.
const LONGEST = 100_000;

const readJson = async (request: Request) => {
  const text = await readText(request, LONGEST);
  if (text === null) throw new Refused(413, "This is too long.");
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
};

// Next.js gives no params at all to a route without a [part] in its address.
type Context = { params: Promise<{ id?: string }> | undefined };

/**
 * Every route in src/app/api is made with this. In this order it checks where the request comes from,
 * who sends it, whether they may, and what they sent.
 */
export function action<Schema extends z.ZodType>(route: Action, schema: Schema, run: (call: Call<z.infer<Schema>>) => Promise<object | Response>) {
  return async (request: NextRequest, context: Context) => {
    try {
      // A form on another website could send a request with this person's cookie.
      const origin = request.headers.get("origin");
      if (request.method !== "GET" && (!origin || new URL(origin).host !== request.headers.get("host"))) {
        throw new Refused(403, "This request did not come from this website.");
      }

      const key = await sessionKey();
      const me = key ? await work(key, async (_, person) => person) : null;
      if (!mayUse(me?.role ?? "visitor", route)) {
        throw me ? new Refused(403, "Your account cannot do this.") : new Refused(401, "Please sign in again.");
      }

      const params = await context.params;
      const id = params?.id === undefined ? 0 : toId(params.id);
      if (id === null) throw new Refused(404, "This was not found.");

      const sent = request.method === "GET" ? Object.fromEntries(request.nextUrl.searchParams) : await readJson(request);
      const input = schema.safeParse(sent);
      if (!input.success) {
        throw new Refused(400, "Please check the marked fields.", { fields: z.flattenError(input.error).fieldErrors, where: input.error.issues[0]!.path });
      }

      const answer = await run({
        input: input.data,
        id,
        origin: origin ?? request.nextUrl.origin,
        address: addressOf(request),
        work: async (inside) => {
          const result = await work(key ?? "", async (db, person) => ({ value: await inside(db, person) }));
          if (!result) throw new Refused(401, "Please sign in again.");
          return result.value;
        },
      });
      if (answer instanceof Response) return answer;
      return NextResponse.json(answer, { headers: { "Cache-Control": "no-store" } });
    } catch (error) {
      if (error instanceof Refused) {
        return NextResponse.json({ message: error.message, ...error.extra }, { status: error.status });
      }
      console.error(route, error);
      return NextResponse.json({ message: "Something went wrong on our side. Nothing was saved." }, { status: 500 });
    }
  };
}
