"use client";

import { trpc } from "@/lib/trpc/client";

/**
 * Reloads every fee read after a correction, without waiting for them. Not the
 * move preview: the dialog that asked is closing, and a student already moved
 * has nothing left to preview.
 */
export function useRefreshFees() {
  const utils = trpc.useUtils();
  return () => void utils.fees.invalidate(undefined, { predicate: (q) => (q.queryKey[0] as string[] | undefined)?.at(-1) !== "previewMove" });
}
