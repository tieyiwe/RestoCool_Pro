import { describe, expect, it } from "vitest";
import { conditionalJson } from "@/lib/http-etag";

describe("conditionalJson", () => {
  it("returns a bodyless 304 when the client already has the current representation", async () => {
    const value = { orders: [{ id: "order-1", status: "ready" }] };
    const first = conditionalJson(new Request("https://example.test/api/orders"), value);
    const etag = first.headers.get("ETag");

    expect(first.status).toBe(200);
    expect(etag).toBeTruthy();
    expect(await first.json()).toEqual(value);

    const next = conditionalJson(
      new Request("https://example.test/api/orders", { headers: { "If-None-Match": etag! } }),
      value,
    );
    expect(next.status).toBe(304);
    expect(await next.text()).toBe("");
  });
});
