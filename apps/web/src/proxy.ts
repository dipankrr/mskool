import { NextResponse, type NextRequest } from "next/server";

import { SITE_HOST_HEADER, slugFromHost } from "@/lib/sites/hosts";

/**
 * School websites by host (ADR-041, ADR-101).
 *
 * `{slug}.mskool.in/about` is drawn by `/sites/{slug}/about`, and nothing else
 * is served there: the desk, sign-in and other schools' `/sites/...` pages
 * don't exist on a school's host. Our own hosts pass straight through.
 * `?org=slug` does the same on a host without DNS (Vercel previews).
 */
export function proxy(req: NextRequest) {
  const headers = new Headers(req.headers);
  // Only this function may say a request came in on a school's host.
  headers.delete(SITE_HOST_HEADER);

  const path = req.nextUrl.pathname;
  const slug = slugFromHost(req.headers.get("host"));
  if (slug) {
    headers.set(SITE_HOST_HEADER, slug);
    const to = req.nextUrl.clone();
    to.pathname = `/sites/${slug}${path === "/" ? "" : path}`;
    return NextResponse.rewrite(to, { request: { headers } });
  }

  const org = req.nextUrl.searchParams.get("org");
  if (org && path === "/" && /^[a-z0-9-]{2,100}$/.test(org)) {
    const to = req.nextUrl.clone();
    to.pathname = `/sites/${org}`;
    to.searchParams.delete("org");
    return NextResponse.rewrite(to, { request: { headers } });
  }
  return NextResponse.next({ request: { headers } });
}

export const config = {
  // Pages, plus the two files search engines ask for. `/trpc` and `/api` go to
  // the API (next.config.mjs): the enquiry form needs them on a school's host.
  matcher: ["/((?!_next/|api/|trpc/|.*\\.).*)", "/sitemap.xml", "/robots.txt"],
};
