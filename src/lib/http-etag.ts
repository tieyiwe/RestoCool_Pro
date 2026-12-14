import { createHash } from "node:crypto";

/** Send conditional JSON for visible polling endpoints; unchanged bodies return a zero-body 304. */
export function conditionalJson(request: Request, value: unknown): Response {
  const body = JSON.stringify(value);
  const etag = `"${createHash("sha256").update(body).digest("base64url")}"`;
  const headers = new Headers({
    "Cache-Control": "private, no-cache, must-revalidate",
    "Content-Type": "application/json; charset=utf-8",
    ETag: etag,
    Vary: "Cookie",
  });
  const tags = (request.headers.get("if-none-match") ?? "").split(",").map((tag) => tag.trim());
  if (tags.includes("*") || tags.some((tag) => tag.replace(/^W\//, "") === etag)) {
    return new Response(null, { status: 304, headers });
  }
  return new Response(body, { status: 200, headers });
}
