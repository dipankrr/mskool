"use client";

import { CheckIcon, CloudOffIcon, WifiOffIcon } from "lucide-react";
import { useEffect, useState } from "react";

import { connection, useConnection } from "@/lib/connection";
import { copy } from "@/lib/copy";
import { cn } from "@/lib/utils";

/** How long "Back online" stays before the chip goes. */
const BACK_MS = 2_000;

/**
 * There only while mskool can't be reached, and for a moment after. It sits in
 * the top bar, which never scrolls away, so nothing on the page moves.
 */
export function ConnectionChip() {
  const status = useConnection();
  const [seen, setSeen] = useState(status);
  const [back, setBack] = useState(false);
  if (seen !== status) {
    setSeen(status);
    setBack(status === "ok");
  }

  useEffect(() => {
    if (!back) return;
    const timer = setTimeout(() => setBack(false), BACK_MS);
    return () => clearTimeout(timer);
  }, [back]);

  const e = copy.errors;
  const down = status !== "ok";
  const Icon = !down ? CheckIcon : status === "offline" ? WifiOffIcon : CloudOffIcon;
  return (
    <div role="status" className="min-w-0">
      {down || back ? (
        <span
          data-testid="connection-chip"
          className={cn(
            "flex h-[34px] min-w-0 items-center gap-1.5 rounded-full px-3 text-[13px] font-medium",
            down ? "bg-foreground text-background" : "bg-primary text-primary-foreground",
          )}
        >
          <Icon className="size-4 shrink-0" aria-hidden />
          <span className="truncate">{!down ? e.backChip : status === "offline" ? e.offlineChip : e.serverChip}</span>
          {down ? (
            <button type="button" className="ml-1 shrink-0 underline underline-offset-2" onClick={() => void connection.checkNow()}>
              {e.tryNow}
            </button>
          ) : null}
        </span>
      ) : null}
    </div>
  );
}
