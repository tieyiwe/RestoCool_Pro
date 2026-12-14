"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useRef, useState } from "react";
import { fetchConditionalJson } from "@/lib/client/conditional-fetch";
import { startVisiblePolling } from "@/lib/client/polling";

type Pending = { count: number; latest: { id: string; name: string } | null };

/**
 * The owner (or a manager) is prompted on any screen shortly after someone scans the team QR.
 * Visible screens poll the permission-checked endpoint every few seconds.
 */
export function JoinPrompt({ initial }: { initial: Pending }) {
  const t = useTranslations("join.prompt");
  const path = usePathname();
  const [p, setP] = useState(initial);
  const [hiddenFor, setHiddenFor] = useState<string | null>(null);
  const last = useRef(initial.latest?.id ?? null);

  const refresh = useCallback(async () => {
    try {
      const result = await fetchConditionalJson<Pending>("/api/app/join-requests");
      if (result.response.status === 304 || !result.response.ok || !result.data) return;
      const next = result.data;
      if (next.latest && next.latest.id !== last.current) {
        try {
          navigator.vibrate?.([80, 60, 80]);
        } catch {}
      }
      last.current = next.latest?.id ?? null;
      setP(next);
    } catch {
      // Offline: try again later.
    }
  }, []);

  useEffect(() => {
    return startVisiblePolling(refresh, 60_000);
  }, [refresh]);

  if (!p.count || !p.latest || hiddenFor === p.latest.id || path?.startsWith("/app/staff")) return null;
  return (
    <div className="fixed inset-x-3 top-16 z-40 mx-auto max-w-md rounded-2xl border-2 border-or bg-surface p-3 shadow-xl print:hidden" role="alert" data-testid="join-prompt">
      <p className="font-bold">
        🙋 {p.count > 1 ? t("many", { name: p.latest.name, n: p.count - 1 }) : t("one", { name: p.latest.name })}
      </p>
      <div className="mt-2 flex gap-2">
        <Link href="/app/staff#join" className="flex min-h-11 flex-1 items-center justify-center rounded-xl bg-primary px-4 font-bold text-primary-foreground" data-testid="join-prompt-open">
          {t("open")}
        </Link>
        <button type="button" onClick={() => setHiddenFor(p.latest!.id)} className="min-h-11 rounded-xl px-3 text-sm font-semibold text-muted-foreground">
          {t("later")}
        </button>
      </div>
    </div>
  );
}
