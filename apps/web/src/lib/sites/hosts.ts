import { isReservedSiteSlug } from "@repo/contracts/site-hosts";

/**
 * School addresses (ADR-101): `{slug}.mskool.in`. Shared by the public
 * pages and the editor; the routing itself is `host-rewrites.mjs`. The base
 * domain is deploy topology, public by definition, so it is not in env.ts.
 */
export const SITE_BASE_DOMAIN = (process.env.NEXT_PUBLIC_SITE_BASE_DOMAIN || "mskool.in").toLowerCase();

/**
 * Where the school's site lives. A slug longer than a DNS name allows has no
 * address of its own, so it is shown at our own address instead.
 */
export function siteOrigin(slug: string): string {
  return slug.length <= 63 && !isReservedSiteSlug(slug)
    ? `https://${slug}.${SITE_BASE_DOMAIN}`
    : `https://web.${SITE_BASE_DOMAIN}/sites/${slug}`;
}
