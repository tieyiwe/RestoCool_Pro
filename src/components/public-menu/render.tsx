import "server-only";
import { notFound } from "next/navigation";
import QRCode from "qrcode";
import { cache } from "react";
import { getDb } from "@/db";
import { findRestaurantBySlug } from "@/db/repos/tenant";
import { getMemberContext } from "@/lib/auth/context";
import { requestIsCrawler } from "@/lib/bots";
import { memo } from "@/lib/memo";
import { whatsappHref } from "@/lib/format";
import { hasFeature } from "@/lib/plan";
import { loadPublicMenu } from "@/lib/public-menu/load";
import { DEFAULT_INACTIVITY } from "@/lib/seating/tables";
import { syncOnsiteSeat } from "@/lib/seating/onsite";
import en from "@/messages/en.json";
import fr from "@/messages/fr.json";
import zh from "@/messages/zh.json";
import { MenuApp } from "./menu-app";
import { serviceTypes } from "@/lib/restaurants/service-types";

/** Published restaurant, or an unpublished one previewed by its own member. */
export const loadRestaurant = cache(async (slug: string) => {
  const db = getDb();
  // Robots get a cached copy (up to 1 h): they never wake the database. People always get live data.
  if (await requestIsCrawler()) {
    const r = await memo(`pub:bot:r:${slug}`, 60 * 60_000, () => findRestaurantBySlug(db, slug));
    return r ? { restaurant: r, preview: false } : null;
  }
  const published = await findRestaurantBySlug(db, slug);
  if (published) return { restaurant: published, preview: false };
  const draft = await findRestaurantBySlug(db, slug, { includeUnpublished: true });
  if (!draft) return null;
  const member = await getMemberContext();
  if (member?.memberships.some((m) => m.restaurantId === draft.id)) return { restaurant: draft, preview: true };
  return null;
});

/** The menu payload, once per request (the page's structured data and the menu share it). */
export const loadMenuData = cache(async (slug: string) => {
  const found = await loadRestaurant(slug);
  if (!found) return null;
  if (!found.preview && (await requestIsCrawler())) {
    return { ...found, data: await memo(`pub:bot:menu:${slug}`, 60 * 60_000, () => loadPublicMenu(getDb(), found.restaurant, { preview: false })) };
  }
  return { ...found, data: await loadPublicMenu(getDb(), found.restaurant, { preview: found.preview }) };
});

export async function PublicMenu({ slug, seatToken, busToken = null }: { slug: string; seatToken: string | null; busToken?: string | null }) {
  const found = await loadMenuData(slug);
  if (!found) notFound();
  const r = found.restaurant;
  const data = found.data;
  const wa = data.whatsapp ? whatsappHref(data.whatsapp) : null;
  const whatsappQr = wa ? await QRCode.toString(wa, { type: "svg", margin: 1, color: { dark: "#17231C", light: "#FFFFFF" } }) : null;
  // Only the public-menu strings, in the three languages (the visitor switches client-side).
  // On a bus, « serveur » becomes « hôtesse » (publicTransport overrides a few strings).
  const bus = r.kind === "transport";
  const messages = bus
    ? { fr: { ...fr.public, ...fr.publicTransport }, en: { ...en.public, ...en.publicTransport }, zh: { ...zh.public, ...zh.publicTransport } }
    : { fr: fr.public, en: en.public, zh: zh.public };
  // Seats exist to order: only on plans with ordering (Pro, Business, trial).
  const enabled = hasFeature(r, "ordering");
  const generic = (r.settings.qrStrategy ?? "per_seat") === "generic" || !hasFeature(r, "qrPerSeat");
  const modes = r.settings.seatingModes ?? ["table", "takeaway"];
  // A bus company: travelers always pick their seat on the bus map (or scan the seat-back QR).
  const transport = r.kind === "transport";
  // Dine-in without any table or room yet: an automatic « Sur place » place (first name only).
  // (Robots never order: no database write for them.)
  const onsite = enabled && !transport && !(await requestIsCrawler()) ? await syncOnsiteSeat(getDb(), r) : null;
  const pickerAvailable = enabled && (transport || generic || !!onsite || modes.some((m) => m === "counter" || m === "takeaway" || m === "delivery"));
  return (
    <MenuApp
      data={data}
      messages={messages}
      whatsappQr={whatsappQr}
      seatToken={seatToken}
      seating={{ enabled, pickerAvailable, inactivity: r.settings.inactivity ?? DEFAULT_INACTIVITY, dineIn: transport || serviceTypes(r.settings).dineIn, delivery: serviceTypes(r.settings).delivery, ...(transport ? { transport: { busToken } } : {}) }}
    />
  );
}
