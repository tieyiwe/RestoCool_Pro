import { AsyncLocalStorage } from "node:async_hooks";
import type { RtEvent } from "./events";

/**
 * Live events inside the server process. RestoCool runs as one long-lived process (Reserved VM),
 * and every write goes through it, so events travel in memory: no database connection stays open
 * for them, and the database can go to sleep while screens are open (Replit bills the database by
 * the hours it is awake). `REALTIME_PG=1` switches back to Postgres LISTEN/NOTIFY, for the day the
 * app runs as several processes.
 *
 * Events written inside a transaction are held until it commits (like NOTIFY), and dropped if it
 * rolls back: screens never re-fetch before the change is visible.
 */
export type BusListener = (ev: RtEvent | null) => void;

type Pending = { events: RtEvent[]; done: boolean };
const g = globalThis as unknown as { __rcBus?: { listeners: Set<BusListener>; tx: AsyncLocalStorage<Pending> } };
const bus = (g.__rcBus ??= { listeners: new Set(), tx: new AsyncLocalStorage<Pending>() });

export const usePgRealtime = () => process.env.REALTIME_PG === "1";

export function publish(ev: RtEvent) {
  const pending = bus.tx.getStore();
  if (pending && !pending.done) {
    pending.events.push(ev);
    return;
  }
  for (const l of [...bus.listeners]) {
    try {
      l(ev);
    } catch {
      /* one broken stream never stops the others */
    }
  }
}

export function subscribeBus(fn: BusListener): () => void {
  bus.listeners.add(fn);
  return () => {
    bus.listeners.delete(fn);
  };
}

/** Runs a transaction; its events go out once it has committed. Nested calls join the outer one. */
export async function withTxEvents<T>(run: () => Promise<T>): Promise<T> {
  if (bus.tx.getStore()) return run();
  const pending: Pending = { events: [], done: false };
  const result = await bus.tx.run(pending, run);
  pending.done = true;
  for (const ev of pending.events) publish(ev);
  return result;
}

/** Tests: how many screens are listening. */
export const busListeners = () => bus.listeners.size;
