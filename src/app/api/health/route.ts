import { sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { dbAwake, getDb } from "@/db";

export const dynamic = "force-dynamic";

let lastCheck: { at: number; status: number; body: Record<string, unknown> } | null = null;

/**
 * Liveness for health checks, uptime monitors and the offline banner. It does NOT touch the
 * database by default: a monitor pinging every few minutes would otherwise keep the database awake
 * day and night (Replit bills the hours it is awake). `?db=1` also checks the database.
 */
export async function GET(req: Request) {
  const version = process.env.REPLIT_DEPLOYMENT_ID ?? "dev";
  if (new URL(req.url).searchParams.get("db") !== "1") {
    return NextResponse.json({ status: "ok", db: dbAwake() ? "awake" : "sleeping", version }, { headers: { "cache-control": "no-store" } });
  }
  // Public address: anyone calling it in a loop must not keep the database awake. One real check
  // per minute; calls in between get that result.
  if (lastCheck && Date.now() - lastCheck.at < 60_000) return NextResponse.json(lastCheck.body, { status: lastCheck.status, headers: { "cache-control": "no-store" } });
  const started = Date.now();
  try {
    await getDb().execute(sql`select 1`);
    lastCheck = { at: Date.now(), status: 200, body: { status: "ok", db: "ok", latencyMs: Date.now() - started, version } };
  } catch {
    lastCheck = { at: Date.now(), status: 503, body: { status: "degraded", db: "error", version } };
  }
  return NextResponse.json(lastCheck.body, { status: lastCheck.status, headers: { "cache-control": "no-store" } });
}
