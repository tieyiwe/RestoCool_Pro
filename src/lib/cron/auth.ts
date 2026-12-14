import { createHash, timingSafeEqual } from "node:crypto";

/** Compare the cron bearer token without leaking a byte-by-byte timing signal. */
export function isCronAuthorized(request: Request): boolean {
  const secret = process.env.CRON_SECRET;
  const match = /^Bearer ([^\s]+)$/i.exec(request.headers.get("authorization") ?? "");
  if (!secret || !match || match[1]!.length > 4096) return false;

  const expected = createHash("sha256").update(secret, "utf8").digest();
  const received = createHash("sha256").update(match[1]!, "utf8").digest();
  return timingSafeEqual(expected, received);
}

export function cronUnauthorized(): Response {
  return Response.json({ error: "unauthorized" }, { status: 401, headers: { "Cache-Control": "no-store" } });
}
