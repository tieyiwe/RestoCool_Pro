import { afterEach, describe, expect, it } from "vitest";
import { isCronAuthorized } from "@/lib/cron/auth";

const previousSecret = process.env.CRON_SECRET;
const testSecret = "test-only-cron-secret-not-for-production";

afterEach(() => {
  if (previousSecret === undefined) delete process.env.CRON_SECRET;
  else process.env.CRON_SECRET = previousSecret;
});

describe("cron bearer authentication", () => {
  it("rejects missing configuration and invalid authorization headers", () => {
    delete process.env.CRON_SECRET;
    expect(isCronAuthorized(new Request("https://example.test/api/cron/sweeps"))).toBe(false);

    process.env.CRON_SECRET = testSecret;
    expect(isCronAuthorized(new Request("https://example.test/api/cron/sweeps"))).toBe(false);
    expect(isCronAuthorized(new Request("https://example.test/api/cron/sweeps", {
      headers: { Authorization: "Bearer wrong-secret" },
    }))).toBe(false);
  });

  it("accepts the configured bearer secret", () => {
    process.env.CRON_SECRET = testSecret;
    expect(isCronAuthorized(new Request("https://example.test/api/cron/sweeps", {
      headers: { Authorization: `Bearer ${testSecret}` },
    }))).toBe(true);
  });
});
