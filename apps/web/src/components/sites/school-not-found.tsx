"use client";

import type { PublicSitePayload } from "@repo/contracts";
import { createContext, useContext, type ReactNode } from "react";

import { siteWords } from "./context";
import { textOn, themeStyle } from "./theme";

type School = Pick<PublicSitePayload["content"], "theme" | "language"> & { orgName: string };

const SchoolContext = createContext<School | null>(null);

/** Tells the not-found page which school's address it is on; a not-found page is given no params. */
export function SchoolForNotFound({ school, children }: { school: School | null; children: ReactNode }) {
  return <SchoolContext value={school}>{children}</SchoolContext>;
}

/** A wrong page on a school's own address looks like the school and leads home. */
export function SchoolNotFound({ otherwise }: { otherwise: ReactNode }) {
  const school = useContext(SchoolContext);
  if (!school) return otherwise;
  const { theme, language, orgName } = school;
  const t = siteWords(language ?? "en");
  return (
    <main lang={language ?? "en"} data-look={theme.look ?? "playful"} style={themeStyle(theme)} className="site-root grid min-h-[100dvh] place-items-center px-6 text-center">
      <div className="max-w-md">
        <p className="font-semibold">{orgName}</p>
        <h1 className="site-heading mt-4 text-3xl" style={{ color: theme.colorPrimary }}>{t.notFound}</h1>
        <p className="mt-3">{t.notFoundBody}</p>
        {/* A full load, so the home page never comes from a half-loaded one. */}
        <a href="/" className="site-btn mt-8" style={{ background: theme.colorAccent, color: textOn(theme.colorAccent) }}>{t.home}</a>
      </div>
    </main>
  );
}
