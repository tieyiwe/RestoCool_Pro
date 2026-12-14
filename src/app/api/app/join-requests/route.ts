import { getDb } from "@/db";
import { requireMember } from "@/lib/auth/context";
import { handle } from "@/lib/http";
import { pendingJoinRequests } from "@/lib/personnel/join";
import { conditionalJson } from "@/lib/http-etag";

export const dynamic = "force-dynamic";

/** People waiting to join the team (for the owner's live prompt). Personnel managers only. */
export const GET = handle(async (req: Request) => {
  const ctx = await requireMember("staff.write");
  const list = await pendingJoinRequests(getDb(), ctx.repo.restaurantId);
  return conditionalJson(req, { count: list.length, latest: list[0] ? { id: list[0].id, name: list[0].name } : null });
});
