import "./_env";
import { execFileSync } from "node:child_process";
import { mkdirSync, readdirSync, rmSync, statSync } from "node:fs";
import path from "node:path";

/**
 * Database backup, run on deploy before the migrations (and on demand: `npm run db:backup`).
 * On deploy (`--if-due`) it is skipped when a backup less than 12 hours old already exists for the
 * same set of migrations: republishing several times a day no longer re-dumps and re-uploads the
 * whole database each time (App Storage bills uploads and storage). A new migration always gets a
 * fresh backup first. The file name carries the migration count: restocool-<date>-m<count>.dump.
 * pg_dump (custom format, compressed) of the whole database, kept in Replit Object Storage under
 * backups/ on Replit, in .data/backups locally. The 14 most recent are kept.
 * Restore: see docs/BACKUP.md (`npm run db:restore -- <name>`).
 * Never blocks a deploy: on failure it says so and exits with an error code the caller ignores.
 */
const KEEP = 14;
const DUE_MS = 12 * 3600_000;
const ifDue = process.argv.includes("--if-due");
const migrations = readdirSync(path.join(process.cwd(), "drizzle")).filter((f) => f.endsWith(".sql")).length;

/** « restocool-2026-11-30T08-00-00-m36.dump » → its date and migration count. */
function parse(name: string): { at: number; m: number | null } | null {
  const x = /restocool-(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})-(\d{2})(?:-m(\d+))?\.dump$/.exec(name);
  if (!x) return null;
  return { at: Date.parse(`${x[1]}T${x[2]}:${x[3]}:${x[4]}Z`), m: x[5] ? Number(x[5]) : null };
}

/** A recent backup already covers this deploy. */
function covered(names: string[]): string | null {
  const latest = names.map((n) => ({ n, p: parse(n) })).filter((x) => x.p).sort((a, b) => b.p!.at - a.p!.at)[0];
  if (!latest || Date.now() - latest.p!.at > DUE_MS || latest.p!.m !== migrations) return null;
  return latest.n;
}
const url = process.env.DATABASE_URL;
if (!url) {
  console.error("✗ Backup: DATABASE_URL is not set.");
  process.exit(1);
}

async function main() {
  const onReplit = Boolean(process.env.REPL_ID) && process.env.STORAGE_DRIVER !== "local";
  if (ifDue) {
    let names: string[] = [];
    if (onReplit) {
      const { Client } = await import("@replit/object-storage");
      const list = await new Client().list({ prefix: "backups/" });
      if (list.ok) names = list.value.map((o) => o.name);
    } else {
      const dir = path.join(process.cwd(), ".data", "backups");
      try {
        names = readdirSync(dir);
      } catch {
        names = [];
      }
    }
    const recent = covered(names);
    if (recent) {
      console.log(`✓ Backup skipped: ${recent} is less than 12 h old and covers the same migrations.`);
      return;
    }
  }
  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  const name = `backups/restocool-${stamp}-m${migrations}.dump`;
  const local = path.join(process.cwd(), ".data", name);
  mkdirSync(path.dirname(local), { recursive: true });
  // --no-owner/--no-acl: restorable into another database user (Replit dev/prod differ).
  execFileSync("pg_dump", ["--format=custom", "--no-owner", "--no-acl", `--file=${local}`, url!], { stdio: ["ignore", "ignore", "inherit"] });
  const size = statSync(local).size;

  if (onReplit) {
    const { Client } = await import("@replit/object-storage");
    const client = new Client();
    const up = await client.uploadFromFilename(name, local);
    if (!up.ok) throw new Error(`upload failed: ${up.error.message}`);
    rmSync(local, { force: true });
    const list = await client.list({ prefix: "backups/" });
    if (list.ok) {
      const old = list.value.map((o) => o.name).filter((n) => n.startsWith("backups/restocool-")).sort().slice(0, -KEEP);
      for (const n of old) await client.delete(n);
    }
    console.log(`✓ Backup saved to Object Storage: ${name} (${Math.round(size / 1024)} KB, last ${KEEP} kept).`);
  } else {
    const dir = path.dirname(local);
    const old = readdirSync(dir).filter((f) => f.startsWith("restocool-")).sort().slice(0, -KEEP);
    for (const f of old) rmSync(path.join(dir, f), { force: true });
    console.log(`✓ Backup saved: .data/${name} (${Math.round(size / 1024)} KB, last ${KEEP} kept).`);
  }
}

main().catch((err) => {
  console.error(`✗ Backup failed: ${err instanceof Error ? err.message : err}`);
  process.exitCode = 1;
});
