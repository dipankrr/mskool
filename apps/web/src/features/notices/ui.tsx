"use client";

import {
  AwardIcon,
  BookOpenIcon,
  BusIcon,
  CalendarHeartIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  FileTextIcon,
  MegaphoneIcon,
  PartyPopperIcon,
  TrophyIcon,
  UsersIcon,
  WalletIcon,
  type LucideIcon,
} from "lucide-react";
import Link from "@/components/link";
import { useEffect, useState, type ReactNode } from "react";

import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Card, Skeleton, Tag, btn, type Tone } from "@/features/fees/desk/ui";
import { cn } from "@/lib/utils";

import { noticesCopy as t } from "./copy";
import type { Detail, Reach, Row, Tag as NoticeTag } from "./data";

export const TAG_ICON: Record<NoticeTag, LucideIcon> = {
  general: MegaphoneIcon,
  academics: BookOpenIcon,
  exams: AwardIcon,
  fees: WalletIcon,
  events: PartyPopperIcon,
  holidays: CalendarHeartIcon,
  meetings: UsersIcon,
  sports: TrophyIcon,
  transport: BusIcon,
};

const STATE_TONE: Record<Exclude<Row["state"], "sent">, Tone> = { waiting: "cau", returned: "cri", scheduled: "neu", taken_back: "neu" };

/** Where the notice stands. Nothing for a plainly sent one. */
export function StateTag({ state }: { state: Row["state"] }) {
  if (state === "sent") return null;
  return <Tag tone={STATE_TONE[state]}>{t.state[state]}</Tag>;
}

export function BackLink() {
  return (
    <Link href="/notices" className="mt-1.5 -mb-1 -ml-1 inline-flex items-center gap-1 rounded-md py-1 pr-2 text-[13px] font-medium text-muted-foreground hover:text-foreground">
      <ChevronLeftIcon className="size-4" aria-hidden />
      {t.back}
    </Link>
  );
}

/** A page-sized word: nothing here, not yours, or it didn't open. */
export function Blank({ title, sub, children }: { title: string; sub?: string; children?: ReactNode }) {
  return (
    <div className="px-6 py-14 text-center">
      <p className="text-[15px] font-semibold">{title}</p>
      {sub ? <p className="mx-auto mt-1 max-w-[52ch] text-[13.5px] leading-relaxed text-muted-foreground">{sub}</p> : null}
      {children ? <div className="mt-4 flex justify-center">{children}</div> : null}
    </div>
  );
}

export function OpenFailed({ title, onRetry }: { title: string; onRetry: () => void }) {
  return (
    <Blank title={title}>
      <button type="button" className={btn.sec} onClick={onRetry}>
        {t.retry}
      </button>
    </Blank>
  );
}

export function PageSkeleton() {
  return (
    <div className="pt-4" aria-busy>
      <Skeleton className="h-9 w-72" />
      <Skeleton className="mt-3 h-4 w-48" />
      <div className="mt-6 grid gap-4 min-[1180px]:grid-cols-[minmax(0,1fr)_320px]">
        <Skeleton className="h-96 rounded-[14px]" />
        <Skeleton className="h-64 rounded-[14px]" />
      </div>
    </div>
  );
}

/** How many it reaches, and plainly how many it won't. */
export function ReachLines({ reach, toFamilies, toStaff }: { reach: Reach; toFamilies: boolean; toStaff: boolean }) {
  const missing = reach.students - reach.studentsWithApp;
  return (
    <div className="grid gap-1 text-[13.5px] tabular-nums">
      {toFamilies ? (
        reach.students === 0 ? (
          <p>{t.reach.nobody}</p>
        ) : (
          <>
            <p>{t.reach.students(reach.students, reach.studentsWithApp)}</p>
            {missing > 0 ? <p className="text-muted-foreground">{t.reach.without(missing)}</p> : null}
          </>
        )
      ) : null}
      {toStaff ? <p>{t.reach.staff(reach.staff)}</p> : null}
    </div>
  );
}

type File = Detail["files"][number];

/** Photos as thumbnails that open large, PDFs as named rows that open in a new tab. */
export function Files({ files }: { files: readonly File[] }) {
  const [open, setOpen] = useState<number | null>(null);
  const photos = files.filter((f) => f.kind === "photo");
  const pdfs = files.filter((f) => f.kind === "pdf");
  return (
    <div className="grid gap-3">
      {photos.length ? (
        <div className="flex flex-wrap gap-2.5">
          {photos.map((f, i) => (
            <button
              key={f.objectId}
              type="button"
              onClick={() => setOpen(i)}
              aria-label={t.detail.openPhoto(f.name)}
              title={f.name}
              className="size-[132px] overflow-hidden rounded-xl bg-sunk shadow-[0_0_0_1px_var(--color-border)] outline-none hover:shadow-[0_0_0_1px_rgb(16_24_40/0.3)] focus-visible:ring-[3px] focus-visible:ring-ring/25"
            >
              <img src={f.thumbUrl ?? f.url} alt="" className="size-full object-cover" />
            </button>
          ))}
        </div>
      ) : null}
      {pdfs.map((f) => (
        <a
          key={f.objectId}
          href={f.url}
          target="_blank"
          rel="noreferrer"
          title={t.detail.openPdf}
          className="flex w-full max-w-[420px] items-center gap-3 rounded-xl px-3 py-2.5 shadow-[0_0_0_1px_var(--color-border)] hover:bg-sunk"
        >
          <FileTextIcon className="size-5 shrink-0 text-muted-foreground" aria-hidden />
          <span className="min-w-0 flex-1 truncate text-[13.5px] font-medium">{f.name}</span>
          <span className="text-xs font-semibold text-muted-foreground">PDF</span>
        </a>
      ))}
      {open !== null && photos[open] ? <PhotoViewer photos={photos} at={open} onMove={setOpen} onClose={() => setOpen(null)} /> : null}
    </div>
  );
}

function PhotoViewer({ photos, at, onMove, onClose }: { photos: readonly File[]; at: number; onMove: (i: number) => void; onClose: () => void }) {
  const photo = photos[at]!;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowLeft" && at > 0) onMove(at - 1);
      if (e.key === "ArrowRight" && at < photos.length - 1) onMove(at + 1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [at, photos.length, onMove]);
  const arrow = "absolute top-1/2 grid size-10 -translate-y-1/2 place-items-center rounded-full bg-card shadow-pop hover:bg-sunk disabled:hidden";
  return (
    <Dialog open onOpenChange={(open) => (!open ? onClose() : undefined)}>
      <DialogContent className="gap-3 p-4 sm:max-w-[min(1000px,calc(100%-4rem))]">
        <DialogTitle className="truncate pr-10 text-[14px] font-semibold">{photo.name}</DialogTitle>
        <div className="relative grid place-items-center">
          <img key={photo.objectId} src={photo.url} alt={photo.name} width={photo.width ?? undefined} height={photo.height ?? undefined} className="h-auto max-h-[78svh] w-auto max-w-full rounded-lg object-contain" />
          <button type="button" className={cn(arrow, "left-2")} disabled={at === 0} aria-label={t.detail.prev} onClick={() => onMove(at - 1)}>
            <ChevronLeftIcon className="size-5" />
          </button>
          <button type="button" className={cn(arrow, "right-2")} disabled={at === photos.length - 1} aria-label={t.detail.next} onClick={() => onMove(at + 1)}>
            <ChevronRightIcon className="size-5" />
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export { Card, Skeleton, Tag, btn };
