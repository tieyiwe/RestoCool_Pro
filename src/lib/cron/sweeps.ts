import { getDb } from "@/db";
import { processDeletions } from "@/lib/restaurants/deletion";
import { sweepReservations } from "@/lib/reservations";
import { sweepAllStale } from "@/lib/seating/sessions";
import { reconcilePayments } from "@/payments/service";

/** Run the same idempotent maintenance jobs used by the best-effort in-process scheduler. */
export async function runScheduledSweeps(): Promise<{ completed: string[] }> {
  const db = getDb();
  const completed: string[] = [];
  const failures: Error[] = [];
  const jobs: Array<[string, () => Promise<unknown>]> = [
    ["stale_sessions", () => sweepAllStale(db)],
    ["payment_reconciliation", () => reconcilePayments(db)],
    ["reservations", () => sweepReservations(db)],
    ["deletions", () => processDeletions(db)],
  ];

  for (const [name, run] of jobs) {
    try {
      await run();
      completed.push(name);
    } catch (error) {
      failures.push(new Error(`${name} failed`, { cause: error }));
    }
  }

  if (failures.length) throw new AggregateError(failures, "One or more scheduled sweeps failed");
  return { completed };
}
