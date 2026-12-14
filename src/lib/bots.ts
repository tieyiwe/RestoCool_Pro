import "server-only";
import { headers } from "next/headers";

/**
 * Search-engine, AI and link-preview robots. They fetch public pages at any hour; serving them a
 * cached copy (src/lib/memo.ts) means they never wake the database (Replit bills its awake hours).
 * Real visitors always get live data. Precise on purpose: « bot/ » with a slash, so phone names
 * like « CUBOT X30 » never match.
 */
const CRAWLER = /[a-z]bot\/|crawler|spider|slurp|bytespider|facebookexternalhit|whatsapp\/|embedly|google-extended|ia_archiver/i;

export const isCrawlerUa = (ua: string | null | undefined) => !!ua && CRAWLER.test(ua);

export async function requestIsCrawler(): Promise<boolean> {
  try {
    return isCrawlerUa((await headers()).get("user-agent"));
  } catch {
    return false;
  }
}
