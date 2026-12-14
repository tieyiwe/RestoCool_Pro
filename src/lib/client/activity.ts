/**
 * Browser side: idle-activity checks used by occasional non-live refreshes. Live data screens use
 * their own visible-only conditional polling and stop requests while the tab is hidden.
 */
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

watch();
