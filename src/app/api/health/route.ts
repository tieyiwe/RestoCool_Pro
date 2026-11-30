import { sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { dbAwake, getDb } from "@/db";

export const dynamic = "force-dynamic";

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
  const started = Date.now();
  try {
    await getDb().execute(sql`select 1`);
    return NextResponse.json({ status: "ok", db: "ok", latencyMs: Date.now() - started, version }, { headers: { "cache-control": "no-store" } });
  } catch {
    return NextResponse.json({ status: "degraded", db: "error" }, { status: 503 });
  }
}
