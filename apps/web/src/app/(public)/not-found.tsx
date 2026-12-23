import type { Metadata } from "next";
import { headers } from "next/headers";

import { siteWords } from "@/components/sites/context";
import { textOn, themeStyle } from "@/components/sites/theme";
import { fetchPublicSite } from "@/lib/sites/fetch-public-site";
import { SITE_BASE_DOMAIN, SITE_HOST_HEADER } from "@/lib/sites/hosts";

export const metadata: Metadata = { title: "Page not found", robots: { index: false } };

/**
 * Two dead ends (ADR-041, ADR-101). A wrong page on a school's own address
 * looks like the school and leads home. An unknown or unpublished school gets
 * our plain page, which never says whether the school exists.
 */
export default async function PublicNotFound() {
  const slug = (await headers()).get(SITE_HOST_HEADER);
  const site = slug ? await fetchPublicSite(slug).catch(() => null) : null;
  if (site) {
    const { theme, chrome, language } = site.content;
    const t = siteWords(language ?? "en");
    return (
      <main lang={language ?? "en"} data-look={theme.look ?? "playful"} style={themeStyle(theme)} className="site-root grid min-h-[100dvh] place-items-center px-6 text-center">
        <div className="max-w-md">
          <p className="font-semibold">{chrome.orgName}</p>
          <h1 className="site-heading mt-4 text-3xl" style={{ color: theme.colorPrimary }}>{t.notFound}</h1>
          <p className="mt-3">{t.notFoundBody}</p>
          {/* A full load: the header that names the school is set per request. */}
          <a href="/" className="site-btn mt-8" style={{ background: theme.colorAccent, color: textOn(theme.colorAccent) }}>{t.home}</a>
        </div>
      </main>
    );
  }
  return (
    <main className="grid min-h-[100dvh] place-items-center bg-[#F6F7F9] px-6 text-center font-sans text-[#1D2939]">
      <div className="max-w-md">
        <h1 className="text-3xl font-bold">This school’s website isn’t here yet</h1>
        <p className="mt-3 leading-relaxed text-[#475467]">Check the address, or ask the school for the right link.</p>
        <a href={`https://${SITE_BASE_DOMAIN}`} className="mt-8 inline-block font-semibold underline underline-offset-4">About mskool</a>
      </div>
    </main>
  );
}
