import type { ContactSection, PublicSitePayload, SitePage } from "@repo/contracts";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";

import { SiteRenderer } from "@/components/sites/site-renderer";
import { fetchPublicSite } from "@/lib/sites/fetch-public-site";
import { siteOrigin } from "@/lib/sites/hosts";

/**
 * A school's website (ADR-041, ADR-101), shown at two addresses: its own
 * (`/site-host/{slug}`, where host-rewrites.mjs sends `{slug}.mskool.in`) and
 * `/sites/{slug}` on ours. Published content only. An unknown, unpublished or
 * switched-off site all answer the same not-found, so nothing can be probed.
 *
 * Both routes keep each page after its first visit. Reading the request here
 * (headers, cookies) would undo that.
 */
export type Params = { params: Promise<{ slug: string; page?: string[] }> };

const load = cache(async (slug: string) => (/^[a-z0-9-]{2,100}$/.test(slug) ? fetchPublicSite(slug) : null));

async function open({ params }: Params) {
  const { slug, page = [] } = await params;
  const site = await load(slug);
  if (!site || page.length > 1) return null;
  const current = page[0] ? (site.content.pages as SitePage[] | undefined)?.find((p) => p.slug === page[0]) : undefined;
  if (page[0] && !current) return null;
  return { slug, site, current };
}

const absolute = (origin: string, url?: string) => (url ? new URL(url, origin).toString() : undefined);

function firstPhoto(site: PublicSitePayload): string | undefined {
  const hero = site.content.sections.find((s) => s.key === "hero")?.content as { images?: { url: string }[] } | undefined;
  return site.content.seo?.imageUrl || hero?.images?.find((i) => i.url)?.url || site.content.chrome.logoUrl;
}

export async function siteMetadata(props: Params): Promise<Metadata> {
  const found = await open(props);
  if (!found) return { title: "Site not found", robots: { index: false } };
  const { slug, site, current } = found;
  const { chrome, seo, sections, language } = site.content;
  const hero = sections.find((s) => s.key === "hero")?.content as { subtitle?: string } | undefined;
  const home = seo?.title || chrome.orgName;
  const title = current ? `${current.title} | ${chrome.orgName}` : home;
  const description = seo?.description || hero?.subtitle?.slice(0, 200);
  const origin = siteOrigin(slug);
  const url = current ? `${origin}/${current.slug}` : origin;
  const image = absolute(origin, firstPhoto(site));
  return {
    title,
    description,
    alternates: { canonical: url },
    icons: chrome.logoUrl ? { icon: chrome.logoUrl } : undefined,
    openGraph: {
      title,
      description,
      url,
      siteName: chrome.orgName,
      type: "website",
      locale: language === "bn" ? "bn_IN" : "en_IN",
      images: image ? [image] : undefined,
    },
    twitter: { card: image ? "summary_large_image" : "summary", title, description },
  };
}

/** The facts Google shows beside a school: name, address, phone. */
function schoolFacts(site: PublicSitePayload, origin: string) {
  const contact = [...site.content.sections, ...((site.content.pages as SitePage[] | undefined) ?? []).flatMap((p) => p.sections)]
    .find((s) => s.key === "contact")?.content as ContactSection | undefined;
  return JSON.stringify({
    "@context": "https://schema.org",
    "@type": "School",
    name: site.content.chrome.orgName,
    url: origin,
    logo: absolute(origin, site.content.chrome.logoUrl),
    address: contact?.address || undefined,
    telephone: contact?.phones?.[0],
    email: contact?.email,
  }).replace(/</g, "\\u003c");
}

export async function SitePageView({ onOwnHost, ...props }: Params & { onOwnHost: boolean }) {
  const found = await open(props);
  if (!found) notFound();
  const { slug, site, current } = found;
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: schoolFacts(site, siteOrigin(slug)) }} />
      <SiteRenderer content={site.content} page={current?.slug} base={onOwnHost ? "" : `/sites/${slug}`} slug={slug} />
    </>
  );
}
