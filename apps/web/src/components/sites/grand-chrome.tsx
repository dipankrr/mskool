"use client";

import type { SiteChrome, SiteCta, SiteFooter, SiteLink } from "@repo/contracts";
import { useEffect, useState } from "react";

import { linkProps, siteWords, type SiteCtx } from "./context";
import { SiteImage } from "./site-image";

type NavSite = Omit<SiteCtx, "anchors"> & { anchors: string[] };

/**
 * The grand look's menu: plain words on the opening photo, then a floating
 * white bar once the page moves. On a phone it opens to fill the screen.
 * `cta` is the opening's own first button, so it stays in reach.
 */
export function GrandNav({ chrome, nav, cta, site: given, overlay }: { chrome: SiteChrome; nav: SiteLink[]; cta?: SiteCta; site: NavSite; overlay: boolean }) {
  const site = { ...given, anchors: new Set(given.anchors) };
  const t = siteWords(site.lang);
  const [open, setOpen] = useState(false);
  const [moved, setMoved] = useState(false);
  useEffect(() => {
    const on = () => setMoved(window.scrollY > 40);
    on();
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, []);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    const wide = window.matchMedia("(min-width: 1024px)");
    const onWide = () => wide.matches && setOpen(false);
    window.addEventListener("keydown", onKey);
    wide.addEventListener("change", onWide);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      wide.removeEventListener("change", onWide);
      document.body.style.overflow = overflow;
    };
  }, [open]);

  const bar = chrome.topbar;
  const line = chrome.announcement?.text ? chrome.announcement : null;
  const tel = (p: string) => `tel:${p.replace(/[^\d+]/g, "")}`;
  return (
    <>
      {line || bar?.phone || bar?.email || bar?.hours ? (
        <div data-region="chrome" className={`g-top ${line ? "" : "g-top-wide"}`}>
          {line ? (
            <p>{line.href ? <a {...linkProps(site, line.href)} data-cpath="announcement.text" className="underline underline-offset-4">{line.text}</a> : <span data-cpath="announcement.text">{line.text}</span>}</p>
          ) : null}
          <div className="ml-auto hidden gap-6 lg:flex">
            {bar?.hours ? <span data-cpath="topbar.hours">{bar.hours}</span> : null}
            {bar?.email ? <a data-cpath="topbar.email" href={`mailto:${bar.email}`}>{bar.email}</a> : null}
            {bar?.phone ? <a data-cpath="topbar.phone" href={tel(bar.phone)}>{bar.phone}</a> : null}
          </div>
        </div>
      ) : null}
      <header className={`g-header ${overlay ? "g-over" : ""} ${moved ? "g-moved" : ""} ${open ? "g-opened" : ""}`}>
        <nav aria-label={t.mainMenu}>
          <a href={linkProps(site, "/").href || "/"} data-region="chrome" className="g-brand">
            {chrome.logoUrl ? <span data-cpath="logoUrl"><SiteImage src={chrome.logoUrl} alt="" width={48} height={48} /></span> : null}
            <span data-cpath="orgName">{chrome.orgName}</span>
          </a>
          <div data-region="nav" className="g-links">
            {nav.map((item, i) => <a key={i} data-cpath={`${i}.label`} {...linkProps(site, item.href)}>{item.label}</a>)}
          </div>
          {cta ? <a {...linkProps(site, cta.href)} className="g-nav-cta">{cta.label}</a> : null}
          <button type="button" aria-expanded={open} aria-controls="site-menu" aria-label={open ? t.closeMenu : t.openMenu} onClick={() => setOpen((v) => !v)} className="g-burger"><i /><i /></button>
        </nav>
        {open ? (
          <div id="site-menu" data-region="nav" className="g-menu">
            {nav.map((item, i) => <a key={i} data-cpath={`${i}.label`} {...linkProps(site, item.href)} onClick={() => setOpen(false)} className="site-heading" style={{ animationDelay: `${i * 45}ms` }}>{item.label}</a>)}
            <div className="g-menu-foot">
              {cta ? <a {...linkProps(site, cta.href)} onClick={() => setOpen(false)} className="site-btn site-btn-fill site-on-page w-full">{cta.label}</a> : null}
              {bar?.phone ? <a href={tel(bar.phone)} className="text-lg font-semibold">{bar.phone}</a> : null}
            </div>
          </div>
        ) : null}
      </header>
    </>
  );
}

/** The footer ends the page with the school's name as wide as it will go. */
export function GrandFooter({ footer, chrome, site: given }: { footer: SiteFooter; chrome: SiteChrome; site: NavSite }) {
  const site = { ...given, anchors: new Set(given.anchors) };
  const social = (footer.social ?? []).map((s, i) => ({ ...s, i })).filter((s) => s.href && s.href !== "#");
  const n = [...chrome.orgName].length;
  return (
    <footer data-region="footer" className="g-footer">
      <div className="g-wrap">
        <div className="g-footer-top">
          {footer.blurb || footer.tagline || social.length > 0 ? <div className="g-footer-words">
            {footer.blurb ? <p data-cpath="blurb" className="g-footer-blurb">{footer.blurb}</p> : null}
            {footer.tagline ? <p data-cpath="tagline" className="mt-4 font-semibold">{footer.tagline}</p> : null}
            {social.length > 0 ? <p className="g-social">{social.map((s) => <a key={s.i} data-cpath={`social.${s.i}.label`} {...linkProps(site, s.href)}>{s.label}</a>)}</p> : null}
          </div> : null}
          {(footer.columns ?? []).map((col, ci) => (
            <div key={ci}>
              <h3 data-cpath={`columns.${ci}.heading`}>{col.heading}</h3>
              <ul>{col.links.map((l, li) => <li key={li}><a data-cpath={`columns.${ci}.links.${li}.label`} {...linkProps(site, l.href)}>{l.label}</a></li>)}</ul>
            </div>
          ))}
        </div>
        <p data-region="chrome" data-cpath="orgName" className="site-heading g-wordmark" style={{ fontSize: n <= 24 ? `min(${(188 / n).toFixed(1)}cqw, 20rem)` : "clamp(2.4rem, 7.4cqw, 8rem)" }}>{chrome.orgName}</p>
        <p data-cpath="copyright" className="g-copy">{footer.copyright}</p>
      </div>
    </footer>
  );
}
