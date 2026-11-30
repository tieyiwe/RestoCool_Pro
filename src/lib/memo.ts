import "server-only";
import { subscribeBus } from "@/lib/realtime/bus";

/**
 * Small in-memory cache for public, read-mostly data (directory, home page lists, sitemap, AI
 * files). Search engines and AI crawlers fetch these at any hour; without it each fetch would wake
 * the database (Replit bills the hours it is awake). One server process: the cache is emptied as
 * soon as a business changes its menu or page (live « menu » event), otherwise it expires after
 * its time-to-live. Production only: in development and tests every request reads the database.
 */
type Entry = { at: number; ttl: number; value: Promise<unknown> };
const g = globalThis as unknown as { __rcMemo?: Map<string, Entry>; __rcMemoWatch?: boolean };
const store = (g.__rcMemo ??= new Map());

if (!g.__rcMemoWatch) {
  g.__rcMemoWatch = true;
  subscribeBus((ev) => {
    if (ev && ev.k === "menu") store.clear();
  });
}

const enabled = () => process.env.NODE_ENV === "production" && process.env.RC_MEMO !== "0";

export function memo<T>(key: string, ttlMs: number, load: () => Promise<T>): Promise<T> {
  if (!enabled()) return load();
  const now = Date.now();
  const hit = store.get(key);
  if (hit && now - hit.at < hit.ttl) return hit.value as Promise<T>;
  const value = load();
  store.set(key, { at: now, ttl: ttlMs, value });
  // A failed load is never kept.
  value.catch(() => {
    if (store.get(key)?.value === value) store.delete(key);
  });
  if (store.size > 2000) {
    for (const [k, e] of store) if (now - e.at >= e.ttl) store.delete(k);
    if (store.size > 2000) store.clear();
  }
  return value;
}

/** Forget cached public data (a business was published, featured, renamed…). */
export function forgetMemo(prefix = "") {
  if (!prefix) return store.clear();
  for (const k of store.keys()) if (k.startsWith(prefix)) store.delete(k);
}
