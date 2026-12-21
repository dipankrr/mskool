"use client";

import { cn } from "@/lib/utils";
import { locale, LOCALES, switchLocale } from "@/lib/i18n";

import { shellCopy as t } from "./copy";

const LANGUAGE_SHORT = { en: "EN", bn: "বাং" } as const;

/**
 * English or Bangla, always one click away: in the top bar and on the sign-in
 * page. Switching reloads the page (lib/i18n.ts).
 */
export function LanguageSwitch({ className }: { className?: string }) {
  return (
    <div
      role="group"
      aria-label={t.language}
      className={cn("flex h-8 items-center rounded-full border bg-card p-0.5 text-[12px] font-semibold", className)}
    >
      {LOCALES.map((l) => (
        <button
          key={l}
          type="button"
          aria-pressed={locale === l}
          onClick={() => (locale === l ? undefined : switchLocale(l))}
          className={
            locale === l
              ? "h-full rounded-full bg-foreground px-2.5 text-background"
              : "h-full rounded-full px-2.5 text-muted-foreground hover:text-foreground"
          }
        >
          {LANGUAGE_SHORT[l]}
        </button>
      ))}
    </div>
  );
}
