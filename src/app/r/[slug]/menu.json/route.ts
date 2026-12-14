import { getDb } from "@/db";
import { findRestaurantBySlug } from "@/db/repos/tenant";
import { memo } from "@/lib/memo";
import { allow, notFound, Slug, tooMany } from "@/lib/public-api";
import { loadPublicMenu } from "@/lib/public-menu/load";
import { mainRc, publicMenuJson } from "@/lib/seo/business";
import { siteBase } from "@/lib/seo/site";

export const dynamic = "force-dynamic";

/**
 * A published business's menu as JSON, for AI assistants, search tools and integrations: the same
 * facts as the public page (dishes, prices in FCFA, hours, contacts), nothing private. Drafts → 404.
 */
export async function GET(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  if (!Slug.safeParse(slug).success) return notFound();
  if (!allow(req)) return tooMany();
  const db = getDb();
  const base = await siteBase();
  // Read by AI assistants and robots: built at most once an hour (they never wake the database).
  const body = await memo(`pub:menujson:${base}:${slug}`, 60 * 60_000, async () => {
    const r = await findRestaurantBySlug(db, slug);
    if (!r) return null;
    const [rc, menu] = await Promise.all([mainRc(db, r.id), loadPublicMenu(db, r, { preview: false })]);
    return { json: publicMenuJson(base, menu, { kind: r.kind, rc, updatedAt: r.updatedAt }), slug: r.slug };
  });
  if (!body) return notFound();
  const r = { slug: body.slug };
  return Response.json(body.json, {
    headers: {
      "Cache-Control": "public, max-age=300, s-maxage=300, stale-while-revalidate=600",
      "Access-Control-Allow-Origin": "*",
      Link: `<${base}/r/${r.slug}>; rel="canonical"`,
    },
  });
}
