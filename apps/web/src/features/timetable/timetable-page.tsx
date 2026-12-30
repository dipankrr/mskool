"use client";

import { AlertTriangleIcon, ArrowLeftRightIcon, CheckIcon, ClockIcon, CloudOffIcon, PrinterIcon, Redo2Icon, Undo2Icon } from "lucide-react";
import Link from "@/components/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";

import { useAcademicsBase } from "@/features/academics/desk/data";
import { cn } from "@/lib/utils";

import { ClashesSheet } from "./clashes-sheet";
import { ClassView } from "./class-view";
import { pageCopy as c } from "./copy/page";
import { DeskContext, type Desk, type DeskDialogState, type View } from "./desk";
import { FirstVisit } from "./first-visit";
import { OwnDayDialog } from "./own-day-dialog";
import { NoAccess, NoSession, PageHead, Seg, Skeleton, Tag, btn, fmtDay, useIsTyping } from "./page-parts";
import { PublishDialog } from "./publish-dialog";
import { SchoolView } from "./school-view";
import { SeparateDialog } from "./separate-dialog";
import { TeacherView } from "./teacher-view";
import { TimingsDialog } from "./timings-dialog";
import { TogetherDialog } from "./together-dialog";
import { TimetableProvider, useTimetableModel, type TimetableModel } from "./use-timetable";

/**
 * TIMETABLE (ADR-104): when each class is taught what, and by whom. The office
 * edits a draft that checks itself for clashes and publishes it from a date;
 * everyone else reads the one that is running.
 */
export function TimetablePage() {
  const { has, yearId } = useAcademicsBase();
  const { model, error, retry } = useTimetableModel();
  if (!has("timetable:read")) return <NoAccess />;
  if (!yearId) return (<div className="pb-16"><PageHead title={c.title} /><NoSession /></div>);
  if (error) {
    return (
      <div className="pb-16">
        <PageHead title={c.title} />
        <Notice title={c.failed} body={error} action={<button type="button" className={btn.sec} onClick={retry}>{c.retry}</button>} />
      </div>
    );
  }
  if (!model) return (<div className="pb-16"><PageHead title={c.title} /><Skeleton className="h-[560px] rounded-[14px]" /></div>);
  return (
    <TimetableProvider value={model}>
      <TimetableDesk model={model} />
    </TimetableProvider>
  );
}

function Notice({ title, body, action }: { title: string; body?: string; action?: React.ReactNode }) {
  return (
    <div className="grid justify-items-center gap-3 rounded-[14px] bg-card px-6 py-14 text-center shadow-card">
      <div>
        <h2 className="font-heading text-lg font-semibold">{title}</h2>
        {body ? <p className="mt-1 text-muted-foreground">{body}</p> : null}
      </div>
      {action}
    </div>
  );
}

