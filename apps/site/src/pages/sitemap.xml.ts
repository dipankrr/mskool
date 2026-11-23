// sitemap.xml for search engines: every page on the site.
import type { APIRoute } from "astro";
import { MODULES } from "../modules";
import { SITE_URL } from "../config";

const PAGES = ["", "hi/", "bn/", "pricing/", "modules/", ...MODULES.map((m) => `modules/${m.slug}/`), "support/", "privacy/", "terms/", "refund-policy/", "delete-account/"];

export const GET: APIRoute = () => {
  const urls = PAGES.map((p) => `  <url><loc>${SITE_URL}/${p}</loc></url>`).join("\n");
  const body = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
  return new Response(body, { headers: { "Content-Type": "application/xml; charset=utf-8" } });
};
