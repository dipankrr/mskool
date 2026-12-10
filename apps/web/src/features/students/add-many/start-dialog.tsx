"use client";

import { ChevronRightIcon, FileSpreadsheetIcon, KeyboardIcon, ScrollTextIcon, type LucideIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

import { sheetHref } from "./links";
import { addManyCopy as c } from "./copy";

export type StartTarget = {
  classId: string;
  className: string;
  sections: { id: string; name: string }[];
  /** Null: the whole class. */
  sectionId: string | null;
};

/**
 * Where a draft starts (ADR-084): are these students already here (fills the
 * New admission column for everyone), which section, and where the names are
 * now. Each answer is one click; the sheet opens with the import ready.
 */
export function StartDialog({ target, onClose }: { target: StartTarget; onClose: () => void }) {
  const router = useRouter();
  const [already, setAlready] = useState<boolean | null>(null);
  const [sectionId, setSectionId] = useState<string | null>(target.sectionId ?? (target.sections.length === 1 ? target.sections[0]!.id : null));
  const label = sectionId ? `${target.className} ${target.sections.find((s) => s.id === sectionId)?.name ?? ""}` : target.className;

  const go = (from: "empty" | "excel" | "paper") => {
    if (already === null) return;
    onClose();
    router.push(sheetHref(target.classId, sectionId, { new: already ? "0" : "1", ...(from !== "empty" ? { from } : { add: "1" }) }));
  };

  return (
    <Dialog open onOpenChange={(o) => (!o ? onClose() : undefined)}>
      <DialogContent className="sm:max-w-[560px]">
        <DialogHeader>
          <DialogTitle className="font-heading text-xl font-semibold">{c.start.title(label)}</DialogTitle>
        </DialogHeader>

        <div className="grid gap-5">
          <section>
            <h4 className="mb-2 text-[13px] font-semibold">
              <Num n={1} /> {c.start.already}
            </h4>
            <div className="grid grid-cols-2 gap-2.5">
              {[
                { v: true, t: c.start.alreadyYes, h: c.start.alreadyYesHint },
                { v: false, t: c.start.alreadyNo, h: c.start.alreadyNoHint },
              ].map((x) => (
                <button
                  key={String(x.v)}
                  type="button"
                  role="radio"
                  aria-checked={already === x.v}
                  aria-label={x.t}
                  onClick={() => setAlready(x.v)}
                  className={cn(
                    "rounded-[12px] px-3.5 py-3 text-left shadow-[inset_0_0_0_1.5px_var(--color-line-strong)] transition-shadow hover:shadow-[inset_0_0_0_1.5px_#98A2B3]",
                    already === x.v && "bg-primary-tint/50 shadow-[inset_0_0_0_2px_var(--color-primary)] hover:shadow-[inset_0_0_0_2px_var(--color-primary)]",
                  )}
                >
                  <div className="text-[13.5px] font-semibold">{x.t}</div>
                  <div className="mt-0.5 text-[12.5px] text-muted-foreground">{x.h}</div>
                </button>
              ))}
            </div>
          </section>

          {target.sections.length > 1 ? (
            <section>
              <h4 className="mb-2 text-[13px] font-semibold">
                <Num n={2} /> {c.start.where}
              </h4>
              <div className="flex flex-wrap gap-1.5">
                {[{ id: null as string | null, name: c.start.wholeClass }, ...target.sections].map((s) => (
                  <button
                    key={s.id ?? "all"}
                    type="button"
                    role="radio"
                    aria-checked={sectionId === s.id}
                    onClick={() => setSectionId(s.id)}
                    className={cn(
                      "h-8 rounded-full px-3.5 text-[13px] font-semibold shadow-[inset_0_0_0_1px_var(--color-line-strong)] hover:bg-foreground/5",
                      sectionId === s.id && "bg-foreground text-white shadow-none hover:bg-foreground",
                    )}
                  >
                    {s.id ? `${c.board.section} ${s.name}` : s.name}
                  </button>
                ))}
              </div>
              {sectionId === null ? <p className="mt-1.5 text-xs text-muted-foreground">{c.start.wholeClassHint}</p> : null}
            </section>
          ) : null}

          <section>
            <h4 className="mb-2 text-[13px] font-semibold">
              <Num n={target.sections.length > 1 ? 3 : 2} /> {c.start.from}
            </h4>
            <div className={cn("overflow-hidden rounded-[12px] shadow-[inset_0_0_0_1px_var(--color-border)] transition-opacity", already === null && "opacity-50")}>
              <Source icon={KeyboardIcon} tone="bg-area-students-tint text-area-students" title={c.start.empty} hint={c.start.emptyHint} disabled={already === null} onClick={() => go("empty")} />
              <Source icon={FileSpreadsheetIcon} tone="bg-primary-tint text-primary-strong" title={c.start.excel} hint={c.start.excelHint} disabled={already === null} onClick={() => go("excel")} />
              <Source icon={ScrollTextIcon} tone="bg-area-exams-tint text-area-exams" title={c.start.paper} hint={c.start.paperHint} disabled={already === null} onClick={() => go("paper")} last />
            </div>
            {already === null ? <p className="mt-1.5 text-xs text-muted-foreground">{c.start.pickFirst}</p> : null}
          </section>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function Num({ n }: { n: number }) {
  return <span className="mr-1 inline-grid size-5 place-items-center rounded-full bg-foreground text-[11px] text-white">{n}</span>;
}

function Source({ icon: Icon, tone, title, hint, disabled, onClick, last }: { icon: LucideIcon; tone: string; title: string; hint: string; disabled: boolean; onClick: () => void; last?: boolean }) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      aria-label={title}
      className={cn("group flex w-full items-center gap-3 px-3.5 py-3 text-left hover:bg-sunk disabled:cursor-not-allowed disabled:hover:bg-transparent", !last && "border-b")}
    >
      <span className={cn("grid size-9 shrink-0 place-items-center rounded-[10px]", tone)}>
        <Icon className="size-[18px]" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[13.5px] font-semibold">{title}</span>
        <span className="block text-[12.5px] text-muted-foreground">{hint}</span>
      </span>
      <ChevronRightIcon className="size-4 text-faint transition-transform group-hover:translate-x-0.5" />
    </button>
  );
}
