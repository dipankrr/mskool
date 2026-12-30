"use client";

import { ArrowLeftRightIcon, DownloadIcon, IdCardIcon, SendIcon, XIcon } from "lucide-react";
import Link from "@/components/link";

import { cn } from "@/lib/utils";

import { deskCopy } from "./copy";

const action =
  "flex h-[34px] items-center gap-[7px] rounded-[9px] px-3 text-[13px] font-semibold whitespace-nowrap text-white outline-none transition-colors duration-150 hover:bg-white/12 focus-visible:ring-2 focus-visible:ring-white/60 disabled:cursor-not-allowed disabled:opacity-45 disabled:hover:bg-transparent";

/**
 * The floating bar for ticked rows (mockup `.bulk`). A zero-height sticky
 * strip at the foot of the list, so it centres on the content column whatever
 * the shell is, and never pushes the table. Print ID cards opens the print
 * screen and Export downloads the ticked rows; the rest wait for their bulk
 * endpoints and say so.
 */
export function BulkBar({
  ids,
  onExport,
  onClear,
}: {
  ids: readonly string[];
  /** Download the ticked rows as CSV; absent when the role can't export. */
  onExport?: () => void;
  onClear: () => void;
}) {
  const count = ids.length;
  const on = count > 0;
  return (
    <div className="pointer-events-none sticky bottom-[22px] z-40 flex h-0 items-start justify-center">
      <div
        role="toolbar"
        aria-label={deskCopy.bulk.selected(count)}
        aria-hidden={!on}
        inert={!on}
        className={cn(
          "pointer-events-auto flex items-center gap-1 rounded-[14px] bg-foreground py-1.5 pr-1.5 pl-4 text-white shadow-[0_12px_32px_rgb(16_24_40/0.28)] transition-[transform,opacity] duration-200 ease-[cubic-bezier(.2,.8,.2,1)]",
          on ? "-translate-y-full opacity-100" : "translate-y-0 opacity-0",
        )}
      >
        <span className="mr-2.5 font-semibold whitespace-nowrap tabular-nums" aria-live="polite">
          {deskCopy.bulk.selected(count)}
        </span>
        <Link
          href={`/print/id-cards?ids=${ids.join(",")}`}
          title={deskCopy.bulk.printTitle}
          className={action}
        >
          <IdCardIcon aria-hidden className="size-[15px]" />
          {deskCopy.bulk.printIdCards}
        </Link>
        <button type="button" disabled title={deskCopy.bulk.soon} className={action}>
          <SendIcon aria-hidden className="size-[15px]" />
          {deskCopy.bulk.sendLogin}
        </button>
        <button type="button" disabled title={deskCopy.bulk.soon} className={action}>
          <ArrowLeftRightIcon aria-hidden className="size-[15px]" />
          {deskCopy.bulk.moveSection}
        </button>
        <button type="button" disabled={!onExport} title={onExport ? deskCopy.bulk.exportTitle : undefined} onClick={onExport} className={action}>
          <DownloadIcon aria-hidden className="size-[15px]" />
          {deskCopy.bulk.export}
        </button>
        <span className="mx-1 h-5 w-px bg-white/20" aria-hidden />
        <button type="button" aria-label={deskCopy.bulk.clear} title={deskCopy.bulk.clear} onClick={onClear} className={cn(action, "w-[34px] justify-center px-0")}>
          <XIcon aria-hidden className="size-[15px]" />
        </button>
      </div>
    </div>
  );
}
