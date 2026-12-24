"use client";

import { Popover } from "@base-ui/react/popover";
import type { TimetableLesson } from "@repo/contracts/timetable";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { cn } from "@/lib/utils";

import type { Doc } from "@repo/contracts/timetable-board";
import { classCopy as c } from "./copy/class";
import { DAYS, LABEL_TONE, subjectTones } from "./desk";
import { useTimetable } from "./use-timetable";

/** What is open beside the grid. One at a time, anchored to the element with the same `data-pop`, or to a cell. */
export type Pop =
  | { type: "cell"; key: string; q: string; askTeacher?: boolean }
  | { type: "day"; weekday: number }
  | { type: "row"; period: number }
  | { type: "fill"; at: "tray" | "start" }
  | { type: "staff"; subjectId: string }
  | { type: "picker" };

export const popId = (pop: Pop) =>
  pop.type === "cell" ? pop.key : pop.type === "day" ? `day-${pop.weekday}` : pop.type === "row" ? `row-${pop.period}` : pop.type === "fill" ? `fill-${pop.at}` : pop.type === "staff" ? `staff-${pop.subjectId}` : "picker";
export const selectorOf = (pop: Pop) => (pop.type === "cell" ? `[data-k="${pop.key}"]` : `[data-pop="${popId(pop)}"]`);

const first = (name: string) => name.split(" ")[0]!;

/** The short words of a grid: "6 A", "Anita", "Mon P3", and each subject's colour. */
export function useWords() {
  const { bundle, board, section, subject, teacher } = useTimetable();
  return useMemo(() => {
    const tones = subjectTones(bundle.subjects.map((s) => s.subjectId));
    const sectionName = (id: string) => {
      const s = section(id);
      return s ? `${s.className.replace(/^(class|ক্লাস)\s+/i, "")}\u00a0${s.name}` : "";
    };
    const klass = (ownerId: string) => board.sections(ownerId).map(sectionName).join(" + ");
    const teacherName = (id: string | null | undefined) => (id ? (teacher(id)?.name ?? "") : "");
    return {
      klass,
      teacher: teacherName,
      firstName: (id: string | null | undefined) => first(teacherName(id)),
      what: (l: Pick<TimetableLesson, "subjectId" | "label">) => (l.subjectId ? (subject(l.subjectId)?.name ?? "") : (l.label ?? "")),
      /** The subject's short name, only when its full one is too long for a cell. */
      short: (l: Pick<TimetableLesson, "subjectId">) => {
        const s = l.subjectId ? subject(l.subjectId) : undefined;
        return s && s.name.length > 10 ? (s.shortName ?? "") : "";
      },
      tone: (l: Pick<TimetableLesson, "subjectId">) => (l.subjectId ? (tones.get(l.subjectId) ?? LABEL_TONE) : LABEL_TONE),
      where: (weekday: number, period: number) => `${DAYS[weekday]} ${c.period(period + 1)}`,
      /** The other classes a joint lesson is taught to. */
      others: (key: string) => board.members(key).filter((k) => k !== key).map((k) => klass(k.split("|")[0]!)),
    };
  }, [bundle, board, section, subject, teacher]);
}
export type Words = ReturnType<typeof useWords>;

const TOAST = "timetable-class";

/** Applies an edit and says what it did, with Undo that can only take back that same edit. */
export function useDid() {
  const model = useTimetable();
  const latest = useRef(model);
  const said = useRef<Doc | null>(null);
  useEffect(() => {
    latest.current = model;
    if (said.current && said.current !== model.board.doc) {
      said.current = null;
      toast.dismiss(TOAST);
    }
  }, [model]);
  useEffect(() => () => void toast.dismiss(TOAST), []);
  return useMemo(() => {
    const say = (message: string) => {
      said.current = null;
      toast(message, { id: TOAST, action: undefined });
    };
    return {
      say,
      did: (doc: Doc, message?: string) => {
        latest.current.apply(doc);
        if (!message) return;
        said.current = doc;
        toast(message, { id: TOAST, duration: 6000, action: { label: c.undo, onClick: () => { if (latest.current.board.doc === doc) latest.current.undo(); } } });
      },
    };
  }, []);
}
export type Did = ReturnType<typeof useDid>;

