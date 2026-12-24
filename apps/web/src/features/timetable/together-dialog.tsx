"use client";

import { timingOf } from "@repo/contracts/timetable";
import { useMemo, useState } from "react";
import { toast } from "sonner";

import { viewsCopy } from "./copy/views";
import { useDesk } from "./desk";
import * as edits from "@repo/contracts/timetable-edits";
import { DeskDialog, Field, btn, fmtDate, inputClass } from "./page-parts";
import { useTimetable } from "./use-timetable";
import { groupInTheWay, nextBoard, togetherClashes } from "./views-logic";
import { Chip, ClashNote, useWords } from "./views-parts";

const c = viewsCopy.together;

/** Puts sections on one shared timetable between two dates. */
export function TogetherDialog({ sectionIds, onClose }: { sectionIds: string[]; onClose: () => void }) {
  const { bundle, board, apply, setDate, section, subject, teacher, assigned } = useTimetable();
  const { openClass } = useDesk();
  const w = useWords();
  const { startDate, endDate } = bundle.session;
  const [from, setFrom] = useState(board.from);
  const [to, setTo] = useState(endDate);
  const [picked, setPicked] = useState<string[]>(() => {
    const own = sectionIds.filter((s) => section(s));
    if (own.length !== 1) return own;
    // The likely partner: same class, same timings, and not in another group.
    const [id] = own as [string];
    const mate = bundle.sections.find((s) => s.id !== id && s.classId === section(id)!.classId && board.setup.sectionTimings[s.id] === board.setup.sectionTimings[id] && !groupInTheWay(board.setup, [s.id], board.from, endDate));
    return mate ? [id, mate.id] : own;
  });
  const [everyClass, setEveryClass] = useState(false);
  const [source, setSource] = useState<string | null>(null);
  const [timing, setTiming] = useState<string | null>(null);
  const [who, setWho] = useState<Record<string, string>>({});

  // School order, whatever order they were clicked in.
  const sections = bundle.sections.map((s) => s.id).filter((s) => picked.includes(s));
  const copyFrom = source && sections.includes(source) ? source : (sections.find((s) => board.filled(s) > 0) ?? sections[0] ?? "");
  const timingIds = [...new Set(sections.map((s) => board.setup.sectionTimings[s] ?? ""))];
  const timingId = timing && timingIds.includes(timing) ? timing : (timingOf(board.setup, copyFrom)?.id ?? timingIds.find(Boolean) ?? "");
  const blocker = sections.length > 1 && from && to ? groupInTheWay(board.setup, sections, from, to) : null;

  const problem =
    sections.length < 2 ? c.pickTwo
    : !from || !to || from > to ? c.badDates
    : from < startDate || to > endDate ? c.outside(fmtDate(startDate), fmtDate(endDate))
    : blocker ? c.inTheWay(w.names([blocker.sectionId]), w.names(blocker.group.sectionIds.filter((s) => s !== blocker.sectionId)), fmtDate(blocker.group.to))
    : !timingId ? c.noTimings
    : null;

  const pickKey = sections.join("|");
  const plan = useMemo(() => {
    if (problem) return null;
    const ids = pickKey.split("|");
    const moved = ids.some((s) => board.setup.sectionTimings[s] !== timingId) ? nextBoard(board, edits.splitUneven(edits.moveSections(board, ids, timingId), board)) : board;
    const { doc, id } = edits.putTogether(moved, { sectionIds: ids, from, to, copyFrom, teachers: who });
    const trial = nextBoard(board, doc);
    const lessons = trial.lessonsOf(id);
    const choices = [...new Set(lessons.flatMap((l) => l.subjectId ?? []))].flatMap((subjectId) => {
      const theirs = lessons.filter((l) => l.subjectId === subjectId);
      const staff = [...new Set(ids.flatMap((s) => [...board.lessonsOf(s).filter((l) => l.subjectId === subjectId).flatMap((l) => l.staffId ?? []), ...assigned(s, subjectId)]))];
      if (staff.length < 2) return [];
      return [{ subjectId, now: theirs.find((l) => l.staffId)?.staffId ?? null, staff: staff.map((staffId) => ({ staffId, busy: theirs.filter((l) => trial.busy([staffId], id, l.weekday, l.period)).length })) }];
    });
    const changed = board.sectionIds.filter((s) => doc.setup.sectionTimings[s] !== board.setup.sectionTimings[s]);
    return { doc, id, choices, changed, drops: changed.reduce((n, s) => n + board.filled(s) - trial.filled(s), 0), clashes: togetherClashes(board, trial, id) };
  }, [problem, pickKey, board, timingId, from, to, copyFrom, who, assigned]);

  const go = () => {
    if (!plan) return;
    apply(plan.doc);
    setDate(from > board.from ? from : board.from);
    openClass(plan.id);
    toast.success(c.done(w.names(sections, viewsCopy.and)));
  };
  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((s) => s !== id) : [...p, id]));
  const nearClass = new Set(picked.map((s) => section(s)?.classId));
  const near = everyClass || !picked.length ? bundle.sections : bundle.sections.filter((s) => nearClass.has(s.classId));

  return (
    <DeskDialog title={c.title} body={c.body} confirm={c.confirm} pending={false} disabled={!plan} wide onClose={onClose} onSubmit={go}>
      <div className="-mx-1 grid max-h-[max(240px,calc(100vh-366px))] content-start gap-4 overflow-y-auto px-1 pb-1">
        <div className="grid gap-1.5">
          <span className="text-[13px] font-semibold">{c.sections}</span>
          <div className="flex max-h-[168px] flex-wrap gap-1.5 overflow-y-auto p-0.5">
            {near.map((s) => <Chip key={s.id} on={picked.includes(s.id)} onClick={() => toggle(s.id)}>{w.names([s.id])}</Chip>)}
            {near.length < bundle.sections.length ? <button type="button" className={btn.ghostSm} onClick={() => setEveryClass(true)}>{c.otherClasses}</button> : null}
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label={c.from}><input type="date" className={inputClass} value={from} min={startDate} max={endDate} onChange={(e) => setFrom(e.target.value)} /></Field>
          <Field label={c.until}><input type="date" className={inputClass} value={to} min={from || startDate} max={endDate} onChange={(e) => setTo(e.target.value)} /></Field>
        </div>
        {sections.length > 1 && timingIds.length > 1 ? (
          <div className="grid gap-1.5">
            <span className="text-[13px] font-semibold">{c.timing}</span>
            <div className="flex flex-wrap gap-1.5">
              {board.setup.timings.filter((t) => timingIds.includes(t.id)).map((t) => <Chip key={t.id} on={t.id === timingId} onClick={() => setTiming(t.id)}>{t.name}</Chip>)}
            </div>
            {plan?.changed.length ? (
              <span className="text-xs text-muted-foreground">
                {c.timingMoves(w.names(plan.changed, viewsCopy.and), board.setup.timings.find((t) => t.id === timingId)?.name ?? "")}
                {plan.drops > 0 ? <b className="font-semibold text-danger"> {c.timingDrops(plan.drops)}</b> : null}
              </span>
            ) : null}
          </div>
        ) : null}
        {sections.length > 1 ? (
          <div className="grid gap-1.5">
            <span className="text-[13px] font-semibold">{c.startWith}</span>
            <div className="flex flex-wrap gap-1.5">
              {sections.map((s) => (
                <Chip key={s} on={s === copyFrom} onClick={() => { setSource(s); setWho({}); }}>
                  {w.names([s])}<span className="font-normal tabular-nums opacity-80">{c.filled(board.filled(s))}</span>
                </Chip>
              ))}
            </div>
          </div>
        ) : null}
        {plan?.choices.length ? (
          <div className="grid gap-1">
            <span className="text-[13px] font-semibold">{c.who}</span>
            <div className="divide-y">
              {plan.choices.map((x) => (
                <div key={x.subjectId} className="grid grid-cols-[128px_minmax(0,1fr)] items-center gap-2 py-1.5">
                  <span className="truncate text-[13.5px]">{subject(x.subjectId)?.name}</span>
                  <span className="flex flex-wrap gap-1.5 p-0.5">
                    {x.staff.map((t) => (
                      <Chip key={t.staffId} on={(who[x.subjectId] ?? x.now) === t.staffId} className="h-8 px-2.5" onClick={() => setWho({ ...who, [x.subjectId]: t.staffId })}>
                        {teacher(t.staffId)?.name}{t.busy ? <span className="text-[12px] font-normal text-danger">{c.busy(t.busy)}</span> : null}
                      </Chip>
                    ))}
                  </span>
                </div>
              ))}
            </div>
          </div>
        ) : null}
      </div>
      {problem ? <p role="status" className="text-[13px] text-danger">{problem}</p> : plan ? <ClashNote clashes={plan.clashes} setup={plan.doc.setup} /> : null}
    </DeskDialog>
  );
}
