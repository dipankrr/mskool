import type { HeroSection, PublicSiteContent, SitePage, SiteSection } from "@repo/contracts";

import { siteWords, type SiteCtx } from "./context";
import { renderSection } from "./registry";
import { SiteFooter } from "./site-footer";
import { SiteNav } from "./site-nav";
import { themeStyle } from "./theme";
import { WhatsappButton } from "./whatsapp-button";

/**
 * One page of a school's site: theme, header, the page's sections in order,
 * footer. `page` is a page's address; empty is the home page.
 */
export function SiteRenderer({
  content,
  page = "",
  base = "",
  slug,
}: {
  content: PublicSiteContent;
  page?: string;
  base?: string;
  slug?: string;
}) {
  const current = page ? (content.pages as SitePage[] | undefined)?.find((p) => p.slug === page) : undefined;
  const all = (current ? current.sections : content.sections) as SiteSection[];
  const shown = all.map((section, at) => ({ section, at })).filter(({ section }) => !section.hidden);
  const site: SiteCtx = {
    look: content.theme.look ?? "playful",
    lang: content.language ?? "en",
    base,
    slug,
    isHome: !current,
    anchors: new Set(shown.flatMap(({ section }) => (section.id ? [section.id] : []))),
  };
  const first = shown[0]?.section;
  const opensWithHero = first?.key === "hero";
  // The grand header is see-through, but only over the school's own colour or a photo.
  const overlay = site.look === "grand" && (opensWithHero ? (first.content as HeroSection).layout !== "split" : Boolean(current));
  return (
    <div style={themeStyle(content.theme)} data-look={site.look} lang={site.lang} className="site-root min-h-[100dvh]">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-[70] focus:bg-[var(--site-primary)] focus:px-5 focus:py-2 focus:text-[var(--site-on-primary)]">
        {siteWords(site.lang).skip}
      </a>
      <div id="top" />
      <SiteNav chrome={content.chrome} nav={content.nav} site={{ ...site, anchors: [...site.anchors] }} overlay={overlay} />
      <main id="main">
        {current && !opensWithHero ? (
          <div className={`bg-[var(--site-primary)] px-4 text-[var(--site-on-primary)] md:px-6 ${site.look === "playful" || overlay ? "pb-14 pt-36" : "py-14 sm:py-20"}`}>
            <h1 data-region="page" data-cpath="title" className="site-heading mx-auto max-w-6xl text-4xl sm:text-5xl">{current.title}</h1>
          </div>
        ) : !opensWithHero && site.look === "playful" ? (
          // The playful header floats over the page, so leave it room.
          <div className="h-28 bg-[var(--site-primary)]" />
        ) : null}
        {shown.map(({ section, at }, i) => renderSection(section, i, site, shown[i - 1]?.section.key, String(at)))}
      </main>
      <SiteFooter footer={content.footer} chrome={content.chrome} site={site} />
      {content.chrome.whatsapp ? <WhatsappButton number={content.chrome.whatsapp} name={content.chrome.orgName} lang={site.lang} /> : null}
    </div>
  );
}