/** The one floating panel of the class view. */
export function ClassPop({ pop, focusAfter, onClose, onEscape, children }: {
  pop: Pop | null;
  /** Where the keyboard goes when the panel shuts; nothing set leaves it alone. Read once. */
  focusAfter: React.RefObject<string | null>;
  onClose: (refocus: boolean) => void;
  onEscape: () => boolean;
  children: React.ReactNode;
}) {
  const [anchor, setAnchor] = useState<Element | null>(null);
  const selector = pop ? selectorOf(pop) : null;
  useLayoutEffect(() => {
    if (selector) setAnchor(document.querySelector(selector));
  }, [selector]);
  const beside = pop?.type === "cell" || pop?.type === "row";
  return (
    <Popover.Root
      open={Boolean(pop && anchor)}
      onOpenChange={(open, details) => {
        if (open) return;
        // The cell or button that was clicked decides for itself what opens next.
        if (details.reason === "outside-press" && details.event.target instanceof Element && details.event.target.closest("[data-k],[data-pop]")) return;
        if (details.reason === "escape-key" && onEscape()) return;
        onClose(details.reason === "escape-key");
      }}
    >
      <Popover.Portal>
        <Popover.Positioner anchor={anchor} side={beside ? "right" : "bottom"} align={pop?.type === "fill" && pop.at === "tray" ? "end" : "start"} sideOffset={beside ? 8 : 6} collisionPadding={12} className="z-50">
          <Popover.Popup
            initialFocus={false}
            finalFocus={() => {
              const to = focusAfter.current;
              focusAfter.current = null;
              return (to && document.querySelector<HTMLElement>(to)) || false;
            }}
            className={cn(
              "overflow-y-auto overscroll-contain rounded-[14px] bg-popover p-2 text-sm text-popover-foreground shadow-pop outline-none",
              "transition-[opacity,transform] duration-100 ease-out data-[starting-style]:translate-y-1 data-[starting-style]:opacity-0 motion-reduce:transition-none",
              pop?.type === "picker" ? "max-h-[var(--available-height)] max-w-[calc(100vw-24px)] px-2.5" : "max-h-[min(600px,var(--available-height))] w-[336px]",
            )}
          >
            {children}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

// ── Small parts the panels share ───────────────────────────────────────────

export function PanelTitle({ title, sub, before }: { title: string; sub?: string; before?: React.ReactNode }) {
  return (
    <div className="flex items-center gap-2 px-1.5 pt-1 pb-2">
      {before}
      <h3 className="font-heading text-base leading-tight font-semibold">{title}</h3>
      {sub ? <span className="text-[13px] text-muted-foreground tabular-nums">{sub}</span> : null}
    </div>
  );
}

export const Lab = ({ children, className }: { children: React.ReactNode; className?: string }) => <div className={cn("px-1.5 pt-1 pb-1.5 text-[12.5px] font-medium text-muted-foreground", className)}>{children}</div>;

export const optClass = "flex min-h-[42px] w-full items-center gap-2.5 rounded-[9px] px-2 py-1 text-left outline-none hover:bg-sunk focus-visible:bg-neutral-tint disabled:hover:bg-transparent";
export const chipClass =
  "h-8 min-w-0 rounded-lg bg-sunk px-2.5 text-[12.5px] font-semibold whitespace-nowrap text-ink-2 shadow-[inset_0_0_0_1px_var(--border)] outline-none enabled:hover:shadow-[inset_0_0_0_1.5px_var(--primary)] focus-visible:ring-[3px] focus-visible:ring-primary/20 disabled:text-faint";
export const chipOn = "bg-primary-tint text-primary-strong shadow-[inset_0_0_0_1.5px_var(--primary)] disabled:text-primary-strong";

/** The coloured square with a subject's letters. */
export function Swatch({ name, tone, size = "md", dim }: { name: string; tone: React.CSSProperties; size?: "md" | "lg"; dim?: boolean }) {
  const words = name.split(/\s+/).filter(Boolean);
  const text = words.length > 1 ? words.slice(0, 2).map((w) => Array.from(w)[0]).join("") : Array.from(name).slice(0, 2).join("");
  return (
    <span aria-hidden style={tone} className={cn("grid shrink-0 place-items-center overflow-hidden rounded-lg bg-[var(--tint)] font-semibold text-[var(--ink)]", size === "lg" ? "size-8 text-[12.5px]" : "size-7 text-[11.5px]", dim && "opacity-45")}>
      {text}
    </span>
  );
}

/** Two lines of an option: what, and under it who or why not. */
export function TwoLines({ title, sub, bad, dim }: { title: string; sub?: string; bad?: boolean; dim?: boolean }) {
  return (
    <span className="min-w-0 flex-1 leading-[1.3]">
      <b className={cn("block truncate text-[13.5px] font-semibold", dim && "text-muted-foreground")}>{title}</b>
      {sub ? <small className={cn("block truncate text-[12.5px] text-muted-foreground", bad && "text-danger")}>{sub}</small> : null}
    </span>
  );
}
