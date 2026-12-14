import "server-only";
import { and, eq, inArray, lt, sql } from "drizzle-orm";
import type { DB } from "@/db";
import { media } from "@/db/schema";
import { log } from "@/lib/log";
import { getStore } from "./index";

/**
 * Object Storage clean-up (App Storage bills every stored GiB each month). Photos are uploaded as
 * soon as they are picked, and nothing removed the old ones when a dish photo, a logo or a cover
 * was replaced, a dish deleted, or a picked photo never saved.
 *
 * Safe by construction: only uploads recorded in `media` are considered, only after 24 hours, and
 * a key is kept as soon as it appears ANYWHERE it can be used (dishes, logo, cover, promotions,
 * business settings). If either the photo or its thumbnail is used, both are kept.
 */
const KEY_RE = /r\/[0-9a-f-]{36}\/[A-Za-z0-9_-]{16,64}(?:-t)?\.(?:webp|jpg|png)/g;
const GRACE_MS = 24 * 3600_000;
const BATCH = 200;

async function usedKeys(db: DB): Promise<Set<string>> {
  const rows = await db.execute<{ t: string | null }>(sql`
    select concat_ws(' ', photo_url, thumb_url) t from menu_items where photo_url is not null or thumb_url is not null
    union all select concat_ws(' ', logo_url, cover_url, settings::text) from restaurants
    union all select p::text from promotions p`);
  const used = new Set<string>();
  for (const r of rows.rows) for (const k of (r.t ?? "").matchAll(KEY_RE)) used.add(k[0]);
  return used;
}

/** Deletes unused uploads older than 24 h (at most BATCH per run). Returns how many were removed. */
export async function sweepOrphanMedia(db: DB, now = new Date()): Promise<number> {
  const used = await usedKeys(db);
  const old = await db
    .select({ id: media.id, fullKey: media.fullKey, thumbKey: media.thumbKey })
    .from(media)
    .where(lt(media.createdAt, new Date(now.getTime() - GRACE_MS)))
    .limit(5000);
  const orphans = old.filter((m) => !used.has(m.fullKey) && !used.has(m.thumbKey)).slice(0, BATCH);
  if (!orphans.length) return 0;
  const store = getStore();
  const removed: string[] = [];
  for (const m of orphans) {
    try {
      await store.delete(m.fullKey);
      await store.delete(m.thumbKey);
      removed.push(m.id);
    } catch (err) {
      log.warn("media.gc_failed", { key: m.fullKey, error: err instanceof Error ? err.message : String(err) });
    }
  }
  if (removed.length) await db.delete(media).where(inArray(media.id, removed));
  log.info("media.gc", { removed: removed.length });
  return removed.length;
}

/** Before a business is removed for good: delete its stored photos (its rows go with the cascade). */
export async function deleteBusinessMedia(db: DB, restaurantId: string): Promise<number> {
  const rows = await db.select({ fullKey: media.fullKey, thumbKey: media.thumbKey }).from(media).where(and(eq(media.restaurantId, restaurantId)));
  const store = getStore();
  for (const m of rows) {
    await store.delete(m.fullKey).catch(() => {});
    await store.delete(m.thumbKey).catch(() => {});
  }
  return rows.length;
}
