import { getDb } from "@/db";
import { requireMember } from "@/lib/auth/context";
import { handle } from "@/lib/http";
import { conditionalJson } from "@/lib/http-etag";
import { businessReservations, reservationSummary } from "@/lib/reservations";

export const dynamic = "force-dynamic";

const dayStart = (date: Date) => {
  const day = date.toISOString().slice(0, 10);
  return new Date(`${day}T00:00:00.000Z`);
};

/** Conditional update check for the reservations screen; the page refreshes only when data changed. */
export const GET = handle(async (request: Request) => {
  const ctx = await requireMember("reservations.write");
  const db = getDb();
  const from = dayStart(new Date());
  const to = new Date(from.getTime() + 61 * 86_400_000);
  const [{ list, waiting }, summary] = await Promise.all([
    businessReservations({ db, actor: ctx.actor, restaurantId: ctx.repo.restaurantId }, from.toISOString().slice(0, 10), to.toISOString().slice(0, 10)),
    reservationSummary(db, ctx.repo.restaurantId),
  ]);
  return conditionalJson(request, { list, waiting, summary });
});
