"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";

/** Every 5 minutes (server: BEAT_MINUTES / LIVE_MS in lib/usage/presence.ts). */
const BEAT_MS = 5 * 60_000;

function anonId(): string | undefined {
  try {
    const known = localStorage.getItem("rc-device") ?? localStorage.getItem("rc-visit");
    if (known) return known;
    const b = new Uint8Array(16);
    crypto.getRandomValues(b);
    const id = btoa(String.fromCharCode(...b)).replace(/[+/=]/g, "");
    localStorage.setItem("rc-visit", id);
    return id;
  } catch {
    return undefined;
  }
}

/**
 * Live traffic: one tiny request when a page opens and every 5 minutes while someone is using it
 * (none while the screen is off or the tab hidden, and none from a screen nobody touched since the
 * last ping: a tablet left on all night would otherwise keep the database awake, which is what
 * Replit bills). The app screens also count usage time. Nothing on the super admin console.
 */
export function Beat() {
  const path = usePathname();
  useEffect(() => {
    if (!path || path.startsWith("/admin_pro") || path.startsWith("/api")) return;
    const app = path === "/app" || path.startsWith("/app/");
    const url = app ? "/api/app/heartbeat" : "/api/public/beat";
    const touch = typeof navigator !== "undefined" && navigator.maxTouchPoints > 0;
    const standalone = typeof matchMedia !== "undefined" && matchMedia("(display-mode: standalone)").matches;
    const send = (kind: "view" | "beat") => {
      if (document.visibilityState !== "visible") return;
      const body = JSON.stringify(app ? { kind, path, touch, standalone } : { path, deviceId: anonId(), touch, standalone });
      fetch(url, { method: "POST", body, headers: { "Content-Type": "application/json", "x-rc-passive": "1" }, keepalive: true, credentials: "same-origin" }).catch(() => {});
    };
    // Someone touched, typed, scrolled or moved the mouse since the last ping.
    let used = false;
    const onUse = () => {
      used = true;
    };
    const inputs = ["pointerdown", "keydown", "wheel", "touchstart", "scroll", "mousemove"] as const;
    for (const e of inputs) window.addEventListener(e, onUse, { passive: true, capture: true });
    send("view");
    const timer = setInterval(() => {
      if (!used) return;
      used = false;
      send("beat");
    }, BEAT_MS);
    const onVisible = () => {
      if (document.visibilityState !== "visible") return;
      used = false;
      send("beat");
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      for (const e of inputs) window.removeEventListener(e, onUse, { capture: true });
    };
  }, [path]);
  return null;
}
