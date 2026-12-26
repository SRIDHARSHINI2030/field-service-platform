import "server-only";
import Stripe from "stripe";
import { Refused } from "./action";
import { withoutPerson, type Database } from "./database";
import { invoiceById } from "./documents";

type Work = <T>(run: (db: Database) => Promise<T>) => Promise<T>;

const SMALLEST = 50; // The card company takes no payment under 50 cents.

/** Test keys come as sk_test_, rk_test_ and, for a temporary sandbox, rkcs_test_. */
export const isTestKey = (key: string) => /^[a-z]+_test_/.test(key);

let client: Stripe | undefined;

/** The card company. STRIPE_ADDRESS leads to the stand-in on this computer instead, for work and tests. */
function company() {
  const { STRIPE_KEY = "", STRIPE_ADDRESS } = process.env;
  if (!STRIPE_KEY) throw new Refused(503, "Card payment is not set up yet. Please call us to pay.");
  if (!isTestKey(STRIPE_KEY)) throw new Error("STRIPE_KEY is not a test key. This project must never move real money.");
  const other = STRIPE_ADDRESS ? new URL(STRIPE_ADDRESS) : null;
  client ??= new Stripe(STRIPE_KEY, {
    timeout: 10_000,
    maxNetworkRetries: 2,
    ...(other && { protocol: other.protocol === "http:" ? "http" : "https", host: other.hostname, port: other.port || undefined }),
  });
  return client;
}

/** Writes down what the card company says about a checkout. Safe to call again and again. */
async function settle(session: Stripe.Checkout.Session, notice?: { id: string; type: string }) {
  const state = session.payment_status === "paid" ? "paid" : session.status;
  const payment = typeof session.payment_intent === "string" ? session.payment_intent : session.payment_intent?.id;
  const { rows } = await withoutPerson<{ said: string }>("select app.settle_checkout($1, $2, $3, $4, $5, $6) as said", [
    session.id, state, payment ?? null, session.amount_total, notice?.id ?? null, notice?.type ?? null,
  ]);
  return rows[0]!.said;
}

const lastCheckout = async (db: Database, invoice: number) =>
  (await db.query<{ id: string; attempt: number; state: string }>("select id, attempt, state from checkout where invoice_id = $1 order by attempt desc limit 1", [invoice])).rows[0];

/**
 * Gives the address where the customer pays this invoice. There is never more than one open checkout for
 * an invoice, and the card company lets each be paid once. So pressing twice, or paying on the phone and on
 * the computer, cannot take the money twice.
 */
export async function openCheckout(work: Work, id: number, origin: string) {
  const { invoice, last, sentAt } = await work(async (db) => ({
    invoice: await invoiceById(db, id),
    last: await lastCheckout(db, id),
    sentAt: (await db.query<{ at: number }>("select extract(epoch from sent_at)::bigint as at from invoice where id = $1", [id])).rows[0]?.at,
  }));
  if (!invoice) throw new Refused(404, "This invoice was not found.");
  if (invoice.status !== "sent") throw new Refused(409, invoice.status === "paid" ? "This invoice is already paid." : "This invoice was canceled. Please do not pay it.");
  if (invoice.total < SMALLEST) throw new Refused(409, "This amount is too small for a card. Please call us.");

  try {
    let attempt = 1;
    if (last) {
      const before = await company().checkout.sessions.retrieve(last.id);
      if (before.status === "open" && before.url) return { url: before.url };
      await settle(before);
      if (before.status === "complete") return { url: `/invoices/${id}?back=1` };
      attempt = last.attempt + 1;
    }

    const words = `Invoice ${invoice.number}`;
    const session = await company().checkout.sessions.create(
      {
        mode: "payment",
        allowed_payment_method_types: ["card"],
        // Without this, Stripe also offers its wallet Link, and with it a bank payment and Klarna.
        wallet_options: { link: { display: "never" } },
        line_items: [{ quantity: 1, price_data: { currency: "usd", unit_amount: invoice.total, product_data: { name: words } } }],
        client_reference_id: invoice.number,
        payment_intent_data: { description: words },
        success_url: `${origin}/invoices/${id}?back=1`,
        cancel_url: `${origin}/invoices/${id}`,
      },
      // Two requests with this key give one checkout, even if both arrive at the same moment.
      { idempotencyKey: `invoice-${id}-${sentAt}-${attempt}` },
    );
    const kept = await work(async (db) => (await db.query<{ kept: boolean }>("select app.keep_checkout($1, $2, $3) as kept", [id, session.id, attempt])).rows[0]!.kept);
    if (!kept) {
      await company().checkout.sessions.expire(session.id).catch((error) => console.error("Checkout could not be closed", session.id, error));
      throw new Refused(409, "This invoice has just changed. Please load the page again.");
    }
    return { url: session.url! };
  } catch (error) {
    if (!(error instanceof Stripe.errors.StripeConnectionError)) throw error;
    console.error("Card company not reached", error.message);
    throw new Refused(503, "The card company cannot be reached right now. Nothing was charged. Please try again in a few minutes.");
  }
}

/** Asks the card company how the last checkout of an invoice ended, in case its message is late. */
export async function askAboutPayment(checkout: string) {
  await company().checkout.sessions.retrieve(checkout).then((session) => settle(session)).catch((error) => console.error("Payment could not be looked up", checkout, error));
}

export const checkoutToAskAbout = async (db: Database, invoice: number) => {
  const last = await lastCheckout(db, invoice);
  return last?.state === "open" ? last.id : null;
};

/** Closes the payment page of an invoice that was just canceled. If the customer has paid by then, the payment is written down for the office. */
export async function closeCheckout(checkout: string) {
  await company().checkout.sessions.expire(checkout).then((session) => settle(session)).catch(() => askAboutPayment(checkout));
}

/** Reads a message from the card company. Gives null if it is not signed by them, or older than five minutes. */
export function readMessage(text: string, signature: string | null) {
  try {
    return Stripe.webhooks.constructEvent(text, signature ?? "", process.env.STRIPE_WEBHOOK_SECRET ?? "");
  } catch {
    return null;
  }
}

export async function takeMessage(event: Stripe.Event) {
  if (event.livemode) throw new Error("A message about real money came in. This project must never move real money.");
  switch (event.type) {
    case "checkout.session.completed":
    case "checkout.session.async_payment_succeeded":
    case "checkout.session.async_payment_failed":
    case "checkout.session.expired":
      return settle(event.data.object, event);
    default:
      return "not needed";
  }
}
