import "server-only";
import { Client } from "pg";
import { log } from "@/lib/log";
import { subscribeBus, usePgRealtime } from "./bus";
import { CHANNEL, parseEvent, type RtEvent } from "./events";

/** Receives every live event, or `null` once when the LISTEN connection is lost. */
type Listener = (ev: RtEvent | null) => void;
type State = { client: Client | null; connecting: Promise<void> | null; listeners: Set<Listener>; retry: number; idleTimer?: ReturnType<typeof setTimeout> | null };

// One LISTEN connection per server process, shared by every open stream (kept across hot reloads).
const g = globalThis as unknown as { __rcRealtime?: State };
const state: State = (g.__rcRealtime ??= { client: null, connecting: null, listeners: new Set(), retry: 0 });

async function connect(): Promise<void> {
  if (state.client || state.connecting) return state.connecting ?? undefined;
  state.connecting = (async () => {
    const client = new Client({ connectionString: process.env.DATABASE_URL });
    client.on("notification", (msg) => {
      if (msg.channel !== CHANNEL) return;
      const ev = parseEvent(msg.payload);
      if (ev) for (const l of state.listeners) l(ev);
    });
    const drop = (err?: unknown) => {
      if (state.client !== client) return;
      state.client = null;
      log.warn("realtime.listen.lost", { error: err instanceof Error ? err.message : String(err ?? "end") });
      client.end().catch(() => {});
      // Reconnect while someone is listening; screens fall back to polling meanwhile.
      if (state.listeners.size > 0) setTimeout(() => void connect().catch(() => {}), Math.min(30_000, 1000 * 2 ** state.retry++));
      // Open streams would otherwise stay « live » but silent: tell them, so they close and the
      // screens poll until they reconnect.
      for (const l of [...state.listeners]) l(null);
    };
    client.on("error", drop);
    client.on("end", () => drop());
    try {
      await client.connect();
      await client.query(`LISTEN ${CHANNEL}`);
    } catch (err) {
      client.end().catch(() => {});
      throw err;
    }
    state.client = client;
    state.retry = 0;
  })().finally(() => {
    state.connecting = null;
  });
  return state.connecting;
}

/** Subscribe to every live event of this process. Returns the unsubscribe function. */
export async function subscribe(fn: Listener): Promise<() => void> {
  // Default: events travel in memory, no database connection (see bus.ts).
  if (!usePgRealtime()) return subscribeBus(fn);
  state.listeners.add(fn);
  if (state.idleTimer) {
    clearTimeout(state.idleTimer);
    state.idleTimer = null;
  }
  try {
    await connect();
  } catch (err) {
    log.warn("realtime.listen.failed", { error: err instanceof Error ? err.message : String(err) });
  }
  return () => {
    state.listeners.delete(fn);
    // Nobody listening for a minute: close the LISTEN connection so the database can sleep.
    if (state.listeners.size === 0 && !state.idleTimer) {
      state.idleTimer = setTimeout(() => {
        state.idleTimer = null;
        if (state.listeners.size > 0 || !state.client) return;
        const c = state.client;
        state.client = null;
        c.removeAllListeners("end");
        c.removeAllListeners("error");
        c.on("error", () => {});
        c.end().catch(() => {});
      }, 60_000);
      state.idleTimer.unref?.();
    }
  };
}

export function listening(): boolean {
  if (!usePgRealtime()) return true;
  return state.client !== null;
}
