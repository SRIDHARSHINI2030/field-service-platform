export type Role = "owner" | "dispatcher" | "technician" | "customer";
export type Who = Role | "visitor";

/**
 * Who may open which page and send what. A page or route that is missing here does not compile, and a
 * test compares this list with the files in src/app.
 */
export const PERMISSIONS = {
  "PAGE /": ["visitor", "owner", "dispatcher", "technician", "customer"],
  "PAGE /sign-in": ["visitor", "owner", "dispatcher", "technician", "customer"],
  "PAGE /board": ["owner", "dispatcher"],
  "PAGE /jobs/[id]": ["owner", "dispatcher"],
  "PAGE /search": ["owner", "dispatcher"],
  "PAGE /loans": ["owner"],
  "PAGE /day": ["technician"],
  "PAGE /day/[id]": ["technician"],
  "PAGE /visits": ["customer"],
  "PAGE /visits/new": ["customer"],

  "POST /api/sign-in": ["visitor", "owner", "dispatcher", "technician", "customer"],
  "POST /api/sign-out": ["owner", "dispatcher", "technician", "customer"],
  "GET /api/board": ["owner", "dispatcher"],
  "POST /api/bookings": ["dispatcher"],
  "POST /api/jobs/[id]/move": ["dispatcher"],
  "POST /api/jobs/[id]/take-back": ["dispatcher"],
  "POST /api/jobs/[id]/cancel": ["dispatcher"],
  "POST /api/jobs/[id]/reopen": ["dispatcher"],
  "POST /api/loans": ["owner"],
  "POST /api/loans/[id]/end": ["owner"],
  "POST /api/visits": ["customer"],
  "POST /api/jobs/[id]/start": ["technician"],
  "POST /api/jobs/[id]/finish": ["technician"],
} as const satisfies Record<string, readonly Who[]>;

export type Route = keyof typeof PERMISSIONS;
export type Page = Extract<Route, `PAGE ${string}`>;
export type Action = Exclude<Route, Page>;

export const mayUse = (who: Who, route: Route) => (PERMISSIONS[route] as readonly Who[]).includes(who);

export const HOME: Record<Role, string> = { owner: "/board", dispatcher: "/board", technician: "/day", customer: "/visits" };
