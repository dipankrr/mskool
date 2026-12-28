/* global process */
/**
 * `{slug}.mskool.in/about` is drawn by `/site-host/{slug}/about`, and nothing
 * else is served there: the desk, sign-in and other schools' `/sites/...` pages
 * don't exist on a school's host (ADR-101). Plain rewrites in next.config, not
 * a proxy.ts, so no code runs on a visit and our own hosts pay nothing.
 */

/** The same list as RESERVED_SITE_SLUGS in @repo/contracts/site-hosts (hosts.test.ts checks). next.config can't read TypeScript. */
export const RESERVED = [
  "web", "app", "www", "api", "admin", "auth", "assets", "blog", "cdn", "dev", "docs", "files",
  "help", "mail", "media", "mskool", "preview", "staging", "static", "status", "support", "test",
];

/** Matches a school's host and names its slug. Next matches it whole, lower case and without the port. */
export function schoolHost(base = (process.env.NEXT_PUBLIC_SITE_BASE_DOMAIN || "mskool.in").toLowerCase()) {
  // `ujjwal.localhost:3000` works in development with no DNS set-up.
  const bases = [base, "localhost"].map((b) => b.replace(/\./g, "\\.")).join("|");
  return `(?!(?:${RESERVED.join("|")})\\.)(?<slug>[a-z0-9-]{2,63})\\.(?:${bases})`;
}

export function schoolRewrites() {
  const has = [{ type: /** @type {const} */ ("host"), value: schoolHost() }];
  // Next tries every rule on the result of the one before, so the order matters:
  // "/" last, or its result would match the pages rule and be rewritten twice.
  return [
    // The two files search engines ask for, then pages. Anything else with a dot is a real file;
    // /trpc and /api go to the API, which the enquiry form needs on a school's host.
    { source: "/:file(sitemap\\.xml|robots\\.txt)", has, destination: "/site-host/:slug/:file" },
    { source: "/:path((?!_next/|api/|trpc/|.*\\.).+)", has, destination: "/site-host/:slug/:path" },
    { source: "/", has, destination: "/site-host/:slug" },
    // The same on a host without DNS (previews): ?org=slug.
    { source: "/", has: [{ type: /** @type {const} */ ("query"), key: "org", value: "(?<org>[a-z0-9-]{2,100})" }], destination: "/sites/:org" },
  ];
}
