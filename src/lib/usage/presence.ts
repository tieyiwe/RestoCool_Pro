import "server-only";
import { createHash } from "node:crypto";
import { sql } from "drizzle-orm";
import { dbAwake, getDb, inBackground } from "@/db";
import { trafficMinutes, trafficVisitors } from "@/db/schema";
import { log } from "@/lib/log";
import type { Device, Os } from "./device";
import { usageDay } from "./track";

export type Audience = "owner" | "manager" | "staff" | "customer" | "visitor";
export const AUDIENCES: Audience[] = ["owner", "manager", "staff", "customer", "visitor"];
export const DEVICES: Device[] = ["phone", "tablet", "desktop"];

type Entry = { audience: Audience; device: Device; os: Os; standalone: boolean; restaurantId: string | null; at: number };
type VisitorRow = typeof trafficVisitors.$inferInsert;
type State = {
  live: Map<string, Entry>;
  seenToday: Set<string>;
  day: string;
  timer: ReturnType<typeof setInterval> | null;
  lastActivity: number;
  prunedDay: string;
  /** Counted in memory, written in one go while the database is awake (see flushTraffic). */
  minutes: Map<string, { minute: Date; audience: string; device: string; n: number }>;
  visitors: VisitorRow[];
  oldest: number;
};

/** Best-effort screen presence for this instance; Autoscale instances do not share process memory. */
const g = globalThis as unknown as { __rcPresence?: State };
const state: State = (g.__rcPresence ??= { live: new Map(), seenToday: new Set(), day: usageDay(), timer: null, lastActivity: 0, prunedDay: "", minutes: new Map(), visitors: [], oldest: 0 });
state.lastActivity ??= 0;
state.prunedDay ??= "";
state.minutes ??= new Map();
state.visitors ??= [];
state.oldest ??= 0;

/** Counts not written yet are kept at most this long when the database stays asleep. */
const MAX_BUFFER_MS = 6 * 3600_000;

/** Open screens ping every 5 minutes (BEAT_MS in components/usage/beat.tsx): « live » = a ping in the last 6. */
export const BEAT_MINUTES = 5;
export const LIVE_MS = (BEAT_MINUTES + 1) * 60_000;

/**
 * Someone used RestoCool recently (a screen pinged, or the server answered a request). Background
 * jobs only run then: at night, with nobody on the platform, the database can go to sleep, which is
 * what Replit bills by. Everything those jobs do is also done when a page loads.
 */
export function markActivity(now = Date.now()) {
  state.lastActivity = now;
}
export function recentlyActive(windowMs = 20 * 60_000, now = Date.now()) {
  return now - state.lastActivity < windowMs;
}

/** Anonymous key: a hash, never the raw id. */
export const visitorKey = (raw: string) => createHash("sha256").update(`rc-visitor:${raw}`).digest("base64url").slice(0, 22);

/** A heartbeat: keep the person in « live now » and count them once per day. */
export function touchPresence(key: string, e: Omit<Entry, "at">) {
  const now = Date.now();
  state.lastActivity = now;
  state.live.set(`${key}:${e.audience}`, { ...e, at: now });
  // Never let the map grow without bound (bots…): drop the oldest entries.
  if (state.live.size > 50_000) prune(now);
  const day = usageDay();
  if (day !== state.day) {
    state.day = day;
    state.seenToday.clear();
  }
  const seen = `${key}:${e.audience}`;
  if (!state.seenToday.has(seen)) {
    state.seenToday.add(seen);
    // Written with the minute counts, while the database is awake anyway.
    if (state.visitors.length < 20_000) {
      state.visitors.push({ day, visitor: key, audience: e.audience, device: e.device, os: e.os, standalone: e.standalone, restaurantId: e.restaurantId });
      state.oldest ||= now;
    }
  }
}

function prune(now = Date.now()) {
  for (const [k, v] of state.live) if (now - v.at > LIVE_MS) state.live.delete(k);
}

export type LiveSnapshot = {
  total: number;
  byAudience: Record<Audience, number>;
  byDevice: Record<Device, number>;
  byOs: Record<string, number>;
  installed: number;
  byRestaurant: Map<string, { team: number; customers: number }>;
};

export function livePresence(): LiveSnapshot {
  prune();
  const byAudience = Object.fromEntries(AUDIENCES.map((a) => [a, 0])) as Record<Audience, number>;
  const byDevice = Object.fromEntries(DEVICES.map((d) => [d, 0])) as Record<Device, number>;
  const byOs: Record<string, number> = {};
  const byRestaurant = new Map<string, { team: number; customers: number }>();
  let installed = 0;
  for (const e of state.live.values()) {
    byAudience[e.audience]++;
    byDevice[e.device]++;
    byOs[e.os] = (byOs[e.os] ?? 0) + 1;
    if (e.standalone) installed++;
    if (e.restaurantId) {
      const r = byRestaurant.get(e.restaurantId) ?? { team: 0, customers: 0 };
      if (e.audience === "customer") r.customers++;
      else if (e.audience !== "visitor") r.team++;
      byRestaurant.set(e.restaurantId, r);
    }
  }
  return { total: state.live.size, byAudience, byDevice, byOs, installed, byRestaurant };
}

