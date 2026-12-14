import { getDb } from "@/db";
import { requireMember } from "@/lib/auth/context";
import { handle } from "@/lib/http";
import { whatsappOrders } from "@/lib/orders/whatsapp";
import { conditionalJson } from "@/lib/http-etag";

export const dynamic = "force-dynamic";

/** WhatsApp takeaway orders to handle (every plan: it is how free businesses take orders). */
export const GET = handle(async (req: Request) => {
  const m = await requireMember("orders.read");
  return conditionalJson(req, await whatsappOrders(getDb(), m.repo.restaurantId));
});
