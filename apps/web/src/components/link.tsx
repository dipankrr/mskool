"use client";

import NextLink from "next/link";
import { useState, type ComponentProps } from "react";

/**
 * next/link, but the page behind it is fetched when someone points at it or
 * tabs to it, not when it scrolls into view. The desk shows dozens of links at
 * once (the sidebar, every row of a list), and fetching them all is requests
 * nobody uses. Pointing comes a moment before the click, so it still opens fast.
 */
export default function Link({ prefetch, onMouseEnter, onFocus, onTouchStart, ...props }: ComponentProps<typeof NextLink>) {
  const [wanted, setWanted] = useState(false);
  return (
    <NextLink
      {...props}
      prefetch={prefetch ?? (wanted ? null : false)}
      onMouseEnter={(e) => { setWanted(true); onMouseEnter?.(e); }}
      onFocus={(e) => { setWanted(true); onFocus?.(e); }}
      onTouchStart={(e) => { setWanted(true); onTouchStart?.(e); }}
    />
  );
}
