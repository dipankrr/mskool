"use client";

import type { SiteChrome, SiteLink } from "@repo/contracts";
import { Menu, X } from "lucide-react";
import { useEffect, useState } from "react";

import { linkProps, siteWords, type SiteCtx } from "./context";
import { SiteImage } from "./site-image";

/** The same site facts, with a list in place of a Set so they can cross to the browser. */
type NavSite = Omit<SiteCtx, "anchors"> & { anchors: string[] };

/**
 * The header: an optional announcement line, a contact strip, then the menu.
 * The playful look floats a glass pill over the page; the others keep a solid
 * bar at the top. With `overlay` that bar starts see-through over the opening
 * photo and turns solid on scroll.
 */
export function SiteNav({ chrome, nav, site: given, overlay = false }: { chrome: SiteChrome; nav: SiteLink[]; site: NavSite; overlay?: boolean }) {
  const site = { ...given, anchors: new Set(given.anchors) };
  const t = siteWords(site.lang);
  const [open, setOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const playful = site.look === "playful";
  const clear = overlay && !scrolled && !open;

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const bar = chrome.topbar;
  const hasBar = Boolean(bar && (bar.phone || bar.email || bar.hours));
  const line = chrome.announcement?.text ? chrome.announcement : null;
  const home = linkProps(site, "/").href || "/";

  const brand = (
    <a href={home} data-region="chrome" className="flex min-w-0 items-center gap-2.5">
      {chrome.logoUrl ? (
        <span data-cpath="logoUrl" className="shrink-0">
          <SiteImage src={chrome.logoUrl} alt="" width={48} height={48} className={playful ? "size-10 rounded-full bg-white object-contain p-0.5" : `size-11 object-contain ${site.look === "grand" ? "rounded-full bg-white p-0.5" : ""}`} />
        </span>
      ) : null}
      <span className="min-w-0">
        <span data-cpath="orgName" className="site-heading block truncate text-lg sm:text-xl">{chrome.orgName}</span>
        {!playful && chrome.tagline ? <span data-cpath="tagline" className="hidden truncate text-xs opacity-70 sm:block">{chrome.tagline}</span> : null}
      </span>
    </a>
  );
  const links = nav.map((item, i) => (
    <a key={i} data-cpath={`${i}.label`} {...linkProps(site, item.href)} className="site-nav-link whitespace-nowrap text-[15px] font-semibold">{item.label}</a>
  ));
  const toggle = (
    <button type="button" aria-expanded={open} aria-controls="site-menu" aria-label={open ? t.closeMenu : t.openMenu} onClick={() => setOpen((v) => !v)} className={`grid size-11 shrink-0 place-items-center lg:hidden ${playful ? "rounded-full bg-white/10" : ""}`}>
      {open ? <X className="size-6" /> : <Menu className="size-6" />}
    </button>
  );
  const menu = open ? (
    <div id="site-menu" data-region="nav" className={playful ? "site-glass pointer-events-auto mt-2 !rounded-3xl p-3 lg:hidden" : "border-t border-[color-mix(in_srgb,var(--site-ink)_12%,transparent)] px-4 py-3 lg:hidden"}>
      {nav.map((item, i) => (
        <a key={i} data-cpath={`${i}.label`} {...linkProps(site, item.href)} onClick={() => setOpen(false)} className="block px-3 py-3 text-base font-semibold">{item.label}</a>
      ))}
    </div>
  ) : null;

  return (
    <>
      {line ? (
        <p data-region="chrome" className="relative z-[51] bg-[var(--site-accent)] px-4 py-2 text-center text-sm font-bold text-[var(--site-on-accent)]">
          {line.href ? (
            <a {...linkProps(site, line.href)} data-cpath="announcement.text" className="underline underline-offset-4">{line.text}</a>
          ) : (
            <span data-cpath="announcement.text">{line.text}</span>
          )}
        </p>
      ) : null}
      {hasBar ? (
        <div data-region="chrome" className="relative z-40 bg-[color-mix(in_srgb,var(--site-primary)_86%,black)] px-4 py-1.5 text-[13px] text-[var(--site-on-primary)]">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-center gap-x-6 gap-y-1">
            {bar?.phone ? <a data-cpath="topbar.phone" href={`tel:${bar.phone.replace(/[^\d+]/g, "")}`} className="hover:underline">{bar.phone}</a> : null}
            {bar?.email ? <a data-cpath="topbar.email" href={`mailto:${bar.email}`} className="hidden hover:underline sm:inline">{bar.email}</a> : null}
            {bar?.hours ? <span data-cpath="topbar.hours" className="hidden sm:inline">{bar.hours}</span> : null}
          </div>
        </div>
      ) : null}
      {playful ? (
        <header className="pointer-events-none sticky top-3 z-50 h-0 text-[var(--site-on-primary)]">
          <div className="mx-auto w-[min(1120px,94vw)] pt-3">
            <nav aria-label={t.mainMenu} className={`site-glass pointer-events-auto flex items-center justify-between gap-4 py-2 pl-4 pr-2 transition-shadow lg:pr-6 ${scrolled ? "shadow-[0_18px_50px_rgba(0,0,0,0.35)]" : ""}`}>
              {brand}
              <div data-region="nav" className="hidden items-center gap-5 lg:flex">{links}</div>
              {toggle}
            </nav>
            {menu}
          </div>
        </header>
      ) : (
        <header className={`sticky top-0 z-50 ${overlay ? "h-0" : ""}`}>
          <div className={`transition-[background-color,color,box-shadow] duration-300 ${clear ? "text-[var(--site-on-primary)]" : "bg-[var(--site-surface)] text-[var(--site-ink)]"} ${scrolled ? "shadow-[0_1px_0_rgba(0,0,0,0.08),0_8px_24px_rgba(0,0,0,0.06)]" : ""}`}>
          <nav aria-label={t.mainMenu} className="mx-auto flex max-w-6xl items-center justify-between gap-6 px-4 py-3 md:px-6">
            {brand}
            <div data-region="nav" className="hidden items-center gap-6 lg:flex">{links}</div>
            {toggle}
          </nav>
          {menu}
          </div>
        </header>
      )}
    </>
  );
}
