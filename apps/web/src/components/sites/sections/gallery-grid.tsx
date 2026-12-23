"use client";

import type { GallerySection, SiteLanguage } from "@repo/contracts";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

import { siteWords } from "../context";
import { SiteImage } from "../site-image";

const FIRST = 24;
const round = "absolute grid size-11 place-items-center rounded-full bg-white/15 text-white transition-colors hover:bg-white/30";

/** The photo wall and its viewer. A long gallery opens with the first 24, so the page stays short. */
export function GalleryGrid({ images, lang }: { images: GallerySection["images"]; lang: SiteLanguage }) {
  const t = siteWords(lang);
  const [all, setAll] = useState(false);
  const [open, setOpen] = useState<number | null>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  // Keep each photo's place in the saved list: the editor's canvas needs it.
  const photos = images.map((img, i) => ({ ...img, i })).filter((p) => p.url);
  const shown = all ? photos : photos.slice(0, FIRST);
  const count = photos.length;

  const close = useCallback(() => {
    setOpen(null);
    opener.current?.focus();
  }, []);
  const step = useCallback((by: number) => setOpen((i) => (i === null ? null : (i + by + count) % count)), [count]);
  const isOpen = open !== null;

  useEffect(() => {
    if (!isOpen) return;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
      if (e.key === "ArrowRight") step(1);
      if (e.key === "ArrowLeft") step(-1);
    };
    window.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
    };
  }, [isOpen, close, step]);

  const current = open === null ? null : photos[open];

  return (
    <>
      <div className="site-masonry mt-12">
        {shown.map((img, n) => (
          <button
            key={`${img.url}-${img.i}`}
            type="button"
            data-cpath={`images.${img.i}.url`}
            onClick={(e) => {
              opener.current = e.currentTarget;
              setOpen(n);
            }}
            className="site-shot block w-full overflow-hidden"
            aria-label={img.alt || t.photo(n + 1, count)}
          >
            <SiteImage src={img.url} alt="" width={600} height={450} sizes="(min-width: 1024px) 33vw, 50vw" className="w-full object-cover" />
          </button>
        ))}
      </div>
      {!all && count > FIRST ? (
        <div className="mt-8 text-center">
          <button type="button" onClick={() => setAll(true)} className="site-btn site-btn-line site-on-page">{t.showAll(count)}</button>
        </div>
      ) : null}

      {current ? (
        <div role="dialog" aria-modal="true" aria-label={t.viewer} className="fixed inset-0 z-[60] grid place-items-center bg-black/90 p-4" onClick={close}>
          {/* The viewer shows the full file, not a resized one. */}
          <img src={current.url} alt={current.alt} onClick={(e) => e.stopPropagation()} className="max-h-[82vh] max-w-full object-contain" />
          <button ref={closeRef} type="button" onClick={close} aria-label={t.close} className={`${round} right-4 top-4`}><X className="size-5" /></button>
          {count > 1 ? (
            <>
              <button type="button" aria-label={t.previous} onClick={(e) => { e.stopPropagation(); step(-1); }} className={`${round} left-3 sm:left-6`}><ChevronLeft className="size-6" /></button>
              <button type="button" aria-label={t.next} onClick={(e) => { e.stopPropagation(); step(1); }} className={`${round} right-3 sm:right-6`}><ChevronRight className="size-6" /></button>
            </>
          ) : null}
          <p className="absolute bottom-5 max-w-[80vw] text-center text-sm text-white/85">{current.alt ? `${current.alt} · ` : ""}{(open ?? 0) + 1} / {count}</p>
        </div>
      ) : null}
    </>
  );
}
