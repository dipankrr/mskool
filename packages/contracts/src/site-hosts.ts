/**
 * Names under mskool.in that are ours, never a school's address (ADR-101).
 * Kept free of imports: apps/web's host routing reads it on the edge.
 */
export const RESERVED_SITE_SLUGS = [
  "web",
  "app",
  "www",
  "api",
  "admin",
  "auth",
  "assets",
  "blog",
  "cdn",
  "dev",
  "docs",
  "files",
  "help",
  "mail",
  "media",
  "mskool",
  "preview",
  "staging",
  "static",
  "status",
  "support",
  "test",
] as const;

export function isReservedSiteSlug(slug: string): boolean {
  return (RESERVED_SITE_SLUGS as readonly string[]).includes(slug.toLowerCase());
}