/** Every minute: count how many were live, by audience × device, in memory. */
export function countTrafficMinute(now = new Date()) {
  const minute = new Date(Math.floor(now.getTime() / 60_000) * 60_000);
  prune(now.getTime());
  for (const e of state.live.values()) {
    const k = `${minute.getTime()}|${e.audience}|${e.device}`;
    const row = state.minutes.get(k) ?? { minute, audience: e.audience, device: e.device, n: 0 };
    row.n++;
    state.minutes.set(k, row);
  }
  if (state.minutes.size && !state.oldest) state.oldest = now.getTime();
}

/**
 * Writes the counted minutes and visitors (kept 120 / 400 days). Called every minute but only
 * writes while the database is awake for other reasons, or when counts have waited 6 hours: the
 * statistics never wake the database by themselves (Replit bills the hours it is awake).
 */
export async function flushTraffic({ force = false, now = new Date() } = {}) {
  if (!state.minutes.size && !state.visitors.length) return;
  if (!force && !dbAwake() && now.getTime() - state.oldest < MAX_BUFFER_MS) return;
  const rows = [...state.minutes.values()];
  const visitors = state.visitors;
  state.minutes = new Map();
  state.visitors = [];
  state.oldest = 0;
  const db = getDb();
  try {
    for (let i = 0; i < rows.length; i += 500) {
      await db.insert(trafficMinutes).values(rows.slice(i, i + 500)).onConflictDoUpdate({ target: [trafficMinutes.minute, trafficMinutes.audience, trafficMinutes.device], set: { n: sql`excluded.n` } });
    }
    for (let i = 0; i < visitors.length; i += 500) {
      const chunk = visitors.slice(i, i + 500);
      // One row can point to a business deleted meanwhile: then write the others one by one.
      await db
        .insert(trafficVisitors)
        .values(chunk)
        .onConflictDoNothing()
        .catch(async () => {
          for (const v of chunk) await db.insert(trafficVisitors).values({ ...v, restaurantId: null }).onConflictDoNothing().catch(() => {});
        });
    }
  } catch (err) {
    log.warn("traffic.flush.failed", { error: err instanceof Error ? err.message : String(err) });
    return;
  }
  const day = usageDay(now);
  if (state.prunedDay !== day) {
    state.prunedDay = day;
    // Once a day: keep 120 days of minutes and 400 days of visitors.
    await db.delete(trafficMinutes).where(sql`${trafficMinutes.minute} < now() - interval '120 days'`);
    await db.delete(trafficVisitors).where(sql`${trafficVisitors.day} < (now() - interval '400 days')::date`);
    // Console page views (« pages opened ») are only useful for a few months; every real change
    // stays in the audit log for good. Less data stored = smaller database bill.
    await db.execute(sql`delete from audit_log where action = 'admin.viewed' and created_at < now() - interval '180 days'`);
    // Short-lived technical records, long after they stopped mattering (the database is billed per
    // stored GiB, history included). Business records (orders, payments, attendance, reservations,
    // reviews, audit of changes) are never touched.
    for (const q of [
      sql`delete from shared_carts where created_at < now() - interval '60 days'`,
      sql`delete from staff_sessions where coalesce(ended_at, expires_at) < now() - interval '90 days'`,
      sql`delete from join_requests where status <> 'pending' and coalesce(decided_at, updated_at) < now() - interval '90 days'`,
      sql`delete from app_errors where resolved_at is not null and last_at < now() - interval '90 days'`,
      sql`delete from payment_webhook_events where processed_at is not null and received_at < now() - interval '365 days'`,
    ]) {
      await db.execute(q).catch((err) => log.warn("prune.failed", { error: err instanceof Error ? err.message : String(err) }));
    }
  }
}

/** Kept for the tests: count this minute and write it right away. */
export async function flushTrafficMinute(now = new Date()) {
  countTrafficMinute(now);
  await flushTraffic({ force: true, now });
}

export function startTrafficClock() {
  if (state.timer) return;
  state.timer = setInterval(() => {
    countTrafficMinute();
    inBackground(() => flushTraffic()).catch((err) => log.warn("traffic.flush.failed", { error: err instanceof Error ? err.message : String(err) }));
  }, 60_000);
  state.timer.unref?.();
}

/** Tests only. */
export function resetPresence() {
  state.live.clear();
  state.seenToday.clear();
  state.minutes = new Map();
  state.visitors = [];
  state.oldest = 0;
}
