"use client";

import type { PublicSiteContent, SiteTheme } from "@repo/contracts";
import { CheckIcon } from "lucide-react";

import { contrast, SITE_FONTS, textOn } from "@/components/sites/theme";
import { cn } from "@/lib/utils";

import { siteCopy as t } from "./copy";
import { BANGLA_FONTS, PALETTES, TEMPLATES, type PaletteName } from "./templates";

type ColourKey = keyof typeof t.colourNames;
const COLOURS = Object.keys(t.colourNames) as ColourKey[];

/** Short hex to the full form the colour input wants. */
const full = (hex: string) => (hex.length < 6 ? `#${[...hex.slice(1, 4)].map((c) => c + c).join("")}` : hex.slice(0, 7));

export function DesignPanel({ content, change, readOnly }: { content: PublicSiteContent; change: (fn: (c: PublicSiteContent) => PublicSiteContent, tag?: string) => void; readOnly: boolean }) {
  const theme = content.theme;
  const bangla = content.language === "bn";
  const set = (next: Partial<SiteTheme>, tag = "") => change((c) => ({ ...c, theme: { ...c.theme, ...next } }), tag);
  const look = theme.look ?? "playful";
  const unreadable = contrast(theme.colorInk, theme.colorSurface) < 4.5 || contrast(theme.colorInk, theme.colorSurfaceAlt) < 4.5 || contrast(theme.colorOnPrimary, theme.colorPrimary) < 4.5 || contrast(textOn(theme.colorAccent), theme.colorAccent) < 3;
  const fonts = Object.entries(SITE_FONTS).filter(([, f]) => !bangla || f.bangla);
  const heading = "text-[13px] font-semibold";
  return (
    <div className="grid gap-6">
      <section className="grid gap-2">
        <h3 className={heading}>{t.template}</h3>
        <div className="grid grid-cols-2 gap-2">
          {TEMPLATES.map((tpl) => {
            const chosen = look === (tpl.theme.look ?? "playful") && theme.colorPrimary.toLowerCase() === tpl.theme.colorPrimary.toLowerCase() && theme.colorAccent.toLowerCase() === tpl.theme.colorAccent.toLowerCase();
            return (
              <button
                key={tpl.id}
                type="button"
                disabled={readOnly}
                aria-pressed={chosen}
                onClick={() => set({ ...tpl.theme, ...(bangla ? BANGLA_FONTS[tpl.theme.look ?? "playful"] : tpl.language === "bn" ? { fontHeading: "Lora", fontBody: "Source Sans 3" } : {}) })}
                className={cn("overflow-hidden rounded-[10px] border text-left", chosen ? "border-primary ring-1 ring-primary" : "hover:border-line-strong")}
              >
                <span className="flex h-12 items-center gap-1.5 px-2.5" style={{ background: tpl.theme.colorPrimary }} aria-hidden>
                  <span className="h-1.5 w-9 rounded-full" style={{ background: tpl.theme.colorOnPrimary }} />
                  <span className="h-3.5 w-7" style={{ background: tpl.theme.colorAccent, borderRadius: tpl.theme.look === "grand" ? 0 : tpl.theme.look === "classic" ? 2 : tpl.theme.look === "modern" ? 5 : 99 }} />
                </span>
                <span className="block px-2.5 py-1.5 text-[12.5px] font-semibold">{t.templates[tpl.id]![0]}</span>
                <span className="block px-2.5 pb-2 text-xs text-muted-foreground">{t.looks[tpl.theme.look ?? "playful"]}</span>
              </button>
            );
          })}
        </div>
        <p className="text-[12.5px] text-muted-foreground">{t.templateHint}</p>
      </section>

      <section className="grid gap-2">
        <h3 className={heading}>{t.colours}</h3>
        <div className="grid grid-cols-4 gap-2">
          {(Object.keys(PALETTES) as PaletteName[]).map((name) => {
            const p = PALETTES[name];
            const chosen = COLOURS.every((k) => theme[k].toLowerCase() === p[k].toLowerCase());
            return (
              <button key={name} type="button" disabled={readOnly} aria-pressed={chosen} onClick={() => set(p)} className="grid justify-items-center gap-1 text-xs">
                <span className={cn("relative flex h-10 w-full overflow-hidden rounded-[10px] border", chosen && "ring-2 ring-primary ring-offset-1")} aria-hidden>
                  <span className="flex-[2]" style={{ background: p.colorPrimary }} />
                  <span className="flex-1" style={{ background: p.colorAccent }} />
                  <span className="flex-1" style={{ background: p.colorSurfaceAlt }} />
                  {chosen ? <CheckIcon className="absolute top-3 left-2 size-4 text-white" /> : null}
                </span>
                {t.palettes[name]}
              </button>
            );
          })}
        </div>
        <details className="group">
          <summary className="cursor-pointer py-1 text-[13px] font-medium text-primary-strong">{t.ownColours}</summary>
          <div className="mt-2 grid grid-cols-2 gap-2">
            {COLOURS.map((key) => (
              <label key={key} className="flex items-center gap-2 text-[12.5px]">
                <input type="color" className="size-8 shrink-0 cursor-pointer rounded-md border bg-card p-0.5" value={full(theme[key])} disabled={readOnly} onChange={(e) => set({ [key]: e.target.value }, key)} />
                {t.colourNames[key]}
              </label>
            ))}
          </div>
        </details>
        {unreadable ? <p role="status" className="rounded-[10px] bg-caution-tint px-3 py-2 text-[12.5px] text-caution">{t.hardToRead}</p> : null}
      </section>

      <section className="grid gap-2">
        <h3 className={heading}>{t.fonts}</h3>
        {(["fontHeading", "fontBody"] as const).map((key) => (
          <label key={key} className="grid grid-cols-[80px_1fr] items-center gap-2 text-[13px]">
            {key === "fontHeading" ? t.headingFont : t.bodyFont}
            <select className="h-9 rounded-[10px] border border-line-strong bg-card px-2.5 text-sm" value={theme[key]} disabled={readOnly} onChange={(e) => set({ [key]: e.target.value })}>
              {fonts.some(([name]) => name === theme[key]) ? null : <option value={theme[key]}>{theme[key]}</option>}
              {fonts.map(([name]) => <option key={name} value={name}>{name}</option>)}
            </select>
          </label>
        ))}
      </section>
    </div>
  );
}
