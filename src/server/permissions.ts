export type Role = "owner" | "dispatcher" | "technician" | "customer";
export type Who = Role | "visitor";

/**
 * Who may open which page and send what. A page or route that is missing here does not compile, and a
 * test compares this list with the files in src/app.
 */
export const PERMISSIONS = {
  "PAGE /": ["visitor", "owner", "dispatcher", "technician", "customer"],
  "PAGE /sign-in": ["visitor", "owner", "dispatcher", "technician", "customer"],
  "PAGE /start": ["visitor", "owner", "dispatcher", "technician", "customer"],
  "PAGE /account": ["owner", "dispatcher", "technician", "customer"],
  "PAGE /board": ["owner", "dispatcher"],
  "PAGE /jobs/[id]": ["owner", "dispatcher"],
  "PAGE /search": ["owner", "dispatcher"],
  "PAGE /overview": ["owner"],
  "PAGE /loans": ["owner"],
  "PAGE /people": ["owner"],
  "PAGE /settings": ["owner"],
  "PAGE /customers/new": ["dispatcher"],
  "PAGE /customers/[id]": ["owner", "dispatcher"],
  "PAGE /customers/[id]/new-job": ["dispatcher"],
  "PAGE /day": ["technician"],
  "PAGE /day/[id]": ["technician"],
  "PAGE /visits": ["customer"],
  "PAGE /visits/new": ["customer"],
  "PAGE /quotes/[id]": ["customer"],
  "PAGE /invoices/[id]": ["customer"],
  "PAGE /invoices": ["owner", "dispatcher"],
  "PAGE /messages": ["owner", "dispatcher"],

  "POST /api/sign-in": ["visitor", "owner", "dispatcher", "technician", "customer"],
  "POST /api/sign-out": ["owner", "dispatcher", "technician", "customer"],
  "POST /api/start": ["visitor", "owner", "dispatcher", "technician", "customer"],
  "POST /api/start/look": ["visitor", "owner", "dispatcher", "technician", "customer"],
  "POST /api/account": ["owner", "dispatcher", "technician", "customer"],
  "GET /api/board": ["owner", "dispatcher"],
  "POST /api/bookings": ["dispatcher"],
  "POST /api/jobs/[id]/move": ["dispatcher"],
  "POST /api/jobs/[id]/take-back": ["dispatcher"],
  "POST /api/jobs/[id]/cancel": ["dispatcher"],
  "POST /api/jobs/[id]/reopen": ["dispatcher"],
  "POST /api/loans": ["owner"],
  "POST /api/loans/[id]/end": ["owner"],
  "POST /api/people": ["owner"],
  "POST /api/people/[id]": ["owner"],
  "POST /api/people/[id]/link": ["owner"],
  "POST /api/people/[id]/on": ["owner"],
  "POST /api/people/[id]/off": ["owner"],
  "POST /api/settings/branches/[id]": ["owner"],
  "POST /api/settings/parts": ["owner"],
  "POST /api/settings/parts/[id]": ["owner"],
  "POST /api/customers": ["dispatcher"],
  "POST /api/customers/[id]": ["dispatcher"],
  "POST /api/customers/[id]/link": ["dispatcher"],
  "POST /api/customers/[id]/jobs": ["dispatcher"],
  "POST /api/visits": ["customer"],
  "POST /api/jobs/[id]/start": ["technician"],
  "POST /api/jobs/[id]/finish": ["technician"],
  "POST /api/jobs/[id]/quote": ["dispatcher"],
  "POST /api/quotes/[id]/send": ["dispatcher"],
  "POST /api/quotes/[id]/drop": ["dispatcher"],
  "POST /api/quotes/[id]/phone": ["dispatcher"],
  "POST /api/quotes/[id]/open": ["customer"],
  "POST /api/quotes/[id]/answer": ["customer"],
  "GET /api/quotes/[id]/pdf": ["owner", "dispatcher", "customer"],
  "POST /api/invoices/[id]/lines": ["dispatcher"],
  "POST /api/invoices/[id]/send": ["dispatcher"],
  "POST /api/invoices/[id]/replace": ["dispatcher"],
  "POST /api/invoices/[id]/received": ["dispatcher"],
  "POST /api/invoices/[id]/not-paid": ["dispatcher"],
  "POST /api/invoices/[id]/pay": ["customer"],
  "GET /api/invoices/[id]/pdf": ["owner", "dispatcher", "customer"],
  // Anyone can call this one, but only a message with the card company's signature is read.
  "POST /api/card-messages": ["visitor", "owner", "dispatcher", "technician", "customer"],
  // Whoever runs the website asks these two. They tell nothing but yes or no.
  "GET /api/alive": ["visitor", "owner", "dispatcher", "technician", "customer"],
  "GET /api/ready": ["visitor", "owner", "dispatcher", "technician", "customer"],
} as const satisfies Record<string, readonly Who[]>;

export type Route = keyof typeof PERMISSIONS;
export type Page = Extract<Route, `PAGE ${string}`>;
export type Action = Exclude<Route, Page>;

export const mayUse = (who: Who, route: Route) => (PERMISSIONS[route] as readonly Who[]).includes(who);

export const HOME: Record<Role, string> = { owner: "/overview", dispatcher: "/board", technician: "/day", customer: "/visits" };
