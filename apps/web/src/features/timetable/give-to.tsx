"use client";

import { useMemo, useState } from "react";
import { toast } from "sonner";

import { cn } from "@/lib/utils";

import { viewsCopy } from "./copy/views";
import * as edits from "@repo/contracts/timetable-edits";
import { Face, Tag } from "./page-parts";
import { useTimetable } from "./use-timetable";
import { sum } from "./views-logic";
import { SearchBox, useWords } from "./views-parts";

const c = viewsCopy.teacher;
const NONE = [0, 0, 0, 0, 0, 0, 0];

/**
 * One subject's periods in one class go to a teacher, all at once where they
 * are free: from another teacher, or from nobody (`from` null).
 */
export function GiveTo({ ownerId, subjectId, from, title, what, load, onDone }: { ownerId: string; subjectId: string; from: string | null; title: string; what: string; load: ReadonlyMap<string, number[]>; onDone: () => void }) {
  const { bundle, board, apply, teacher } = useTimetable();
  const w = useWords();
  const [q, setQ] = useState("");
  const options = useMemo(() => {
    const lessons = board.lessonsOf(ownerId).filter((l) => l.subjectId === subjectId && l.staffId === from);
    const teaches = new Set(bundle.assignments.filter((a) => a.subjectId === subjectId && !a.effectiveTo).map((a) => a.staffId));
    return bundle.teachers
      .filter((t) => t.staffId !== from && t.active && (t.teachesClasses || load.has(t.staffId)))
      .map((t) => ({
        ...t,
        teaches: teaches.has(t.staffId),
        of: lessons.length,
        free: lessons.filter((l) => l.staff2Id !== t.staffId && !board.busy([t.staffId], ownerId, l.weekday, l.period)).length,
        week: sum(load.get(t.staffId) ?? NONE),
      }))
      .sort((x, y) => Number(y.teaches && y.free > 0) - Number(x.teaches && x.free > 0) || y.free - x.free || x.week - y.week);
  }, [board, bundle, ownerId, subjectId, from, load]);
  const found = options.filter((t) => t.name.toLowerCase().includes(q.trim().toLowerCase()));
  const give = (to: (typeof options)[number]) => {
    if (!to.free) return;
    const { doc, moved, left } = edits.handOver(board, ownerId, subjectId, from, to.staffId);
    apply(doc);
    onDone();
    toast.success(c.given(moved, what, to.name), left ? { description: from ? c.leftAs(left, teacher(from)?.name ?? "", to.name) : c.leftNone(left, to.name) } : undefined);
  };
  return (
    <>
      <div className="px-2 pt-1.5 pb-2.5">
        <b className="block font-semibold">{title}</b>
        <span className="text-[12.5px] text-muted-foreground">{c.total(options[0]?.of ?? 0)}</span>
      </div>
      <SearchBox value={q} onChange={setQ} label={c.find} onKeyDown={(e) => { if (e.key === "Enter" && found[0]) give(found[0]); }} />
      <div className="mt-1.5 max-h-[300px] overflow-y-auto">
        {found.map((t) => (
          <button key={t.staffId} type="button" disabled={!t.free} onClick={() => give(t)} className="flex min-h-[44px] w-full items-center gap-2.5 rounded-[9px] px-2 py-1 text-left -outline-offset-2 hover:bg-sunk focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-50 disabled:hover:bg-transparent">
            <Face name={t.name} seed={t.staffId} size={28} />
            <span className="min-w-0 flex-1 leading-[1.3]">
              <b className="block truncate text-[13.5px] font-semibold">{t.name}</b>
              <span className={cn("block text-[12.5px]", t.free === t.of ? "text-primary-strong" : "text-danger")}>{t.free === t.of ? c.freeAll : t.free ? c.freeSome(t.free, t.of) : c.freeNone}</span>
            </span>
            <span className="shrink-0 text-right text-[12px] text-muted-foreground tabular-nums">
              {t.teaches ? <Tag tone="neu" className="mb-0.5 leading-[18px]">{c.teaches(w.short({ subjectId, label: null }))}</Tag> : null}
              <span className="block">{viewsCopy.aWeek(t.week)}</span>
            </span>
          </button>
        ))}
        {found.length === 0 ? <p className="px-2 py-3 text-[13px] text-muted-foreground">{c.none}</p> : null}
      </div>
    </>
  );
}
