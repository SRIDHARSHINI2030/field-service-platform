import "server-only";
import { Refused } from "./action";

// Set for the build and the start of the live demo, and nowhere else.
export const isDemo = process.env.DEMO === "yes";
const password = process.env.DEMO_PASSWORD ?? "";

/** The accounts a visitor of the demo can choose from. They go through the same sign-in as everybody else. */
export const doors = isDemo
  ? [
      { who: "Dispatcher, Louisville", what: "Drag a job onto a technician. Then try to book the same technician twice at the same time.", email: "dispatcher1.louisville@example.com", password },
      { who: "Dispatcher, Nashville", what: "The same pages for another branch. Customers and jobs of Louisville cannot be found from here.", email: "dispatcher1.nashville@example.com", password },
      { who: "Technician", what: "The jobs of today, made for a phone. Start one and finish it, and the draft of the invoice is ready.", email: "technician1.louisville@example.com", password },
      { who: "Customer", what: "Pay an invoice with a test card, answer a quote or ask for a visit.", email: "customer1.louisville@example.com", password },
      { who: "Owner", what: "All five branches: what was billed and what is late, lending technicians, people and settings.", email: "owner@example.com", password },
    ]
  : null;

/** For the few things with which one visitor could lock out all the others until the data is made new. */
export function notInDemo() {
  if (isDemo) throw new Refused(403, "This is switched off in the demo, because all visitors share these accounts.");
}
