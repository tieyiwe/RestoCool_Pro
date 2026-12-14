"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { fetchConditionalJson } from "@/lib/client/conditional-fetch";
import { LIVE_POLL_MS, startVisiblePolling } from "@/lib/client/polling";

/** Re-renders server-rendered screens only when their conditional JSON snapshot changes. */
export function LiveRefresh({ checkUrl = "/api/app/orders", every = LIVE_POLL_MS }: { checkUrl?: string; every?: number }) {
  const router = useRouter();
  useEffect(() => {
    const check = async () => {
      const { response } = await fetchConditionalJson<unknown>(checkUrl);
      if (response.ok && response.status !== 304) router.refresh();
    };
    return startVisiblePolling(check, every);
  }, [router, checkUrl, every]);
  return null;
}
