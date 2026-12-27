// Stands in for the card company while working and testing. It answers the few calls this project makes in
// the same way as Stripe does, shows a page with buttons in the place of the payment page, and sends the
// same signed messages. It never asks for a card.

import { createHmac, randomBytes } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { pathToFileURL } from "node:url";

interface Session {
  id: string; object: "checkout.session"; status: "open" | "complete" | "expired"; payment_status: "paid" | "unpaid"; payment_intent: string | null;
  amount_total: number; currency: string; client_reference_id: string | null; success_url: string; cancel_url: string; url: string | null;
  created: number; expires_at: number; livemode: false; name: string; onlyCard: boolean;
}
/** pages is where a visitor finds the payment pages, when that is not this computer. */
interface Options { port: number; key: string; secret: string; website: string; pages?: string }

// Stripe answers 400 for a setting it does not know. So does this, or a mistake would only show there.
const KNOWN = [
  "mode", "client_reference_id", "success_url", "cancel_url", "allowed_payment_method_types[0]", "wallet_options[link][display]", "payment_intent_data[description]",
  "line_items[0][quantity]", "line_items[0][price_data][currency]", "line_items[0][price_data][unit_amount]", "line_items[0][price_data][product_data][name]",
];

const newId = (kind: string) => `${kind}_test_${randomBytes(12).toString("hex")}`;
const seconds = () => Math.floor(Date.now() / 1000);
const escape = (text: string) => text.replace(/[&<>"]/g, (sign) => `&#${sign.charCodeAt(0)};`);

async function bodyOf(request: IncomingMessage) {
  let text = "";
  for await (const chunk of request) text += chunk;
  return text;
}

export function startStandIn({ port, key, secret, website, pages = `http://127.0.0.1:${port}/pay` }: Options) {
  const sessions = new Map<string, Session>();
  const answers = new Map<string, { asked: string; session?: Session }>();
  // Tests can hold the messages back and send them later, more than once and in another order.
  let hold = false;
  let down = false;
  const waiting: string[] = [];

  async function deliver(message: string) {
    const at = seconds();
    const signature = createHmac("sha256", secret).update(`${at}.${message}`).digest("hex");
    const answer = await fetch(`${website}/api/card-messages`, { method: "POST", headers: { "Content-Type": "application/json", "Stripe-Signature": `t=${at},v1=${signature}` }, body: message }).catch(() => null);
    console.log(`Message ${JSON.parse(message).type}: ${answer?.status ?? "website not reached"}`);
    return answer?.status ?? 0;
  }

  async function tell(type: string, session: Session) {
    const object = Object.fromEntries(Object.entries(session).filter(([field]) => field !== "name"));
    const message = JSON.stringify({ id: newId("evt"), object: "event", api_version: "2026-12-16.endive", created: seconds(), type, livemode: false, data: { object } });
    if (hold) waiting.push(message);
    else await deliver(message);
  }

  async function expire(session: Session) {
    session.status = "expired";
    session.url = null;
    await tell("checkout.session.expired", session);
  }

  const json = (response: ServerResponse, status: number, body: object) => response.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify(body));
  const fault = (response: ServerResponse, status: number, message: string, type = "invalid_request_error") => json(response, status, { error: { type, message } });

  async function create(request: IncomingMessage, response: ServerResponse) {
    const asked = await bodyOf(request);
    const form = new URLSearchParams(asked);
    const unknown = [...form.keys()].find((name) => !KNOWN.includes(name));
    if (unknown) return fault(response, 400, `Received unknown parameter: ${unknown}`);
    const amount = Number(form.get("line_items[0][price_data][unit_amount]"));
    if (!(amount >= 50)) return fault(response, 400, "The Checkout Session's total amount due must add up to at least $0.50 usd");

    const repeat = request.headers["idempotency-key"] as string | undefined;
    const before = repeat ? answers.get(repeat) : undefined;
    if (before) {
      if (before.asked !== asked) return fault(response, 400, "Keys for idempotent requests can only be used with the same parameters they were first used with.", "idempotency_error");
      if (!before.session) return fault(response, 409, "There is currently another in-progress request using this Idempotent Key.", "idempotency_error");
      return json(response, 200, before.session);
    }
    const entry: { asked: string; session?: Session } = { asked };
    if (repeat) answers.set(repeat, entry);
    await new Promise((done) => setTimeout(done, 30));
    const id = newId("cs");
    entry.session = {
      id, object: "checkout.session", status: "open", payment_status: "unpaid", payment_intent: null, amount_total: amount, currency: form.get("line_items[0][price_data][currency]")!,
      client_reference_id: form.get("client_reference_id"), success_url: form.get("success_url")!, cancel_url: form.get("cancel_url")!, url: `${pages}/${id}`,
      created: seconds(), expires_at: seconds() + 86_400, livemode: false, name: form.get("line_items[0][price_data][product_data][name]")!,
      onlyCard: form.get("wallet_options[link][display]") === "never",
    };
    sessions.set(id, entry.session);
    json(response, 200, entry.session);
  }

  function page(response: ServerResponse, session: Session | undefined, declined = false) {
    const amount = session && (session.amount_total / 100).toLocaleString("en-US", { style: "currency", currency: "USD" });
    const inside = !session ? "<h1>This payment page does not exist</h1>"
      : session.status !== "open" ? `<h1>${session.status === "complete" ? "This is already paid" : "This page has expired"}</h1><p><a href="${escape(session.cancel_url)}">Back to the website</a></p>`
      : `<h1>${escape(session.name)}: ${amount}</h1>${declined ? '<p role="alert"><strong>The test card was declined. Nothing was paid.</strong></p>' : ""}
         <form method="post"><button name="do" value="pay">Pay ${amount} with a test card</button><button name="do" value="decline">Try a card that is declined</button></form>${session.onlyCard ? "" : "<p>Also offered: Link, bank, Klarna</p>"}
         <p><a href="${escape(session.cancel_url)}">Go back without paying</a></p>`;
    response.writeHead(session ? 200 : 404, { "Content-Type": "text/html; charset=utf-8" }).end(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
      <title>Stand-in for the card company</title><style>body{font:16px/1.5 Arial,sans-serif;max-width:480px;margin:40px auto;padding:0 16px}p.about{padding:12px;border:2px dashed #59626d}button{display:block;width:100%;min-height:44px;margin:0 0 12px;font:inherit}h1{font-size:1.4rem}</style>
      <p class="about">Stand-in for the card company, for tests. There is no card and no money here.</p>${inside}</html>`);
  }

  const server = createServer(async (request, response) => {
    const { pathname } = new URL(request.url!, "http://127.0.0.1");
    const [, area = "", ...rest] = pathname.split("/");
    if (area === "v1") {
      if (down) return void request.socket.destroy();
      if (request.headers.authorization !== `Bearer ${key}`) return fault(response, 401, "Invalid API Key provided");
      if (pathname === "/v1/checkout/sessions" && request.method === "POST") return create(request, response);
      const session = sessions.get(rest[2] ?? "");
      if (!session || rest[1] !== "sessions") return fault(response, 404, `No such checkout.session: '${rest[2]}'`);
      if (request.method === "POST" && rest[3] === "expire") {
        if (session.status !== "open") return fault(response, 400, "Only Checkout Sessions with a status in [\"open\"] can be expired.");
        await expire(session);
      }
      return json(response, 200, session);
    }
    if (area === "pay") {
      const session = sessions.get(rest[0] ?? "");
      if (request.method !== "POST" || session?.status !== "open") return page(response, session);
      if (new URLSearchParams(await bodyOf(request)).get("do") !== "pay") return page(response, session, true);
      Object.assign(session, { status: "complete", payment_status: "paid", payment_intent: newId("pi"), url: null });
      // Like Stripe, it waits for the website's answer before it sends the customer back.
      await tell("checkout.session.completed", session);
      return response.writeHead(303, { Location: session.success_url }).end();
    }
    if (area === "test" && request.method === "POST") {
      const wish = JSON.parse((await bodyOf(request)) || "{}") as { hold?: boolean; down?: boolean; expire?: string; send?: { times: number; backwards: boolean } };
      if (wish.hold !== undefined) hold = wish.hold;
      if (wish.down !== undefined) down = wish.down;
      if (wish.expire && sessions.get(wish.expire)?.status === "open") await expire(sessions.get(wish.expire)!);
      const statuses: number[] = [];
      if (wish.send) {
        const all = wish.send.backwards ? waiting.toReversed() : waiting;
        for (let i = 0; i < wish.send.times; i++) for (const message of all) statuses.push(await deliver(message));
        waiting.length = 0;
      }
      return json(response, 200, { waiting, statuses });
    }
    response.writeHead(404).end();
  });
  server.listen(port, "127.0.0.1");
  return server;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const { STRIPE_ADDRESS, STRIPE_KEY, STRIPE_WEBHOOK_SECRET, SITE_ADDRESS = "http://localhost:3000" } = process.env;
  if (!STRIPE_ADDRESS || !STRIPE_KEY || !STRIPE_WEBHOOK_SECRET) throw new Error("STRIPE_ADDRESS, STRIPE_KEY and STRIPE_WEBHOOK_SECRET must be set");
  startStandIn({ port: Number(new URL(STRIPE_ADDRESS).port), key: STRIPE_KEY, secret: STRIPE_WEBHOOK_SECRET, website: SITE_ADDRESS });
  console.log(`The stand-in for the card company runs at ${STRIPE_ADDRESS}. Leave this window open.`);
}
