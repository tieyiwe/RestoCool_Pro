import { spawn } from "node:child_process";
import { cronUnauthorized, isCronAuthorized } from "@/lib/cron/auth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 900;

function runBackup(): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn("npm", ["run", "db:backup"], {
      cwd: process.cwd(),
      env: process.env,
      stdio: "inherit",
    });
    child.once("error", reject);
    child.once("close", (code, signal) => {
      if (code === 0) resolve();
      else reject(new Error(`Backup command exited (${code ?? signal ?? "unknown"}).`));
    });
  });
}

export async function POST(request: Request): Promise<Response> {
  if (!isCronAuthorized(request)) return cronUnauthorized();
  try {
    await runBackup();
    return Response.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Cron backup failed", error);
    return Response.json({ error: "backup_failed" }, { status: 500, headers: { "Cache-Control": "no-store" } });
  }
}

export async function GET(request: Request): Promise<Response> {
  if (!isCronAuthorized(request)) return cronUnauthorized();
  return new Response(null, { status: 405, headers: { Allow: "POST", "Cache-Control": "no-store" } });
}
