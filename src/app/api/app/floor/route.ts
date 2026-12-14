import { handle } from "@/lib/http";
import { serviceCtx } from "@/lib/orders/staff-api";
import { floorStatus } from "@/lib/seating/floor";
import { conditionalJson } from "@/lib/http-etag";

export const dynamic = "force-dynamic";

/** Live floor plan: every table and room of the member's business, with today's order counts. */
export const GET = handle(async (req: Request) => {
  const ctx = await serviceCtx("orders.read");
  return conditionalJson(req, await floorStatus(ctx.db, ctx.repo.restaurantId));
});
