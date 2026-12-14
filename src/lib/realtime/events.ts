import type { DB } from "@/db";
import { publish } from "./bus";

/**
 * Domain events used for in-process cache invalidation. User-facing live data is fetched by
 * permission-checked JSON endpoints; these events are not sent over a persistent connection.
 */
export type RtEvent =
  | { k: "order"; r: string; o: string; s: string | null; d: string | null }
  | { k: "session"; r: string; s: string }
  | { k: "menu"; r: string }
  /** Someone asked to join the team, or a request was decided (staff screens only). */
  | { k: "join"; r: string }
  /** A message from the RestoCool team (r = a restaurant id, or « * » for many): staff screens only. */
  | { k: "notice"; r: string }
  /** A reservation was asked for, changed or cancelled (staff screens only, never customers). */
  | { k: "reservation"; r: string };

type Executor = Pick<DB, "execute">;

/** Publishes only in this instance, after the surrounding transaction commits. */
export async function notify(db: Executor, ev: RtEvent): Promise<void> {
  void db;
  publish(ev);
}
