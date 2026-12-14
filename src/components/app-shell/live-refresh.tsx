"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { fallbackGate, recentlyUsed, SAFETY_POLL_MS } from "@/lib/client/activity";
import { openStream } from "@/lib/client/live-stream";

/** Re-renders the page when an order changes (staff stream), with a slow poll as a fallback. */
export function LiveRefresh({ events = ["order"], every = 20_000 }: { events?: string[]; every?: number }) {
  const router = useRouter();
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const refresh = () => {
      if (timer) return;
      // Several events at once (a whole round confirmed): one refresh.
      timer = setTimeout(() => {
        timer = null;
        router.refresh();
      }, 400);
    };
    const es = typeof EventSource === "undefined" ? null : openStream("/api/app/stream");
    for (const e of events) es?.addEventListener(e, refresh);
    // A message from the RestoCool team: the bell checks right away.
    es?.addEventListener("notice", () => window.dispatchEvent(new Event("rc:notice")));
    // Full page refreshes are costly: every `every` ms only while the live stream is down,
    // otherwise a slow safety net (SAFETY_POLL_MS, and none on a screen nobody touched for 30 min).
    let down = !es;
    if (es) {
      es.onerror = () => (down = true);
      es.addEventListener("ready", () => (down = false));
    }
    let last = Date.now();
    const gate = fallbackGate();
    const id = setInterval(() => {
      if (document.visibilityState !== "visible") return;
      if (down ? !gate() : Date.now() - last < SAFETY_POLL_MS || !recentlyUsed()) return;
      last = Date.now();
      router.refresh();
    }, every);
    return () => {
      es?.close();
      clearInterval(id);
      if (timer) clearTimeout(timer);
    };
    // `events` is compared by value: a new array on each refresh must not reopen the stream.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [router, events.join(","), every]);
  return null;
}
