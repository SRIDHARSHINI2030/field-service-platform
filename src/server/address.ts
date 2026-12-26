import "server-only";
import { isIP } from "node:net";

/**
 * The network address of the person. Every proxy writes the address that called it at the end of this
 * header, so only the entries of the own proxies can be trusted. Anything before them could be made up.
 */
export function addressOf(request: Request) {
  const own = Number(process.env.PROXIES ?? 1);
  const found = (request.headers.get("x-forwarded-for") ?? "").split(",").at(-own)?.trim().replace(/^::ffff:/, "") ?? "";
  return isIP(found) ? found : "0.0.0.0";
}
