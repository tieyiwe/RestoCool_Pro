import { setErrorSink } from "./lib/log";
import { recordError } from "./lib/platform/errors";
import { getPlatformSettings } from "./lib/platform/settings";
import { startTrafficClock } from "./lib/usage/presence";
import { dbAwake, getDb, inBackground } from "./db";
import { processDeletions } from "./lib/restaurants/deletion";
import { sweepOrphanMedia } from "./lib/storage/gc";
import { sweepAllStale } from "./lib/seating/sessions";
import { sweepReservations } from "./lib/reservations";
import { reconcilePayments } from "./payments/service";
import { log } from "./lib/log";

/** Node-only start-up work (database access): never bundled for the edge runtime. */
export function startNode() {
  setErrorSink((msg, data) => {
    const err = data && Object.values(data).find((v) => v instanceof Error);
    void recordError(err instanceof Error ? `${msg}: ${err.message}` : msg, null, data ? { keys: Object.keys(data) } : undefined);
  });
  void getPlatformSettings().catch(() => {});
  startTrafficClock();
  // While this Autoscale instance is awake, and only when the database is already awake (it is billed
  // by the hours it is awake): no scheduler needed. Pages and public endpoints also sweep their own
  // business when they load, and the backup runs at start-up when one is due (scripts/serve.mjs).
  // The /api/cron/* routes stay available for an external scheduler (CRON_SECRET) but nothing needs them.
  const g = globalThis as unknown as { __rcJobs?: ReturnType<typeof setInterval>; __rcJobLast?: Record<string, number> };
  if (!g.__rcJobs) {
    const last = (g.__rcJobLast ??= {});
    const due = (name: string, everyMs: number, now: number) => {
      if (now - (last[name] ?? 0) < everyMs) return false;
      last[name] = now;
      return true;
    };
    const warn = (what: string) => (err: unknown) => log.warn(what, { error: err instanceof Error ? err.message : String(err) });
    g.__rcJobs = setInterval(() => {
      const now = Date.now();
      if (!dbAwake(4 * 60_000, now)) return;
      const db = getDb();
      // Background: these queries never count as use (the database still sleeps on time).
      void inBackground(async () => {
        // Tables and rooms left « occupied », online payments left pending, reservations past their time.
        if (due("sweeps", 10 * 60_000, now)) {
          await Promise.all([sweepAllStale(db).catch(warn("seating.sweep_failed")), reconcilePayments(db).catch(warn("payments.reconcile_failed")), sweepReservations(db).catch(warn("reservations.sweep_failed"))]);
        }
        // Business deletions: carried out after 72 h once confirmed, purged after the 10 days to restore.
        if (due("deletions", 30 * 60_000, now)) await processDeletions(db).catch(warn("deletion.process_failed"));
        // Unused photos (replaced, deleted dishes, picked but never saved): once a day.
        if (due("media-gc", 24 * 3600_000, now)) await sweepOrphanMedia(db).catch(warn("media.gc_failed"));
      });
    }, 60_000);
    g.__rcJobs.unref?.();
  }
}

export async function reportRequestError(err: unknown, path: string, context: { routePath?: string; routeType?: string }, method: string) {
  const e = err as { message?: string; digest?: string };
  // Next's own redirects / not-found are not errors.
  if (typeof e?.digest === "string" && /^NEXT_(REDIRECT|NOT_FOUND|HTTP_ERROR)/.test(e.digest)) return;
  await recordError(e?.message ?? String(err), context.routePath ?? path.split("?")[0] ?? null, { method, type: context.routeType ?? null, digest: e?.digest ?? null });
}
