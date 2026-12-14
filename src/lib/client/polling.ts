"use client";

export const LIVE_POLL_MS = 5_000;

/** Poll immediately and every interval while visible; stop polling while hidden or unmounted. */
export function startVisiblePolling(run: () => void | Promise<void>, intervalMs = LIVE_POLL_MS): () => void {
  let timer: number | null = null;
  let running = false;
  let stopped = false;
  let rerunWhenIdle = false;

  const tick = () => {
    if (stopped || running || document.visibilityState !== "visible") return;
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
          tick();
        }
      });
  };

  const onVisibility = () => {
    if (document.visibilityState === "visible") {
      if (running) rerunWhenIdle = true;
      else tick();
      if (timer === null) timer = window.setInterval(tick, intervalMs);
    } else if (timer !== null) {
      window.clearInterval(timer);
      timer = null;
      rerunWhenIdle = false;
    }
  };

  document.addEventListener("visibilitychange", onVisibility);
  if (document.visibilityState === "visible") {
    tick();
    timer = window.setInterval(tick, intervalMs);
  }

  return () => {
    stopped = true;
    document.removeEventListener("visibilitychange", onVisibility);
    if (timer !== null) window.clearInterval(timer);
  };
}
