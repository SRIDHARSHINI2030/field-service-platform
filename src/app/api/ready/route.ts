import { hasReachedDatabase } from "@/server/database";

export const dynamic = "force-dynamic";

/** Says that this copy may get visitors. */
export const GET = async () => ((await hasReachedDatabase()) ? new Response("ready") : new Response("The database has not answered yet.", { status: 503 }));
