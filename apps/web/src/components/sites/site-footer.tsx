import type { SiteChrome, SiteFooter as SiteFooterContent } from "@repo/contracts";

import { linkProps, type SiteCtx } from "./context";

/** The footer: the school's name large, its links, copyright last. */
export function SiteFooter({ footer, chrome, site }: { footer: SiteFooterContent; chrome: SiteChrome; site: SiteCtx }) {
  const columns = footer.columns ?? [];
  // "#" is an address nobody filled in yet; a link to nowhere helps no one.
  const social = (footer.social ?? []).map((s, i) => ({ ...s, i })).filter((s) => s.href && s.href !== "#");
  const big = site.look === "playful";
  const soft = "text-[color-mix(in_srgb,var(--site-on-primary)_78%,transparent)]";
  return (
    <footer data-region="footer" className="bg-[var(--site-primary)] pb-10 pt-14 text-[var(--site-on-primary)]">
      <div className="mx-auto max-w-6xl px-4 md:px-6">
        <p data-region="chrome" data-cpath="orgName" className={`site-heading ${big ? "break-words text-[clamp(2.75rem,9vw,7rem)]" : "text-3xl"}`}>{chrome.orgName}</p>
        {footer.blurb ? <p data-cpath="blurb" className={`mt-4 max-w-[62ch] text-base leading-relaxed ${soft}`}>{footer.blurb}</p> : null}
        {columns.length > 0 ? (
          <div className="mt-10 grid grid-cols-2 gap-8 border-t border-white/15 pt-10 sm:grid-cols-4">
            {columns.map((col, ci) => (
              <div key={ci}>
                <h3 data-cpath={`columns.${ci}.heading`} className={`text-sm font-bold ${soft}`}>{col.heading}</h3>
                <ul className="mt-3 space-y-2">
                  {col.links.map((link, li) => (
                    <li key={li}><a data-cpath={`columns.${ci}.links.${li}.label`} {...linkProps(site, link.href)} className="text-[15px] font-medium hover:underline">{link.label}</a></li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        ) : null}
        <div className={`mt-10 flex flex-col gap-4 border-t border-white/15 pt-7 text-sm sm:flex-row sm:items-center sm:justify-between ${soft}`}>
          <p data-cpath="copyright">{footer.copyright}</p>
          {footer.tagline ? <p data-cpath="tagline" className="font-bold">{footer.tagline}</p> : null}
          {social.length > 0 ? (
            <p className="flex flex-wrap gap-4">
              {social.map((s) => <a key={s.i} data-cpath={`social.${s.i}.label`} {...linkProps(site, s.href)} className="font-semibold hover:underline">{s.label}</a>)}
            </p>
          ) : null}
        </div>
      </div>
    </footer>
  );
}