export function TimetableDesk({ model }: { model: TimetableModel }) {
  const { bundle, board, date, canEdit, save } = model;
  const search = useSearchParams();
  const owners = board.owners(date);
  const [view, setView] = useState<View>(canEdit || !bundle.teachers.some((t) => t.isMe) ? "class" : "teacher");
  const [wantedOwner, setOwner] = useState<string | null>(search.get("section"));
  const [staff, setStaff] = useState<string | null>(null);
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [weekday, setWeekday] = useState(() => (new Date().getDay() + 6) % 7 % 6);
  const [dialog, setDialog] = useState<DeskDialogState | null>(null);

  // A section that has joined a group (or left one) keeps the person in the same class.
  const ownerId = (() => {
    if (!wantedOwner) return owners.find((o) => board.total(o) > 0) ?? owners[0] ?? "";
    if (owners.includes(wantedOwner)) return wantedOwner;
    const first = board.sections(wantedOwner)[0]!;
    return bundle.sections.some((s) => s.id === first) ? board.ownerOf(first, date) : (owners[0] ?? "");
  })();
  const staffId = staff ?? bundle.teachers.find((t) => t.isMe && t.teachesClasses)?.staffId ?? bundle.teachers.find((t) => board.placed(date).some((l) => l.staffId === t.staffId))?.staffId ?? bundle.teachers[0]?.staffId ?? "";

  const desk = useMemo<Desk>(
    () => ({
      view, setView, ownerId, staffId, weekday, setWeekday, dialog, setDialog, openKey,
      clearOpenKey: () => setOpenKey(null),
      openClass: (id, key) => {
        setOwner(id);
        setOpenKey(key ?? null);
        setDialog(null);
        setView("class");
      },
      openTeacher: (id) => {
        setStaff(id);
        setDialog(null);
        setView("teacher");
      },
    }),
    [view, ownerId, staffId, weekday, dialog, openKey],
  );

  const typing = useIsTyping();
  useEffect(() => {
    if (!canEdit || dialog) return;
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || typing(e)) return;
      const key = e.key.toLowerCase();
      if (key === "z") {
        e.preventDefault();
        if (e.shiftKey) model.redo();
        else model.undo();
      }
      else if (key === "y") {
        e.preventDefault();
        model.redo();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [canEdit, dialog, model, typing]);

  if (bundle.sections.length === 0) {
    return (<div className="pb-16"><PageHead title={c.title} /><Notice title={c.noSections} action={<Link href="/classes" className={btn.pri}>{c.goClasses}</Link>} /></div>);
  }
  if (!canEdit && !bundle.live) return (<div className="pb-16"><PageHead title={c.title} /><Notice title={c.noneTitle} body={c.noneBody} /></div>);

  const clashes = canEdit ? board.clashes().length : 0;
  const upcoming = bundle.upcoming[0];
  const started = board.setup.timings.length > 0;
  return (
    <DeskContext.Provider value={desk}>
      <div className="min-w-0 pb-16 print:pb-0">
        <div className="print:hidden">
          <PageHead
            title={c.title}
            chip={
              <span className="flex flex-wrap items-center gap-1.5 font-sans">
                {bundle.live ? <Tag tone="pos">{c.liveSince(fmtDay(bundle.live.effectiveFrom))}</Tag> : null}
                {upcoming ? <Tag tone="info">{c.startsOn(fmtDay(upcoming.effectiveFrom))}</Tag> : null}
                {canEdit && save.dirty ? <Tag tone="neu">{bundle.live || upcoming ? c.notPublished : c.draft}</Tag> : null}
              </span>
            }
            right={
              <>
                {canEdit && started ? (
                  <>
                    <SaveNote state={save.state} />
                    <button type="button" className={btn.iconSm} title={c.undo} aria-label={c.undo} disabled={!model.canUndo} onClick={model.undo}><Undo2Icon /></button>
                    <button type="button" className={btn.iconSm} title={c.redo} aria-label={c.redo} disabled={!model.canRedo} onClick={model.redo}><Redo2Icon /></button>
                    <button type="button" className={btn.sec} onClick={() => setDialog({ kind: "timings" })}><ClockIcon />{c.timings}</button>
                  </>
                ) : null}
                {canEdit && bundle.live ? <Link href="/timetable/cover" className={btn.sec}><ArrowLeftRightIcon />{c.cover}</Link> : null}
                {started && view !== "school" ? <button type="button" className={btn.sec} onClick={() => window.print()}><PrinterIcon />{c.print}</button> : null}
                {canEdit && started ? (
                  <button type="button" className={btn.pri} disabled={!save.dirty} onClick={() => setDialog({ kind: "publish" })}>{bundle.live || upcoming ? c.publishChanges : c.publish}</button>
                ) : null}
              </>
            }
          />
          {save.state === "conflict" || save.state === "refused" ? (
            <div role="alert" className="mb-4 flex items-center gap-3 rounded-[12px] bg-danger-tint px-4 py-3 text-[13.5px] text-danger">
              <AlertTriangleIcon className="size-4 shrink-0" />
              <span className="min-w-0 flex-1"><b className="font-semibold">{c.stoppedTitle}.</b> {save.message}</span>
              <button type="button" className={btn.sec} onClick={() => void model.reload()}>{c.reload}</button>
            </div>
          ) : null}
        </div>
        {!started && canEdit ? (
          <FirstVisit />
        ) : (
          <>
            <div className="mb-3.5 flex flex-wrap items-center gap-3 print:hidden">
              <Seg<View> label={c.title} value={view} onChange={setView} options={[{ value: "class", label: c.byClass }, { value: "teacher", label: c.byTeacher }, { value: "school", label: c.wholeSchool }]} />
              {board.dates.length > 1 ? (
                <label className="flex items-center gap-2 text-[13px] text-muted-foreground">
                  {c.onDate}
                  <select className="h-9 rounded-[10px] border border-line-strong bg-card px-2.5 font-semibold text-foreground" value={date} onChange={(e) => model.setDate(e.target.value)}>
                    {board.dates.map((d, i) => <option key={d} value={d}>{i === 0 ? c.now : c.fromDate(fmtDay(d))}</option>)}
                  </select>
                </label>
              ) : null}
              {canEdit ? (
                clashes ? (
                  <button type="button" className={cn(btn.sec, "ml-auto text-danger")} onClick={() => setDialog({ kind: "clashes" })}><AlertTriangleIcon />{c.clashes(clashes)}</button>
                ) : (
                  <span className="ml-auto flex items-center gap-1.5 text-[13px] font-semibold text-primary-strong"><CheckIcon className="size-4" strokeWidth={2.4} />{c.noClashes}</span>
                )
              ) : null}
            </div>
            {view === "class" ? <ClassView /> : view === "teacher" ? <TeacherView /> : <SchoolView />}
          </>
        )}
      </div>
      <Dialogs dialog={dialog} onClose={() => setDialog(null)} />
    </DeskContext.Provider>
  );
}

function SaveNote({ state }: { state: TimetableModel["save"]["state"] }) {
  if (state === "conflict" || state === "refused") return null;
  return (
    <span role="status" className={cn("mr-1 flex items-center gap-1.5 text-[13px] text-muted-foreground", state === "offline" && "font-semibold text-danger")}>
      {state === "offline" ? <CloudOffIcon className="size-4" /> : null}
      {state === "saving" ? c.saving : state === "offline" ? c.offline : c.saved}
    </span>
  );
}

function Dialogs({ dialog, onClose }: { dialog: DeskDialogState | null; onClose: () => void }) {
  switch (dialog?.kind) {
    case "timings": return <TimingsDialog timingId={dialog.timingId} weekday={dialog.weekday} onClose={onClose} />;
    case "ownDay": return <OwnDayDialog ownerId={dialog.ownerId} weekday={dialog.weekday} onClose={onClose} />;
    case "together": return <TogetherDialog sectionIds={dialog.sectionIds} onClose={onClose} />;
    case "separate": return <SeparateDialog groupId={dialog.groupId} onClose={onClose} />;
    case "clashes": return <ClashesSheet onClose={onClose} />;
    case "publish": return <PublishDialog onClose={onClose} />;
    default: return null;
  }
}
