import { eq, inArray } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
process.env.STORAGE_DRIVER = "local";

const { closeDb, getDb } = await import("@/db");
const { media, menuCategories, menuItems, restaurants } = await import("@/db/schema");
const { createRestaurantForUser } = await import("@/lib/restaurants/provision");
const { getStore, mediaUrl } = await import("@/lib/storage");
const { sweepOrphanMedia, deleteBusinessMedia } = await import("@/lib/storage/gc");

const hasDb = Boolean(process.env.DATABASE_URL);

/** Unused uploads are removed from the store; anything used anywhere, or recent, is kept. */
describe.skipIf(!hasDb)("Object Storage clean-up (database + local store)", () => {
  let rid: string;
  const key = (n: string, t = "") => `r/${rid}/gc${n}${"x".repeat(16)}${t}.webp`;
  const exists = async (k: string) => (await getStore().get(k)) !== null;
  const upload = async (n: string, ageHours: number) => {
    const full = key(n);
    const thumb = key(n, "-t");
    await getStore().put(full, Buffer.from("img"));
    await getStore().put(thumb, Buffer.from("img"));
    await getDb().insert(media).values({ restaurantId: rid, kind: "item", fullKey: full, thumbKey: thumb, bytes: 6, width: 1, height: 1, createdAt: new Date(Date.now() - ageHours * 3600_000) });
    return { full, thumb };
  };

  beforeAll(async () => {
    const r = await createRestaurantForUser(getDb(), { clerkUserId: "it-media-gc" }, { name: "Maquis Photos GC", city: "Ouagadougou" });
    rid = r.id;
  });
  afterAll(async () => {
    await getDb().delete(restaurants).where(inArray(restaurants.id, [rid]));
    await closeDb();
  });

  it("keeps dish photos, logos (even when only the full image is used) and recent uploads; removes the rest", async () => {
    const db = getDb();
    const dish = await upload("a", 48);
    const logo = await upload("b", 48);
    const orphan = await upload("c", 48);
    const fresh = await upload("d", 1);
    const [cat] = await db.insert(menuCategories).values({ restaurantId: rid, name: { fr: "Plats" } }).returning();
    await db.insert(menuItems).values({ restaurantId: rid, categoryId: cat!.id, name: { fr: "Tô" }, price: 500, photoUrl: mediaUrl(dish.full), thumbUrl: mediaUrl(dish.thumb) });
    await db.update(restaurants).set({ logoUrl: mediaUrl(logo.full) }).where(eq(restaurants.id, rid));

    expect(await sweepOrphanMedia(db)).toBeGreaterThanOrEqual(1);
    for (const k of [dish.full, dish.thumb, logo.full, logo.thumb, fresh.full, fresh.thumb]) expect(await exists(k)).toBe(true);
    expect(await exists(orphan.full)).toBe(false);
    expect(await exists(orphan.thumb)).toBe(false);
    expect(await db.select().from(media).where(eq(media.fullKey, orphan.full))).toHaveLength(0);
  });

  it("removes every photo of a business that is purged for good", async () => {
    const kept = await upload("e", 48);
    expect(await deleteBusinessMedia(getDb(), rid)).toBeGreaterThan(0);
    expect(await exists(kept.full)).toBe(false);
  });
});
