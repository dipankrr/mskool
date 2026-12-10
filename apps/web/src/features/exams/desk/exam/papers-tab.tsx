"use client";

import { CalendarDaysIcon, CopyIcon, ListChecksIcon, PlusIcon, SlidersHorizontalIcon } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import { errorMessage } from "@/lib/errors";
import { trpc } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";

import { examsCopy as c } from "../copy";
import { classesOf, paperSubjectIds, useExam, useExamBase, useExamList, useSubjectTypes, useYearMappings, type Names, type Paper } from "../data";
import {
  PRESETS,
  durationLabel,
  fmtDay,
  fmtWeekday,
  fullMarksOf,
  isoAdd,
  isoToday,
  layDates,
  partsLine,
  partsProblem,
  papersEditable,
  plain,
  sameParts,
  shiftDates,
  weightsByMarks,
  type PartDraft,
  type Rhythm,
} from "../lib";
import { Card, DeskDialog, Field, Note, RowMenu, Seg, Switch, Tick, btn, inputClass, selectClass, td, th } from "../ui";

type Detail = ReturnType<typeof useExam>;

type Row = {
  key: string;
  subjectId: string;
  sectionId: string | null;
  examDate: string;
  startTime: string;
  durationMinutes: number;
  venue: string;
  /** null = keep the saved paper's parts. */
  parts: PartDraft[] | null;
  serverId: string | null;
};

const DURATIONS = [30, 45, 60, 90, 120, 150, 180, 210, 240];
const DEFAULT_PRESET = "theory80internal20";
let seq = 0;
const newKey = () => `n${++seq}`;

function toPart(p: Paper["components"][number]): PartDraft {
  return { name: p.name, maxMarks: plain(p.maxMarks), passMarks: plain(p.passMarks), weightagePercentage: plain(p.weightagePercentage), isMandatoryPass: p.isMandatoryPass };
}

function fromServer(p: Paper): Row {
  return {
    key: p.id,
    subjectId: p.subjectId,
    sectionId: p.sectionId ?? null,
    examDate: p.examDate.slice(0, 10),
    startTime: p.startTime.slice(0, 5),
    durationMinutes: p.durationMinutes,
    venue: p.venue ?? "",
    parts: null,
    serverId: p.id,
  };
}

const presetParts = (key: string) => (PRESETS.find((p) => p.key === key) ?? PRESETS[1]!).parts.map((p) => ({ ...p }));

/**
 * PAPERS — the date sheet. Classes on the left; the picked class's papers on
 * the right as one table in date order: who sits it, the day and time, and how
 * it's marked. Dates, times and length are typed in place; marking opens its
 * own dialog. Nothing is sent until Save, which sends the whole sheet in one
 * go and then each paper's parts. From exam days on, the sheet is read-only.
 */
