import { sql } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { closeDb, dbAwake, getDb, inBackground } from "@/db";
import { subscribeBus } from "@/lib/realtime/bus";
import { notify, type RtEvent } from "@/lib/realtime/events";

const hasDb = Boolean(process.env.DATABASE_URL);

/** Live events travel in memory: sent after commit, dropped on rollback, no database connection kept. */
describe.skipIf(!hasDb)("in-process live events", () => {
  afterAll(() => closeDb());
  const r = "00000000-0000-4000-8000-00000000b005";

  it("an event outside a transaction goes out at once", async () => {
    const got: Array<RtEvent | null> = [];
    const off = subscribeBus((ev) => got.push(ev));
    await notify(getDb(), { k: "menu", r });
    off();
    expect(got).toEqual([{ k: "menu", r }]);
  });

  it("inside a transaction: held until the commit, dropped on rollback", async () => {
    const got: Array<RtEvent | null> = [];
    const off = subscribeBus((ev) => got.push(ev));
    await getDb().transaction(async (tx) => {
      await notify(tx, { k: "session", r, s: "a" });
      await tx.execute(sql`select 1`);
      expect(got).toEqual([]); // not before the commit
    });
    expect(got).toEqual([{ k: "session", r, s: "a" }]);
    await expect(
      getDb().transaction(async (tx) => {
        await notify(tx, { k: "session", r, s: "b" });
        throw new Error("rollback");
      }),
    ).rejects.toThrow("rollback");
    off();
    expect(got).toEqual([{ k: "session", r, s: "a" }]);
  });

  it("knows when the database was just used", async () => {
    await getDb().execute(sql`select 1`);
    expect(dbAwake()).toBe(true);
    expect(dbAwake(4 * 60_000, Date.now() + 10 * 60_000)).toBe(false);
  });

  it("background work (statistics, sweeps) does not count as use", async () => {
    await getDb().execute(sql`select 1`);
    await new Promise((r) => setTimeout(r, 120));
    expect(dbAwake(100)).toBe(false);
    // Two queries in a row, the second on a fresh connection too: neither marks the database used.
    await inBackground(async () => {
      await getDb().execute(sql`select 1`);
      await Promise.all([getDb().execute(sql`select 1`), getDb().execute(sql`select 2`), getDb().execute(sql`select 3`)]);
    });
    expect(dbAwake(100)).toBe(false);
    await getDb().execute(sql`select 1`);
    expect(dbAwake(100)).toBe(true);
  });
});
