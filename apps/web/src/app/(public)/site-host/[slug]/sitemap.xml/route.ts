import type { SitePage } from "@repo/contracts";

import { fetchPublicSite } from "@/lib/sites/fetch-public-site";
import { siteOrigin } from "@/lib/sites/hosts";

/** `{slug}.mskool.in/sitemap.xml`: the site's pages, for search engines. */
export const dynamic = "force-static";

export async function GET(_req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const site = /^[a-z0-9-]{2,100}$/.test(slug) ? await fetchPublicSite(slug) : null;
  if (!site) return new Response("Not found", { status: 404 });
  const origin = siteOrigin(slug);
  const pages = ["", ...((site.content.pages as SitePage[] | undefined) ?? []).map((p) => `/${p.slug}`)];
  const changed = site.publishedAt ? `<lastmod>${site.publishedAt}</lastmod>` : "";
  const body = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${pages.map((p) => `<url><loc>${origin}${p || "/"}</loc>${changed}</url>`).join("\n")}
</urlset>`;
  return new Response(body, { headers: { "content-type": "application/xml; charset=utf-8" } });
}
