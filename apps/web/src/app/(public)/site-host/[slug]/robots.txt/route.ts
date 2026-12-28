import { siteOrigin } from "@/lib/sites/hosts";

/** `{slug}.mskool.in/robots.txt`. Our own hosts never reach this. */
export const dynamic = "force-static";

export async function GET(_req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  if (!/^[a-z0-9-]{2,100}$/.test(slug)) return new Response("Not found", { status: 404 });
  return new Response(`User-agent: *\nAllow: /\nSitemap: ${siteOrigin(slug)}/sitemap.xml\n`, {
    headers: { "content-type": "text/plain; charset=utf-8" },
  });
}
