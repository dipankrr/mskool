"use client";

import { addDays } from "@repo/contracts/timetable";
import { useMemo, useState } from "react";
import { toast } from "sonner";

import { viewsCopy } from "./copy/views";
import { useDesk } from "./desk";
import * as edits from "@repo/contracts/timetable-edits";
import { DeskDialog, Field, Seg, fmtDate, inputClass } from "./page-parts";
import { todayLocal, useTimetable } from "./use-timetable";
import { groupInTheWay, newClashes, nextBoard, separateToday } from "./views-logic";
import { ClashNote, useWords } from "./views-parts";

const c = viewsCopy.separate;

/** Changes when sections stop sharing a timetable, or ends it today. */
export function SeparateDialog({ groupId, onClose }: { groupId: string; onClose: () => void }) {
  const { bundle, board, apply } = useTimetable();
  const { openClass } = useDesk();
  const w = useWords();
  const group = board.setup.groups.find((g) => g.id === groupId);
  const [mode, setMode] = useState<"now" | "date">("now");
  const [to, setTo] = useState(group?.to ?? "");
  // Going back to an empty timetable helps nobody, so those start with the shared one.
  const [keep, setKeep] = useState<string[]>(() => group?.sectionIds.filter((s) => board.filled(s) === 0) ?? []);
  const today = todayLocal();
  const earliest = group && group.from > board.from ? group.from : board.from;
  const end = bundle.session.endDate;
  const blocker = group && to ? groupInTheWay(board.setup, group.sectionIds, group.from, to, group.id) : null;
  const problem =
    mode === "now" ? null
    : !to || to < earliest ? c.tooEarly(fmtDate(earliest))
    : to > end ? viewsCopy.together.outside(fmtDate(earliest), fmtDate(end))
    : blocker ? viewsCopy.together.inTheWay(w.names([blocker.sectionId]), w.names(blocker.group.sectionIds.filter((s) => s !== blocker.sectionId)), fmtDate(blocker.group.to))
    : null;
  const plan = useMemo(() => {
    if (problem || !group) return null;
    const doc = mode === "now" ? separateToday(board, groupId, group.sectionIds.filter((s) => keep.includes(s)), today) : edits.setGroupDates(board, groupId, { to });
    return { doc, clashes: newClashes(board, nextBoard(board, doc)) };
  }, [problem, group, mode, board, groupId, keep, today, to]);
  if (!group) return null;

  const go = () => {
    if (!plan) return;
    apply(plan.doc);
    if (mode === "now") {
      openClass(group.sectionIds[0]!);
      toast.success(c.done(w.names(group.sectionIds, viewsCopy.and)));
    } else {
      onClose();
      toast.success(c.saved(fmtDate(to)));
    }
  };
  const kept = group.sectionIds.filter((s) => keep.includes(s));
  const replaced = kept.filter((s) => board.filled(s) > 0);

  return (
    <DeskDialog title={c.title(w.names(group.sectionIds, viewsCopy.and))} body={c.dates(fmtDate(group.from), fmtDate(group.to))} confirm={mode === "now" ? c.confirm : c.save} pending={false} disabled={!plan || (mode === "date" && to === group.to)} wide onClose={onClose} onSubmit={go}>
      <div><Seg label={c.mode} value={mode} onChange={setMode} options={[{ value: "now", label: c.now }, { value: "date", label: c.changeEnd }]} /></div>
      {mode === "now" ? (
        <div className="grid gap-1.5">
          <span className="text-[13px] font-semibold">{group.from > today ? c.whatNextBefore : c.whatNext}</span>
          <div className="divide-y">
            {group.sectionIds.map((s) => (
              <div key={s} className="flex items-center gap-3 py-2">
                <span className="min-w-0 flex-1 leading-tight">
                  <b className="block truncate text-[13.5px] font-semibold">{w.names([s])}</b>
                  <span className="text-xs text-muted-foreground tabular-nums">{c.ownFilled(board.filled(s), board.total(s))}</span>
                </span>
                <Seg label={w.names([s])} value={keep.includes(s) ? "shared" : "own"} onChange={(v) => setKeep(v === "shared" ? [...keep, s] : keep.filter((x) => x !== s))} options={[{ value: "own", label: c.own }, { value: "shared", label: c.shared }]} />
              </div>
            ))}
          </div>
          {kept.length === 0 && board.filled(groupId) > 0 ? <p className="text-[13px] font-semibold text-danger">{c.lost}</p> : null}
          {replaced.length ? <p className="text-[13px] text-muted-foreground">{c.replaced(w.names(replaced, viewsCopy.and))}</p> : null}
        </div>
      ) : (
        <Field label={c.lastDay} hint={!problem && to < end ? c.after(fmtDate(addDays(to, 1))) : undefined} error={problem}>
          <input type="date" className={inputClass} value={to} min={earliest} max={end} onChange={(e) => setTo(e.target.value)} />
        </Field>
      )}
      {plan && (mode === "now" || to !== group.to) ? <ClashNote clashes={plan.clashes} setup={plan.doc.setup} /> : null}
    </DeskDialog>
  );
}
