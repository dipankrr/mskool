"use client";

import { useConnection } from "@/lib/connection";
import { copy } from "@/lib/copy";
import { lostMessage, toFriendlyError } from "@/lib/errors";
import { cn } from "@/lib/utils";

type Read = { isLoadingError: boolean; error: unknown; refetch: () => unknown };

/** True when one of these reads failed with nothing to show, so an empty list would be a false claim. */
export function readFailed(...reads: Read[]): boolean {
  return reads.some((r) => r.isLoadingError);
}

/**
 * In place of a list that didn't load. Never draw "nothing here" for a read
 * that failed (ADR-130). A lost one fills itself in when mskool is back.
 */
export function LoadFailed({ of, className }: { of: readonly Read[]; className?: string }) {
  const status = useConnection();
  const failed = of.filter((r) => r.isLoadingError);
  const friendly = toFriendlyError(failed[0]?.error);
  return (
    <div role="alert" className={cn("flex flex-wrap items-center gap-x-4 gap-y-2 px-[18px] py-5 text-[13.5px] text-muted-foreground", className)}>
      <span>{friendly.kind === "network" ? lostMessage(status) : friendly.message}</span>
      {friendly.retryable ? (
        <button type="button" className="font-semibold text-foreground underline underline-offset-2" onClick={() => failed.forEach((r) => void r.refetch())}>
          {copy.common.retry}
        </button>
      ) : null}
    </div>
  );
}
