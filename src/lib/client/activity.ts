/**
 * Browser side: safety-net refreshes. Screens get their updates live (the stream); these slow
 * refreshes only cover a missed event. They run every SAFETY_POLL_MS while the screen is visible
 * and someone used it in the last half hour: a tablet left on all night stays live through the
 * stream but stops asking the server, so the database can sleep (Replit bills the hours it is awake).
 */
export const SAFETY_POLL_MS = 15 * 60_000;
const IDLE_MS = 30 * 60_000;

const g = globalThis as unknown as { __rcLastUse?: number; __rcUseWatch?: boolean };

function watch() {
  if (g.__rcUseWatch || typeof window === "undefined") return;
  g.__rcUseWatch = true;
  g.__rcLastUse = Date.now();
  const mark = () => {
    g.__rcLastUse = Date.now();
  };
  for (const e of ["pointerdown", "keydown", "wheel", "touchstart", "scroll"]) window.addEventListener(e, mark, { passive: true, capture: true });
}

/** Someone used this screen in the last `ms` (30 min by default). */
export function recentlyUsed(ms = IDLE_MS): boolean {
  watch();
  return Date.now() - (g.__rcLastUse ?? Date.now()) < ms;
}

/** True when a safety-net refresh should run now. */
export function safetyTick(): boolean {
  return typeof document !== "undefined" && document.visibilityState === "visible" && recentlyUsed();
}

watch();

/**
 * While a screen's live connection is down it polls instead. On a screen someone used in the last
 * half hour that is every few seconds (service must not miss an order); on an untouched screen
 * (a tablet left on at night) at most every 10 minutes, so it cannot keep the database awake.
 */
export function fallbackGate(idleEveryMs = 10 * 60_000): () => boolean {
  let last = 0;
  return () => {
    if (typeof document !== "undefined" && document.visibilityState !== "visible") return false;
    const now = Date.now();
    if (recentlyUsed() || now - last >= idleEveryMs) {
      last = now;
      return true;
    }
    return false;
  };
}
