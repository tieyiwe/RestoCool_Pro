import { cronUnauthorized, isCronAuthorized } from "@/lib/cron/auth";
import { runScheduledSweeps } from "@/lib/cron/sweeps";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(request: Request): Promise<Response> {
  if (!isCronAuthorized(request)) return cronUnauthorized();
  try {
    const result = await runScheduledSweeps();
    return Response.json({ ok: true, completed: result.completed }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Cron sweeps failed", error);
    return Response.json({ error: "sweeps_failed" }, { status: 500, headers: { "Cache-Control": "no-store" } });
  }
}

export async function GET(request: Request): Promise<Response> {
  if (!isCronAuthorized(request)) return cronUnauthorized();
  return new Response(null, { status: 405, headers: { Allow: "POST", "Cache-Control": "no-store" } });
}
