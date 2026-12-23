"use client";

import { useState, type ReactNode } from "react";

import { cn } from "@/lib/utils";

/** The school's logo (ADR-099) on white, or `fallback` when there is none or it can't load. */
export function SchoolLogo({ url, className, fallback }: { url: string | null | undefined; className?: string; fallback: ReactNode }) {
  const [broken, setBroken] = useState<string | null>(null);
  if (!url || broken === url) return <>{fallback}</>;
  return (
    <span className={cn("grid shrink-0 place-items-center overflow-hidden bg-white p-[3px] shadow-[inset_0_0_0_1px_rgb(16_24_40/0.1)]", className)}>
      {/* A signed link that changes every few hours: nothing for next/image to cache. */}
      <img src={url} alt="" className="size-full object-contain" onError={() => setBroken(url)} />
    </span>
  );
}
