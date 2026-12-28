"use client";

import { Suspense, useSyncExternalStore, type ReactNode } from "react";

import { locale } from "@/lib/i18n";

const subscribe = () => () => {};

/**
 * Pages are static files, so their HTML is always English (lib/i18n.ts). In
 * English React picks that HTML up as it is. In Bangla the copy no longer
 * matches it, so this asks React to drop the HTML and draw the page in the
 * browser: throwing while hydrating inside a Suspense boundary does exactly
 * that. The digest is the one Next uses for its own browser-only parts, which
 * keeps the expected throw out of the console.
 *
 * Not in the root layout: a Suspense boundary around the school websites makes
 * their missing pages answer 200 instead of 404.
 *
 * `globals.css` hides the English HTML until then (`data-lang-gate`).
 */
export function LanguageGate({ children }: { children: ReactNode }) {
  return (
    <Suspense fallback={null}>
      <BrowserDrawnInBangla>{children}</BrowserDrawnInBangla>
    </Suspense>
  );
}

function BrowserDrawnInBangla({ children }: { children: ReactNode }) {
  const hydrating = useSyncExternalStore(subscribe, () => false, () => true);
  if (hydrating && locale === "bn" && typeof window !== "undefined") {
    throw Object.assign(new Error("Bangla is drawn in the browser"), {
      digest: "BAILOUT_TO_CLIENT_SIDE_RENDERING",
    });
  }
  return <div data-lang-gate={locale} className="contents">{children}</div>;
}