export function PapersTab({ detail, names, onDirty }: { detail: Detail; names: Names; onDirty?: (dirty: boolean) => void }) {
  const { base, has } = useExamBase();
  const utils = trpc.useUtils();
  const exam = detail.exam!;
  const editable = papersEditable(exam.status) && has("exam:update");
  const server = detail.papers;
  const serverClassIds = useMemo(() => classesOf(server, names), [server, names]);

  const [drafts, setDrafts] = useState<Record<string, Row[]>>({});
  const [removed, setRemoved] = useState<string[]>([]);
  const [active, setActive] = useState<string | null>(null);
  const [dialog, setDialog] = useState<
    | null
    | { kind: "marking"; classId: string; key: string | "all" }
    | { kind: "fill" }
    | { kind: "addClasses" }
    | { kind: "addPaper" }
    | { kind: "copy" }
    | { kind: "removeClass"; classId: string }
  >(null);
  const [saving, setSaving] = useState(false);
  const [startCount, setStartCount] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const saveSchedules = trpc.exam.schedules.save.useMutation();
  const saveComponents = trpc.exam.components.save.useMutation();

  const classIds = useMemo(() => {
    const ids = new Set([...serverClassIds, ...Object.keys(drafts)]);
    for (const id of removed) ids.delete(id);
    return [...ids].sort(names.byClassOrder);
  }, [serverClassIds, drafts, removed, names]);
  const current = active && classIds.includes(active) ? active : (classIds[0] ?? null);

  const serverRowsOf = (classId: string) => server.filter((p) => p.classId === classId).map(fromServer);
  const rowsOf = (classId: string): Row[] => drafts[classId] ?? serverRowsOf(classId);
  const serverPartsOf = (row: Row): PartDraft[] => (row.serverId ? (server.find((p) => p.id === row.serverId)?.components ?? []).map(toPart) : []);
  const partsOf = (row: Row): PartDraft[] => row.parts ?? serverPartsOf(row);
  const sorted = (rows: Row[]) =>
    [...rows].sort((a, b) => (a.examDate || "9999").localeCompare(b.examDate || "9999") || a.startTime.localeCompare(b.startTime) || names.subjectName(a.subjectId).localeCompare(names.subjectName(b.subjectId)));

  const setRows = (classId: string, fn: (rows: Row[]) => Row[]) => setDrafts((d) => ({ ...d, [classId]: fn(d[classId] ?? serverRowsOf(classId)) }));
  const patch = (classId: string, key: string, change: Partial<Row>) => setRows(classId, (rows) => rows.map((r) => (r.key === key ? { ...r, ...change } : r)));

  // What differs from the server: rows changed, added or gone, and removed classes.
  const changes = useMemo(() => {
    let n = 0;
    for (const [classId, rows] of Object.entries(drafts)) {
      const saved = server.filter((p) => p.classId === classId);
      for (const r of rows) {
        const s = r.serverId ? saved.find((p) => p.id === r.serverId) : null;
        if (!s) n++;
        else {
          const o = fromServer(s);
          if (o.examDate !== r.examDate || o.startTime !== r.startTime || o.durationMinutes !== r.durationMinutes || o.venue !== r.venue || (r.parts && !sameParts(r.parts, s.components.map(toPart)))) n++;
        }
      }
      n += saved.filter((p) => !rows.some((r) => r.serverId === p.id)).length;
    }
    for (const id of removed) n += server.filter((p) => p.classId === id).length;
    return n;
  }, [drafts, removed, server]);
  // While a save runs the server rows change under the drafts; keep the count it started with.
  const shownChanges = saving ? startCount : changes;

  const dirty = changes > 0 || saving;
  useEffect(() => {
    onDirty?.(dirty);
  }, [dirty, onDirty]);
  useEffect(() => () => onDirty?.(false), [onDirty]);

  useEffect(() => {
    if (changes === 0) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [changes]);

  const discard = () => {
    setDrafts({});
    setRemoved([]);
    setError(null);
  };

  const save = async () => {
    setError(null);
    const touched = Object.keys(drafts).filter((id) => !removed.includes(id));
    const missing = touched.flatMap((id) => drafts[id]!.filter((r) => !r.examDate));
    if (missing.length) return setError(c.papers.needDates(missing.length));
    for (const id of touched) {
      for (const r of drafts[id]!) {
        const problem = partsProblem(partsOf(r));
        if (r.parts && problem) return setError(`${names.className(id)} ${names.subjectName(r.subjectId)}: ${problem}`);
      }
    }
    setStartCount(changes);
    setSaving(true);
    try {
      const schedules = touched.flatMap((classId) =>
        drafts[classId]!.map((r) => ({
          classId,
          subjectId: r.subjectId,
          sectionId: r.sectionId,
          examDate: r.examDate,
          startTime: r.startTime,
          durationMinutes: r.durationMinutes,
          ...(r.venue.trim() ? { venue: r.venue.trim() } : {}),
        })),
      );
      await saveSchedules.mutateAsync({ ...base, id: exam.id, schedules, ...(removed.length ? { removeClassIds: removed } : {}) });
      const fresh = await detail.refetch();
      const saved = fresh.data?.schedules.filter((p) => !p.isTermGrade) ?? [];
      // Parts ride one call per paper that needs them: edited parts, or none yet.
      const partSaves: Promise<unknown>[] = [];
      for (const classId of touched) {
        for (const r of drafts[classId]!) {
          const paper = saved.find((p) => p.classId === classId && p.subjectId === r.subjectId && (p.sectionId ?? null) === r.sectionId);
          if (!paper) continue;
          const has = paper.components.map(toPart);
          const want = r.parts ?? (has.length ? null : presetParts(DEFAULT_PRESET));
          if (want && !sameParts(want, has)) {
            partSaves.push(saveComponents.mutateAsync({ ...base, id: paper.id, components: want.map((p, i) => ({ ...p, name: p.name.trim(), sequenceNumber: i + 1 })) }));
          }
        }
      }
      await Promise.all(partSaves);
      await Promise.all([detail.refetch(), utils.exam.exam.list.invalidate()]);
      discard();
      toast.success(c.papers.saved);
    } catch (e) {
      setError(errorMessage(e));
      void detail.refetch();
    } finally {
      setSaving(false);
    }
  };

  // ----- empty exam
  if (classIds.length === 0) {
    return (
      <>
        {editable ? (
          <div className="grid gap-4 md:grid-cols-2">
            <StartCard icon={<CopyIcon />} title={c.papers.copy} body={c.papers.copyBody} onClick={() => setDialog({ kind: "copy" })} />
            <StartCard icon={<ListChecksIcon />} title={c.papers.fresh} body={c.papers.addClassBody} onClick={() => setDialog({ kind: "addClasses" })} />
          </div>
        ) : (
          <Card className="px-6 py-10 text-center text-muted-foreground">{c.papers.noPapers}</Card>
        )}
        {dialogs()}
      </>
    );
  }

  const rows = current ? sorted(rowsOf(current)) : [];
  const termGrades = current ? detail.termGrades.filter((p) => p.classId === current) : [];
  const sections = current ? names.sectionsOf(current) : [];

  function dialogs() {
    if (!dialog) return null;
    if (dialog.kind === "marking") {
      const row = dialog.key === "all" ? null : rowsOf(dialog.classId).find((r) => r.key === dialog.key);
      const startParts = row ? partsOf(row) : presetParts(DEFAULT_PRESET);
      return (
        <MarkingDialog
          title={row ? c.papers.markingTitle(names.subjectName(row.subjectId)) : c.papers.markingAllTitle(names.className(dialog.classId))}
          parts={startParts.length ? startParts : presetParts(DEFAULT_PRESET)}
          onClose={() => setDialog(null)}
          onApply={(parts) => {
            if (row) patch(dialog.classId, row.key, { parts });
            else setRows(dialog.classId, (list) => list.map((r) => ({ ...r, parts: parts.map((p) => ({ ...p })) })));
            setDialog(null);
          }}
        />
      );
    }
    if (dialog.kind === "fill" && current) {
      return (
        <FillDatesDialog
          onClose={() => setDialog(null)}
          multiClass={classIds.length > 1}
          onApply={({ from, rhythm, onlyEmpty, everyClass }) => {
            const targets = everyClass ? classIds : [current];
            // Subjects in the order of the picked class first, so the same subject lands on the same day everywhere.
            const order: string[] = [];
            for (const id of [current, ...targets.filter((t) => t !== current)]) {
              for (const r of sorted(rowsOf(id))) if (!order.includes(r.subjectId) && (!onlyEmpty || !r.examDate)) order.push(r.subjectId);
            }
            const dates = layDates(order.length, from, rhythm);
            const dateOf = new Map(order.map((s, i) => [s, dates[i]!]));
            setDrafts((d) => {
              const next = { ...d };
              for (const id of targets) {
                next[id] = (d[id] ?? serverRowsOf(id)).map((r) => (onlyEmpty && r.examDate ? r : dateOf.has(r.subjectId) ? { ...r, examDate: dateOf.get(r.subjectId)! } : r));
              }
              return next;
            });
            setDialog(null);
          }}
        />
      );
    }
    if (dialog.kind === "addClasses") {
      return (
        <AddClassesDialog
          names={names}
          existing={classIds}
          onClose={() => setDialog(null)}
          onAdd={(picked, preset) => {
            setDrafts((d) => {
              const next = { ...d };
              for (const [classId, subjectIds] of Object.entries(picked)) {
                next[classId] = subjectIds.map((subjectId) => ({
                  key: newKey(),
                  subjectId,
                  sectionId: null,
                  examDate: "",
                  startTime: "09:30",
                  durationMinutes: 180,
                  venue: "",
                  parts: presetParts(preset),
                  serverId: null,
                }));
              }
              return next;
            });
            setRemoved((r) => r.filter((id) => !(id in picked)));
            setActive(Object.keys(picked).sort(names.byClassOrder)[0] ?? null);
            setDialog(null);
          }}
        />
      );
    }
    if (dialog.kind === "addPaper" && current) {
      return (
        <AddPaperDialog
          classId={current}
          names={names}
          taken={rowsOf(current).map((r) => r.subjectId)}
          onClose={() => setDialog(null)}
          onAdd={(subjectId) => {
            setRows(current, (list) => [
              ...list,
              { key: newKey(), subjectId, sectionId: null, examDate: "", startTime: "09:30", durationMinutes: 180, venue: "", parts: presetParts(DEFAULT_PRESET), serverId: null },
            ]);
            setDialog(null);
          }}
        />
      );
    }
    if (dialog.kind === "copy") {
      return (
        <CopyExamDialog
          examId={exam.id}
          names={names}
          onClose={() => setDialog(null)}
          onCopy={(byClass, label, skipped) => {
            setDrafts(byClass);
            setRemoved([]);
            setActive(Object.keys(byClass).sort(names.byClassOrder)[0] ?? null);
            setDialog(null);
            toast.success(c.papers.copied(label), { description: skipped.length ? c.papers.copySkipped(skipped.join(", ")) : undefined, duration: 8000 });
          }}
        />
      );
    }
    if (dialog.kind === "removeClass") {
      return (
        <DeskDialog
          danger
          title={c.papers.removeClassTitle(names.className(dialog.classId))}
          body={c.papers.removeClassBody}
          confirm={c.papers.removeClass}
          pending={false}
          onClose={() => setDialog(null)}
          onSubmit={() => {
            const id = dialog.classId;
            if (serverClassIds.includes(id)) setRemoved((r) => [...new Set([...r, id])]);
            setDrafts((d) => {
              const next = { ...d };
              delete next[id];
              return next;
            });
            setDialog(null);
          }}
        />
      );
    }
    return null;
  }

  return (
    <div className="grid gap-4 lg:grid-cols-[220px_minmax(0,1fr)]">
      {/* classes */}
      <Card className="h-fit p-2">
        <div className="px-2.5 pt-1.5 pb-2 text-xs font-semibold tracking-wide text-muted-foreground uppercase">{c.papers.classes}</div>
        <ul className="grid grid-cols-[minmax(0,1fr)] gap-0.5">
          {classIds.map((id) => {
            const list = rowsOf(id);
            const undated = list.filter((r) => !r.examDate).length;
            return (
              <li key={id}>
                <button
                  type="button"
                  onClick={() => setActive(id)}
                  className={cn(
                    "flex w-full items-center gap-2 rounded-[9px] px-2.5 py-2 text-left text-[13.5px] font-medium hover:bg-sunk",
                    id === current && "bg-[#ECEEF3] font-semibold text-foreground hover:bg-[#ECEEF3]",
                  )}
                >
                  <span className="truncate">{names.className(id)}</span>
                  {id in drafts ? <span className="size-1.5 shrink-0 rounded-full bg-caution" title={c.papers.unsaved(1)} /> : null}
                  <span className={cn("ml-auto text-xs tabular-nums text-muted-foreground", undated > 0 && "text-caution")}>{list.length}</span>
                </button>
              </li>
            );
          })}
        </ul>
        {editable ? (
          <button type="button" className={cn(btn.ghostSm, "mt-1 w-full justify-start text-primary-strong")} onClick={() => setDialog({ kind: "addClasses" })}>
            <PlusIcon />
            {c.papers.addClass}
          </button>
        ) : null}
      </Card>

      {/* the class's papers */}
      <div className="grid min-w-0 gap-3">
        {!editable && papersEditable(exam.status) === false ? <Note tone="info">{c.papers.frozen}</Note> : null}
        {current ? (
          <Card className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 px-[18px] pt-4 pb-3">
              <h3 className="font-heading text-lg font-semibold">{names.className(current)}</h3>
              <span className="text-[13px] text-muted-foreground">{c.nPapers(rows.length)}</span>
              {editable ? (
                <div className="ml-auto flex flex-wrap items-center gap-1.5">
                  <button type="button" className={btn.secSm} onClick={() => setDialog({ kind: "fill" })}>
                    <CalendarDaysIcon />
                    {c.papers.fillDates}
                  </button>
                  <button type="button" className={btn.secSm} onClick={() => setDialog({ kind: "marking", classId: current, key: "all" })}>
                    <SlidersHorizontalIcon />
                    {c.papers.sameMarking}
                  </button>
                  <button type="button" className={btn.secSm} onClick={() => setDialog({ kind: "addPaper" })}>
                    <PlusIcon />
                    {c.papers.addPaper}
                  </button>
                  <RowMenu items={[{ label: c.papers.removeClass, danger: true, onClick: () => setDialog({ kind: "removeClass", classId: current }) }]} />
                </div>
              ) : null}
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-[13.5px]">
                <thead>
                  <tr>
                    <th className={cn(th, "pl-[18px]")}>{c.papers.cols.subject}</th>
                    {sections.length > 1 ? <th className={th}>{c.papers.cols.sits}</th> : null}
                    <th className={th}>{c.papers.cols.date}</th>
                    <th className={th}>{c.papers.cols.time}</th>
                    <th className={th}>{c.papers.cols.duration}</th>
                    <th className={th}>{c.papers.cols.marking}</th>
                    <th className={cn(th, "text-right")}>{c.papers.cols.full}</th>
                    <th className={cn(th, "text-right")}>{c.papers.cols.pass}</th>
                    {editable ? <th className={th} /> : null}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => {
                    const parts = partsOf(r);
                    const problem = r.parts ? partsProblem(parts) : null;
                    const siblings = rowsOf(current).filter((x) => x.subjectId === r.subjectId);
                    return (
                      <tr key={r.key} className="group">
                        <td className={cn(td, "pl-[18px] font-semibold")}>{names.subjectName(r.subjectId)}</td>
                        {sections.length > 1 ? (
                          <td className={cn(td, "text-ink-2")}>{r.sectionId ? c.papers.onlySection(names.sectionName(r.sectionId)) : c.papers.wholeClass}</td>
                        ) : null}
                        <td className={td}>
                          {editable ? (
                            <div className="flex items-center gap-2">
                              <input
                                type="date"
                                value={r.examDate}
                                onChange={(e) => patch(current, r.key, { examDate: e.target.value })}
                                className={cn(inputClass, "h-8 w-[150px] px-2", !r.examDate && "border-caution bg-caution-tint/40")}
                              />
                              {r.examDate ? <span className="w-8 text-xs text-muted-foreground">{fmtWeekday(r.examDate)}</span> : null}
                            </div>
                          ) : r.examDate ? (
                            <span>
                              <span className="text-muted-foreground">{fmtWeekday(r.examDate)}</span> {fmtDay(r.examDate)}
                            </span>
                          ) : (
                            <span className="text-caution">{c.papers.noDate}</span>
                          )}
                        </td>
                        <td className={td}>
                          {editable ? (
                            <input type="time" value={r.startTime} onChange={(e) => patch(current, r.key, { startTime: e.target.value })} className={cn(inputClass, "h-8 w-[110px] px-2")} />
                          ) : (
                            r.startTime
                          )}
                        </td>
                        <td className={td}>
                          {editable ? (
                            <select value={r.durationMinutes} onChange={(e) => patch(current, r.key, { durationMinutes: Number(e.target.value) })} className={cn(selectClass, "h-8 pr-7 pl-2")}>
                              {[...new Set([...DURATIONS, r.durationMinutes])].sort((a, b) => a - b).map((m) => (
                                <option key={m} value={m}>
                                  {durationLabel(m)}
                                </option>
                              ))}
                            </select>
                          ) : (
                            durationLabel(r.durationMinutes)
                          )}
                        </td>
                        <td className={td}>
                          {editable ? (
                            <button
                              type="button"
                              onClick={() => setDialog({ kind: "marking", classId: current, key: r.key })}
                              className={cn(
                                "inline-flex h-8 max-w-[260px] items-center gap-1.5 truncate rounded-lg border border-dashed border-line-strong px-2.5 text-[13px] hover:border-primary hover:text-primary-strong",
                                problem && "border-danger text-danger",
                              )}
                              title={problem ?? undefined}
                            >
                              {parts.length ? partsLine(parts) : c.papers.editMarking}
                            </button>
                          ) : (
                            <span className="text-ink-2">{partsLine(parts) || c.none}</span>
                          )}
                        </td>
                        <td className={cn(td, "text-right tabular-nums")}>{parts.length ? plain(fullMarksOf(parts)) : c.none}</td>
                        <td className={cn(td, "text-right tabular-nums text-muted-foreground")}>
                          {parts.length ? plain(parts.reduce((s, p) => s + (Number(p.passMarks) || 0), 0)) : c.none}
                        </td>
                        {editable ? (
                          <td className={cn(td, "w-10 pr-3 text-right")}>
                            <RowMenu
                              items={[
                                sections.length > 1 && !r.sectionId
                                  ? {
                                      label: c.papers.split,
                                      onClick: () =>
                                        setRows(current, (list) =>
                                          list.flatMap((x) =>
                                            x.key === r.key ? sections.map((s) => ({ ...x, key: newKey(), sectionId: s.id, serverId: null, parts: partsOf(x).map((p) => ({ ...p })) })) : [x],
                                          ),
                                        ),
                                    }
                                  : null,
                                r.sectionId && siblings.length > 1
                                  ? {
                                      label: c.papers.merge,
                                      onClick: () =>
                                        setRows(current, (list) => {
                                          const out: Row[] = [];
                                          let placed = false;
                                          for (const x of list) {
                                            if (x.subjectId !== r.subjectId) out.push(x);
                                            else if (!placed) {
                                              out.push({ ...r, key: newKey(), sectionId: null, serverId: null, parts: partsOf(r).map((p) => ({ ...p })) });
                                              placed = true;
                                            }
                                          }
                                          return out;
                                        }),
                                    }
                                  : null,
                                { label: c.papers.removePaper, danger: true, onClick: () => setRows(current, (list) => list.filter((x) => x.key !== r.key)) },
                              ]}
                            />
                          </td>
                        ) : null}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {termGrades.length ? (
              <p className="border-t px-[18px] py-3 text-[12.5px] text-muted-foreground">
                {c.papers.termGrades(termGrades.map((p) => names.subjectName(p.subjectId)).join(", "))}
              </p>
            ) : null}
          </Card>
        ) : null}
      </div>

      {editable && (changes > 0 || saving || error) ? (
        <div className="fixed inset-x-0 bottom-0 z-30 flex justify-center px-4 pb-4 lg:pl-[260px]">
          <div className="flex w-full max-w-[980px] items-center gap-3 rounded-[14px] bg-foreground px-4 py-3 text-white shadow-[0_12px_32px_rgb(16_24_40/0.28)]">
            <div className="min-w-0 flex-1 text-[13.5px]">
              {error ? <span className="font-medium text-[#FDA29B]">{error}</span> : <span className="font-medium">{c.papers.unsaved(shownChanges)}</span>}
            </div>
            <button type="button" className="h-9 rounded-[10px] px-3.5 text-[13.5px] font-semibold text-white/80 hover:bg-white/10" onClick={discard} disabled={saving}>
              {c.papers.discard}
            </button>
            <button type="button" className={btn.pri} onClick={() => void save()} disabled={saving || changes === 0}>
              {saving ? c.saving : c.papers.saveAll}
            </button>
          </div>
        </div>
      ) : null}
      {dialogs()}
    </div>
  );
}

function StartCard({ icon, title, body, onClick }: { icon: React.ReactNode; title: string; body: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="group rounded-[14px] bg-card p-6 text-left shadow-card transition-shadow hover:shadow-[0_0_0_1.5px_var(--primary),0_8px_24px_rgb(16_24_40/0.08)]">
      <span className="grid size-10 place-items-center rounded-[11px] bg-area-exams-tint text-area-exams [&_svg]:size-5">{icon}</span>
      <div className="mt-4 font-heading text-lg font-semibold group-hover:text-primary-strong">{title}</div>
      <p className="mt-1 text-[13.5px] text-muted-foreground">{body}</p>
    </button>
  );
}

// ---------------------------------------------------------------------------
// Marking
// ---------------------------------------------------------------------------

function MarkingDialog({ title, parts: initial, onClose, onApply }: { title: string; parts: PartDraft[]; onClose: () => void; onApply: (parts: PartDraft[]) => void }) {
  const [parts, setParts] = useState<PartDraft[]>(initial.map((p) => ({ ...p })));
  const [follow, setFollow] = useState(() => sameParts(weightsByMarks(initial), initial));
  const shown = follow ? weightsByMarks(parts) : parts;
  const problem = partsProblem(shown);
  const set = (i: number, change: Partial<PartDraft>) => setParts((list) => list.map((p, j) => (j === i ? { ...p, ...change } : p)));
  return (
    <DeskDialog wide title={title} body={c.papers.markingBody} confirm={c.papers.apply} pending={false} disabled={Boolean(problem)} onClose={onClose} onSubmit={() => onApply(shown)}>
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="mr-1 text-xs font-semibold text-muted-foreground">{c.papers.presetsLabel}</span>
        {PRESETS.map((p) => (
          <button
            key={p.key}
            type="button"
            className={cn(btn.secSm, sameParts(p.parts, shown) && "border-primary bg-primary-tint text-primary-strong")}
            onClick={() => {
              setParts(p.parts.map((x) => ({ ...x })));
              setFollow(true);
            }}
          >
            {c.papers.presets[p.key]}
          </button>
        ))}
      </div>
      <div className="overflow-hidden rounded-[12px] border">
        <table className="w-full text-[13px]">
          <thead>
            <tr className="bg-sunk">
              <th className="px-2.5 py-2 text-left text-xs font-semibold text-muted-foreground">{c.papers.part}</th>
              <th className="w-[86px] px-2 py-2 text-left text-xs font-semibold text-muted-foreground">{c.papers.full}</th>
              <th className="w-[86px] px-2 py-2 text-left text-xs font-semibold text-muted-foreground">{c.papers.pass}</th>
              <th className="w-[80px] px-2 py-2 text-left text-xs font-semibold text-muted-foreground">{c.papers.weight}</th>
              <th className="w-[76px] px-2 py-2 text-center text-xs font-semibold text-muted-foreground" title={c.papers.mustPassHelp}>
                {c.papers.mustPass}
              </th>
              <th className="w-9" />
            </tr>
          </thead>
          <tbody>
            {shown.map((p, i) => (
              <tr key={i} className="border-t">
                <td className="px-2 py-1.5">
                  <input className={cn(inputClass, "h-8")} value={p.name} onChange={(e) => set(i, { name: e.target.value })} maxLength={100} />
                </td>
                <td className="px-2 py-1.5">
                  <input className={cn(inputClass, "h-8 tabular-nums")} inputMode="decimal" value={p.maxMarks} onChange={(e) => set(i, { maxMarks: e.target.value.replace(/[^\d.]/g, "") })} />
                </td>
                <td className="px-2 py-1.5">
                  <input className={cn(inputClass, "h-8 tabular-nums")} inputMode="decimal" value={p.passMarks} onChange={(e) => set(i, { passMarks: e.target.value.replace(/[^\d.]/g, "") })} />
                </td>
                <td className="px-2 py-1.5">
                  <input
                    className={cn(inputClass, "h-8 tabular-nums", follow && "bg-sunk text-muted-foreground")}
                    inputMode="decimal"
                    value={p.weightagePercentage}
                    readOnly={follow}
                    onChange={(e) => set(i, { weightagePercentage: e.target.value.replace(/[^\d.]/g, "") })}
                  />
                </td>
                <td className="px-2 py-1.5 text-center">
                  <button type="button" onClick={() => set(i, { isMandatoryPass: !p.isMandatoryPass })} aria-label={c.papers.mustPass} className="inline-grid">
                    <Tick on={p.isMandatoryPass} />
                  </button>
                </td>
                <td className="px-1 py-1.5">
                  {shown.length > 1 ? (
                    <button type="button" className={btn.iconSm} onClick={() => setParts((list) => list.filter((_, j) => j !== i))} aria-label={c.remove}>
                      ×
                    </button>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          className={btn.ghostSm}
          onClick={() => setParts((list) => [...list, { name: list.length === 1 ? "Internal" : `Part ${list.length + 1}`, maxMarks: "20", passMarks: "7", weightagePercentage: "0", isMandatoryPass: false }])}
          disabled={shown.length >= 6}
        >
          <PlusIcon />
          {c.papers.addPart}
        </button>
        <label className="ml-auto flex items-center gap-2 text-[13px] font-medium">
          <Switch on={follow} onChange={setFollow} label={c.papers.weightsFromMarks} />
          {c.papers.weightsFromMarks}
        </label>
      </div>
      {problem ? <p className="text-[13px] font-medium text-danger">{problem}</p> : null}
    </DeskDialog>
  );
}

// ---------------------------------------------------------------------------
// Fill dates
// ---------------------------------------------------------------------------

function FillDatesDialog({
  multiClass,
  onClose,
  onApply,
}: {
  multiClass: boolean;
  onClose: () => void;
  onApply: (v: { from: string; rhythm: Rhythm; onlyEmpty: boolean; everyClass: boolean }) => void;
}) {
  const [from, setFrom] = useState(isoAdd(isoToday(), 7));
  const [rhythm, setRhythm] = useState<Rhythm>("everyDay");
  const [onlyEmpty, setOnlyEmpty] = useState(false);
  const [everyClass, setEveryClass] = useState(multiClass);
  return (
    <DeskDialog title={c.papers.fillTitle} body={c.papers.fillBody} confirm={c.papers.fillDo} pending={false} disabled={!from} onClose={onClose} onSubmit={() => onApply({ from, rhythm, onlyEmpty, everyClass })}>
      <Field label={c.papers.fillFrom}>
        <input type="date" className={inputClass} value={from} onChange={(e) => setFrom(e.target.value)} />
      </Field>
      <Seg<Rhythm>
        label={c.papers.fillTitle}
        value={rhythm}
        onChange={setRhythm}
        options={(["everyDay", "everyOtherDay", "skipSaturdays"] as const).map((v) => ({ value: v, label: c.papers.rhythm[v] }))}
      />
      <div className="grid gap-2.5 rounded-[12px] bg-sunk p-3.5 text-[13.5px]">
        {multiClass ? (
          <label className="flex items-center justify-between gap-3">
            <span>
              <b className="block font-semibold">Every class in this exam</b>
              <span className="text-xs text-muted-foreground">The same subject lands on the same day in every class.</span>
            </span>
            <Switch on={everyClass} onChange={setEveryClass} label="Every class" />
          </label>
        ) : null}
        <label className="flex items-center justify-between gap-3">
          <span className="font-semibold">{c.papers.fillEmpty}</span>
          <Switch on={onlyEmpty} onChange={setOnlyEmpty} label={c.papers.fillEmpty} />
        </label>
      </div>
    </DeskDialog>
  );
}

// ---------------------------------------------------------------------------
// Add classes / a paper
// ---------------------------------------------------------------------------

function AddClassesDialog({
  names,
  existing,
  onClose,
  onAdd,
}: {
  names: Names;
  existing: readonly string[];
  onClose: () => void;
  onAdd: (picked: Record<string, string[]>, preset: string) => void;
}) {
  const mappings = useYearMappings();
  const types = useSubjectTypes();
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [unticked, setUnticked] = useState<Record<string, string[]>>({});
  const [preset, setPreset] = useState(DEFAULT_PRESET);
  const candidates = names.classes.filter((k) => !existing.includes(k.id));
  const subjectsOf = (classId: string) =>
    paperSubjectIds(mappings.byClass.get(classId) ?? [], types.byId).sort((a, b) => names.subjectName(a).localeCompare(names.subjectName(b)));
  const ticked = (classId: string) => subjectsOf(classId).filter((s) => !(unticked[classId] ?? []).includes(s));
  const count = [...picked].reduce((s, id) => s + ticked(id).length, 0);
  const toggle = (id: string) => setPicked((s) => (s.has(id) ? new Set([...s].filter((x) => x !== id)) : new Set([...s, id])));
  return (
    <DeskDialog
      wide
      title={c.papers.addClassTitle}
      body={c.papers.addClassBody}
      confirm={c.papers.addClassDo(count)}
      pending={false}
      disabled={count === 0}
      onClose={onClose}
      onSubmit={() => onAdd(Object.fromEntries([...picked].map((id) => [id, ticked(id)]).filter(([, s]) => (s as string[]).length > 0)), preset)}
    >
      <div className="flex flex-wrap gap-1.5">
        <button type="button" className={btn.ghostSm} onClick={() => setPicked(new Set(candidates.map((k) => k.id)))}>
          Every class
        </button>
        {candidates.map((k) => (
          <button
            key={k.id}
            type="button"
            onClick={() => toggle(k.id)}
            className={cn("h-8 rounded-full border border-line-strong px-3 text-[13px] font-semibold text-ink-2 hover:bg-sunk", picked.has(k.id) && "border-primary bg-primary-tint text-primary-strong")}
          >
            {k.name}
          </button>
        ))}
      </div>
      {picked.size > 0 ? (
        <div className="grid max-h-[300px] gap-3 overflow-y-auto rounded-[12px] border p-3">
          {[...picked].sort(names.byClassOrder).map((id) => {
            const subjects = subjectsOf(id);
            return (
              <div key={id}>
                <div className="mb-1.5 text-[13px] font-semibold">{names.className(id)}</div>
                {subjects.length === 0 ? (
                  <p className="text-xs text-muted-foreground">{c.papers.noSubjects}</p>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {subjects.map((s) => {
                      const on = !(unticked[id] ?? []).includes(s);
                      return (
                        <button
                          key={s}
                          type="button"
                          onClick={() => setUnticked((u) => ({ ...u, [id]: on ? [...(u[id] ?? []), s] : (u[id] ?? []).filter((x) => x !== s) }))}
                          className={cn("flex h-7 items-center gap-1.5 rounded-lg px-2 text-[12.5px] font-medium", on ? "bg-sunk" : "text-faint line-through")}
                        >
                          <Tick on={on} className="size-3.5" />
                          {names.subjectName(s)}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ) : null}
      <Field label={c.papers.addClassMarking}>
        <select className={cn(selectClass, "w-full")} value={preset} onChange={(e) => setPreset(e.target.value)}>
          {PRESETS.map((p) => (
            <option key={p.key} value={p.key}>
              {c.papers.presets[p.key]}
            </option>
          ))}
        </select>
      </Field>
    </DeskDialog>
  );
}

function AddPaperDialog({ classId, names, taken, onClose, onAdd }: { classId: string; names: Names; taken: readonly string[]; onClose: () => void; onAdd: (subjectId: string) => void }) {
  const mappings = useYearMappings();
  const options = (mappings.byClass.get(classId) ?? []).map((m) => m.subjectId).filter((s) => !taken.includes(s));
  const [subjectId, setSubjectId] = useState("");
  return (
    <DeskDialog title={c.papers.addPaperTitle(names.className(classId))} confirm={c.add} pending={false} disabled={!subjectId} onClose={onClose} onSubmit={() => onAdd(subjectId)}>
      <Field label={c.papers.addPaperPick} hint={options.length === 0 ? c.papers.noSubjects : undefined}>
        <select className={cn(selectClass, "w-full")} value={subjectId} onChange={(e) => setSubjectId(e.target.value)} autoFocus>
          <option value="" />
          {options
            .sort((a, b) => names.subjectName(a).localeCompare(names.subjectName(b)))
            .map((s) => (
              <option key={s} value={s}>
                {names.subjectName(s)}
              </option>
            ))}
        </select>
      </Field>
    </DeskDialog>
  );
}

// ---------------------------------------------------------------------------
// Copy an earlier exam
// ---------------------------------------------------------------------------

function CopyExamDialog({
  examId,
  names,
  onClose,
  onCopy,
}: {
  examId: string;
  names: Names;
  onClose: () => void;
  onCopy: (byClass: Record<string, Row[]>, label: string, skipped: string[]) => void;
}) {
  const { base } = useExamBase();
  const utils = trpc.useUtils();
  const list = useExamList();
  const mappings = useYearMappings();
  const sources = (list.data ?? []).filter((e) => e.id !== examId && e.paperCount > 0);
  const [sourceId, setSourceId] = useState("");
  const [first, setFirst] = useState(isoAdd(isoToday(), 7));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pickedId = sourceId || sources[0]?.id || "";

  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      const src = await utils.exam.exam.byId.fetch({ ...base, id: pickedId });
      const papers = (src?.schedules ?? []).filter((p) => !p.isTermGrade);
      if (!src || papers.length === 0) throw new Error(c.papers.copyNone);
      const dates = shiftDates(papers.map((p) => p.examDate.slice(0, 10)), first);
      const skipped: string[] = [];
      const byClass: Record<string, Row[]> = {};
      papers.forEach((p, i) => {
        const taught = (mappings.byClass.get(p.classId) ?? []).some((m) => m.subjectId === p.subjectId);
        if (!taught) {
          skipped.push(`${names.subjectName(p.subjectId)} (${names.className(p.classId)})`);
          return;
        }
        (byClass[p.classId] ??= []).push({
          key: newKey(),
          subjectId: p.subjectId,
          sectionId: p.sectionId ?? null,
          examDate: dates[i]!,
          startTime: p.startTime.slice(0, 5),
          durationMinutes: p.durationMinutes,
          venue: p.venue ?? "",
          parts: p.components.length ? p.components.map(toPart) : presetParts(DEFAULT_PRESET),
          serverId: null,
        });
      });
      if (Object.keys(byClass).length === 0) throw new Error(c.papers.copyNone);
      onCopy(byClass, src.exam.name, skipped);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <DeskDialog title={c.papers.copyTitle} body={c.papers.copyBody} confirm={c.papers.copyDo} pending={busy} disabled={!pickedId || !first} onClose={onClose} onSubmit={() => void run()}>
      <Field label={c.papers.copyFrom}>
        <select className={cn(selectClass, "w-full")} value={pickedId} onChange={(e) => setSourceId(e.target.value)}>
          {sources.map((e) => (
            <option key={e.id} value={e.id}>
              {e.name} · {c.nPapers(e.paperCount)}
            </option>
          ))}
        </select>
      </Field>
      <Field label={c.papers.copyFirst}>
        <input type="date" className={inputClass} value={first} onChange={(e) => setFirst(e.target.value)} />
      </Field>
      {error ? <p className="text-[13px] font-medium text-danger">{error}</p> : null}
    </DeskDialog>
  );
}
