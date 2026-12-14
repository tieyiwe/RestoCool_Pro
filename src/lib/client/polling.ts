"use client";

import { recentlyUsed } from "./activity";

export const LIVE_POLL_MS = 5_000;

/**
 * How often to really ask the server: every `intervalMs` while someone used the screen in the last
 * 15 minutes, every minute after that, and every 10 minutes once nobody touched it for 2 hours (a
 * kitchen tablet left on overnight). Each check reads the database, which Replit bills by the hours
 * it is awake and which only sleeps after 5 minutes without a query. Showing the screen again always
 * checks at once.
 */
export function pollEvery(intervalMs: number): number {
  if (recentlyUsed(15 * 60_000)) return intervalMs;
  if (recentlyUsed(2 * 3600_000)) return Math.max(intervalMs, 60_000);
  return Math.max(intervalMs, 10 * 60_000);
}

/** Poll immediately and every interval while visible; stop polling while hidden or unmounted. */
export function startVisiblePolling(run: () => void | Promise<void>, intervalMs = LIVE_POLL_MS): () => void {
  let timer: number | null = null;
  let lastRun = 0;
  let running = false;
  let stopped = false;
  let rerunWhenIdle = false;

  const tick = (force = false) => {
    if (stopped || running || document.visibilityState !== "visible") return;
    if (!force && Date.now() - lastRun < pollEvery(intervalMs) - 250) return;
    lastRun = Date.now();
    running = true;
    void Promise.resolve()
      .then(run)
      .catch(() => {
        // The caller owns network/error state; a failed request should not stop later polls.
      })
      .finally(() => {
        running = false;
        if (rerunWhenIdle && !stopped && document.visibilityState === "visible") {
          rerunWhenIdle = false;
          tick(true);
        }
      });
  };

  const onVisibility = () => {
    if (document.visibilityState === "visible") {
      if (running) rerunWhenIdle = true;
      else tick(true);
      if (timer === null) timer = window.setInterval(tick, intervalMs);
    } else if (timer !== null) {
      window.clearInterval(timer);
      timer = null;
      rerunWhenIdle = false;
    }
  };

  document.addEventListener("visibilitychange", onVisibility);
  if (document.visibilityState === "visible") {
    tick(true);
    timer = window.setInterval(tick, intervalMs);
  }

  return () => {
    stopped = true;
    document.removeEventListener("visibilitychange", onVisibility);
    if (timer !== null) window.clearInterval(timer);
  };
}
