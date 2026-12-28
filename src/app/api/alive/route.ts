export const dynamic = "force-dynamic";

/** Says that this copy of the website still answers. Whoever runs it starts a new one when this stops. */
export const GET = () => new Response("alive");
