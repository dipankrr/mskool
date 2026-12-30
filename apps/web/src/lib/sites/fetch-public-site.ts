import { publicSitePayloadSchema, type PublicSitePayload } from "@repo/contracts";
import { env } from "@/env";

/**
 * Server-side fetch of the published site snapshot through the tRPC
 * endpoint (type-only import of AppRouter elsewhere; this helper talks HTTP
 * exactly like the browser client does). The response is validated against
 * the same contract the API promises, so a drifted server fails here —
 * loudly — instead of rendering `undefined` into a school's homepage.
 *
 * Cached, and the pages made from it with it: the snapshot only changes on
 * publish, which drops the kept copy at once (`refresh-site.ts`). The ten
 * minutes are for changes made elsewhere, such as an organisation switched off.
 *
 * Null means "no such site". A server that didn't answer throws instead: a
 * visitor sees "try again", and Google doesn't drop a school's page over a
 * restart.
 */
export const siteTag = (slug: string) => `public-site:${slug}`;

export async function fetchPublicSite(slug: string): Promise<PublicSitePayload | null> {
  const input = encodeURIComponent(JSON.stringify({ slug }));
  const res = await fetch(
    `${env.NEXT_PUBLIC_API_URL}/trpc/publicSite.bySlug?input=${input}`,
    { next: { revalidate: 600, tags: [siteTag(slug)] } },
  );

  // Too many requests is "didn't answer" too, not "no such school".
  if (!res.ok && res.status !== 400) throw new Error(`The site for ${slug} did not load (${res.status}).`);
  if (!res.ok) return null;

  const body = (await res.json().catch(() => null)) as
    | { result?: { data?: unknown } }
    | null;
  // tRPC v11 wraps non-superjson payloads as { result: { data } } directly —
  // there is no `.json` envelope unless a transformer is in play.
  const json = body?.result?.data;
  if (json === null || json === undefined) return null;

  const parsed = publicSitePayloadSchema.safeParse(json);
  if (!parsed.success) {
    console.error(`Published site ${slug} does not match the contract`, parsed.error.issues.slice(0, 3));
    return null;
  }
  return parsed.data;
}
