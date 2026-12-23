import { isReservedSiteSlug } from "@repo/contracts/site-hosts";

/**
 * School addresses (ADR-101): `{slug}.mskool.in`. Shared by the host routing
 * (`proxy.ts`), the public pages and the editor. The base domain is deploy
 * topology, public by definition, so it is read here and not in env.ts (which
 * the edge can't use).
 */
export const SITE_BASE_DOMAIN = (process.env.NEXT_PUBLIC_SITE_BASE_DOMAIN || "mskool.in").toLowerCase();

/** Set by proxy.ts on requests that came in on a school's own host. */
export const SITE_HOST_HEADER = "x-site-host";

/** The school a host name belongs to, or null for our own hosts and anything else. */
export function slugFromHost(host: string | null, base = SITE_BASE_DOMAIN): string | null {
  const name = (host ?? "").toLowerCase().split(":")[0]!.replace(/\.$/, "");
  // `ujjwal.localhost:3000` works in development with no DNS set-up.
  const suffix = [base, "localhost"].find((b) => name.endsWith(`.${b}`));
  if (!suffix) return null;
  const slug = name.slice(0, -(suffix.length + 1));
  return /^[a-z0-9-]{2,63}$/.test(slug) && !isReservedSiteSlug(slug) ? slug : null;
}

/**
 * Where the school's site lives. A slug longer than a DNS name allows has no
 * address of its own, so it is shown at our own address instead.
 */
export function siteOrigin(slug: string): string {
  return slug.length <= 63 && !isReservedSiteSlug(slug)
    ? `https://${slug}.${SITE_BASE_DOMAIN}`
    : `https://web.${SITE_BASE_DOMAIN}/sites/${slug}`;
}
