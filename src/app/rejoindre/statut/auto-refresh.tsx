"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { recentlyUsed } from "@/lib/client/activity";

/**
 * While the owner hasn't answered, re-check: every `seconds` for the first 2 minutes, then every
 * minute, and not at all on a phone nobody touched for 30 minutes (each check reads the database,
 * which Replit bills by the hour). Showing the page again always re-checks at once.
 */
export function AutoRefresh({ seconds }: { seconds: number }) {
  const router = useRouter();
  useEffect(() => {
    const since = Date.now();
    let last = Date.now();
    const id = setInterval(() => {
      if (document.visibilityState !== "visible" || !recentlyUsed()) return;
      const every = Date.now() - since < 2 * 60_000 ? seconds * 1000 : 60_000;
      if (Date.now() - last < every - 200) return;
      last = Date.now();
      router.refresh();
    }, seconds * 1000);
    const onShow = () => document.visibilityState === "visible" && router.refresh();
    document.addEventListener("visibilitychange", onShow);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", onShow);
    };
  }, [router, seconds]);
  return null;
}
