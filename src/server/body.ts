import "server-only";

/** Reads what was sent as text, or gives null if it is longer than the limit. What the sender says about the length is not trusted. */
export async function readText(request: Request, limit: number) {
  if (!request.body) return "";
  const parts: Uint8Array[] = [];
  let size = 0;
  for await (const part of request.body) {
    size += part.length;
    if (size > limit) return null;
    parts.push(part);
  }
  return Buffer.concat(parts).toString("utf8");
}
