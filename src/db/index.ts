import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { AsyncLocalStorage } from "node:async_hooks";
import { Pool } from "pg";
import * as schema from "./schema";
import { withTxEvents } from "@/lib/realtime/bus";

export type DB = NodePgDatabase<typeof schema>;

const globalForDb = globalThis as unknown as { __rcPool?: Pool; __rcDb?: DB };

function createPool(): Pool {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set. Add it in Replit Secrets (Database pane).");
  const pool = new Pool({ connectionString: url, max: Number(process.env.DB_POOL_MAX ?? 10), idleTimeoutMillis: 10_000 });
  // Remember when the database was last used: background jobs only run while it is awake anyway.
  pool.on("acquire", () => {
    // Background work (statistics, sweeps) never counts as use: otherwise it would keep itself,
    // and the database, awake.
    if (background.getStore()) return;
    lastDbUse.at = Date.now();
  });
  return pool;
}

const background: AsyncLocalStorage<true> = ((globalThis as unknown as { __rcDbBg?: AsyncLocalStorage<true> }).__rcDbBg ??= new AsyncLocalStorage<true>());

/** Runs background database work (jobs, statistics) without marking the database as « in use ». */
export function inBackground<T>(run: () => Promise<T>): Promise<T> {
  return background.run(true, run);
}

const lastDbUse = ((globalThis as unknown as { __rcDbUse?: { at: number } }).__rcDbUse ??= { at: 0 });

/**
 * The database was used in the last few minutes, so it is awake (Replit suspends it 5 minutes after
 * the last query and bills the hours it is awake). Background work waits for such a moment rather
 * than waking it up.
 */
export function dbAwake(withinMs = 4 * 60_000, now = Date.now()) {
  return now - lastDbUse.at < withinMs;
}

/** Lazily created so `next build` works without a database. Reused across hot reloads. */
export function getDb(): DB {
  if (!globalForDb.__rcDb) {
    globalForDb.__rcPool ??= createPool();
    const db = drizzle(globalForDb.__rcPool, { schema });
    // Live events written inside a transaction go out only once it has committed.
    const transaction = db.transaction.bind(db);
    db.transaction = ((fn, config) => withTxEvents(() => transaction(fn, config))) as typeof db.transaction;
    globalForDb.__rcDb = db;
  }
  return globalForDb.__rcDb;
}

export async function closeDb(): Promise<void> {
  await globalForDb.__rcPool?.end();
  globalForDb.__rcPool = undefined;
  globalForDb.__rcDb = undefined;
}

export { schema };
