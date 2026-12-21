"use client";

import { type ReactNode, useSyncExternalStore } from "react";

const subscribe = () => () => {};

/**
 * Renders its children only in the browser. Used by the root layout when the
 * page is in Bangla: copy modules pick their language from `<html lang>`, which
 * only the browser reads, so a server render would be English and fail to
 * hydrate. See `lib/i18n.ts`.
 */
export function ClientOnly({ children }: { children: ReactNode }) {
  const inBrowser = useSyncExternalStore(subscribe, () => true, () => false);
  return inBrowser ? children : null;
}
