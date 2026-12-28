"use client";

import { BellIcon, CopyIcon } from "lucide-react";
import Link from "@/components/link";
import { useMemo } from "react";
import { toast } from "sonner";

import { errorMessage } from "@/lib/errors";
import { trpc } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";

import { examsCopy as c } from "../copy";
import { classesOf, useExam, useExamBase, useProgress, type Names, type Paper, type ProgressRow } from "../data";
import { fmtDay, isoToday, papersEditable } from "../lib";
import { Card, CardHead, Empty, Note, Skeleton, Stat, btn } from "../ui";

type Detail = ReturnType<typeof useExam>;
type State = "checked" | "done" | "part" | "none" | "later";

const CELL: Record<State, string> = {
  checked: "bg-primary text-white",
  done: "bg-primary-tint text-primary-strong shadow-[inset_0_0_0_1px_#BFE7D3]",
  part: "bg-caution-tint text-[#7A4A03] shadow-[inset_0_0_0_1px_#F3D49A]",
  none: "bg-card text-danger shadow-[inset_0_0_0_1px_#F7C4BE]",
  later: "bg-sunk text-faint",
};

/**
 * MARKS — where every paper is. One block per class: its sections down, its
 * subjects across, each cell a paper's count (entered of students) that opens
 * its marks sheet. Beside it, the papers still to enter with their teachers,
 * oldest first, and a reminder to paste in the staff group.
 */
export function MarksTab({ detail, names, progress }: { detail: Detail; names: Names; progress: ReturnType<typeof useProgress> }) {
  const exam = detail.exam!;
  const today = isoToday();
  const { organizationId, schoolId, has } = useExamBase();
  const remind = trpc.deskReminders.marks.useMutation();
  const sendReminder = async () => {
    try {
      if (!schoolId) return;
      const out = (await remind.mutateAsync({ organizationId, schoolId, examId: exam.id })) as { sent: number; recently: number; noTeacher: number };
      toast.success(c.marksTab.reminded(out.sent, out.recently, out.noTeacher));
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };
  const all: Paper[] = useMemo(() => [...detail.papers, ...detail.termGrades], [detail.papers, detail.termGrades]);
  const paperById = useMemo(() => new Map(all.map((p) => [p.id, p])), [all]);
  const rows = useMemo(() => (progress.data?.rows ?? []).filter((r) => r.students > 0 && paperById.has(r.scheduleId)), [progress.data, paperById]);
  // Papers a whole class sits that no student has been picked for: the exam can't reach Results with one.
  const nobody = useMemo(() => {
    const taken = new Set((progress.data?.rows ?? []).filter((r) => r.students > 0).map((r) => r.scheduleId));
    const empty = new Set((progress.data?.rows ?? []).map((r) => r.scheduleId).filter((id) => !taken.has(id)));
    return all.filter((p) => p.sectionId === null && empty.has(p.id));
  }, [progress.data, all]);
  const classIds = useMemo(() => classesOf(all, names), [all, names]);

  if (papersEditable(exam.status)) return <Note tone="info">{c.marksTab.notYet}</Note>;
  if (progress.isLoading) return <Skeleton className="h-[360px] rounded-[14px]" />;
  if (progress.isError) return <Empty title={c.loadFailed} action={<button className={btn.sec} onClick={() => void progress.refetch()}>{c.retry}</button>} />;

  const written = (p: Paper) => p.isTermGrade || p.examDate.slice(0, 10) <= today;
  const stateOf = (r: ProgressRow): State => {
    const p = paperById.get(r.scheduleId)!;
    if (exam.checkMarks && r.verified >= r.students) return "checked";
    if (r.entered >= r.students) return exam.checkMarks ? "done" : "checked";
    if (r.entered > 0) return "part";
    return written(p) ? "none" : "later";
  };
  const ready = rows.filter((r) => (exam.checkMarks ? r.verified >= r.students : r.entered >= r.students)).length;
  const studentsIn = rows.reduce((s, r) => s + Math.min(r.entered, r.students), 0);
  const studentsAll = rows.reduce((s, r) => s + r.students, 0);
  const notStarted = rows.filter((r) => r.entered === 0 && written(paperById.get(r.scheduleId)!)).length;
  const toCheck = exam.checkMarks ? rows.filter((r) => r.entered >= r.students && r.verified < r.students).length : 0;
  const behind = rows
    .filter((r) => r.entered < r.students && written(paperById.get(r.scheduleId)!))
    .sort((a, b) => paperById.get(a.scheduleId)!.examDate.localeCompare(paperById.get(b.scheduleId)!.examDate));
  const href = (r: ProgressRow) => `/exams/${exam.id}/marks/${r.scheduleId}${r.sectionId ? `?section=${r.sectionId}` : ""}`;
  const label = (r: ProgressRow) => {
    const p = paperById.get(r.scheduleId)!;
    return `${names.className(p.classId)}${r.sectionId ? `-${names.sectionName(r.sectionId)}` : ""} ${names.subjectName(p.subjectId)}`;
  };

  const copyReminder = async () => {
    const lines = behind.map((r) => `• ${label(r)}: ${c.marksTab.left(r.students - r.entered)}${r.teacher ? ` (${r.teacher})` : ""}`).join("\n");
    await navigator.clipboard.writeText(c.marksTab.reminder(exam.name, lines));
    toast.success(c.marksTab.copied);
  };

  return (
    <div className="grid gap-4">
      {nobody.length ? <Note tone="cau">{c.marksTab.nobodyPicked(nobody.map((p) => `${names.subjectName(p.subjectId)} (${names.className(p.classId)})`).join(", "))}</Note> : null}
      <Card className="grid grid-cols-2 gap-6 px-6 py-5 md:grid-cols-4">
        <Stat value={`${ready}/${rows.length}`} label={c.marksTab.summaryReady} sub={c.marksTab.readyOf(rows.length, exam.checkMarks)} tone={ready === rows.length && rows.length > 0 ? "pos" : undefined} />
        <Stat value={studentsAll ? `${Math.round((studentsIn / studentsAll) * 100)}%` : c.none} label={c.marksTab.studentsIn} sub={c.marksTab.studentsOf(studentsAll)} />
        <Stat value={notStarted} label={c.marksTab.notStarted} tone={notStarted ? "cri" : undefined} />
        {exam.checkMarks ? <Stat value={toCheck} label={c.marksTab.toCheck} tone={toCheck ? "cau" : undefined} /> : <Stat value={behind.length} label={c.marksTab.behind} tone={behind.length ? "cau" : undefined} />}
      </Card>

      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
        <Card>
          <CardHead title={c.marksTab.grid} meta={c.marksTab.gridHint} />
          <div className="flex flex-wrap gap-3 px-[18px] pt-3 text-xs text-muted-foreground">
            {(exam.checkMarks ? (["checked", "done", "part", "none", "later"] as const) : (["checked", "part", "none", "later"] as const)).map((s) => (
              <span key={s} className="flex items-center gap-1.5">
                <i className={cn("block size-3 rounded-[4px]", CELL[s])} />
                {s === "checked" && !exam.checkMarks ? c.marksTab.legend.done : c.marksTab.legend[s]}
              </span>
            ))}
          </div>
          <div className="grid gap-5 p-[18px]">
            {classIds.map((classId) => {
              const classRows = rows.filter((r) => paperById.get(r.scheduleId)!.classId === classId);
              if (classRows.length === 0) return null;
              const subjectIds = [...new Set(classRows.map((r) => paperById.get(r.scheduleId)!.subjectId))].sort((a, b) => {
                const pa = all.find((p) => p.classId === classId && p.subjectId === a)!;
                const pb = all.find((p) => p.classId === classId && p.subjectId === b)!;
                return Number(pa.isTermGrade) - Number(pb.isTermGrade) || pa.examDate.localeCompare(pb.examDate) || names.subjectName(a).localeCompare(names.subjectName(b));
              });
              const sectionIds = [...new Set(classRows.map((r) => r.sectionId))].sort((a, b) => names.sectionName(a).localeCompare(names.sectionName(b), undefined, { numeric: true }));
              return (
                <div key={classId} className="overflow-x-auto">
                  <table className="text-[12.5px]">
                    <thead>
                      <tr>
                        <th className="sticky left-0 z-[1] min-w-[92px] bg-card pr-3 pb-1.5 text-left font-heading text-[15px] font-semibold">{names.className(classId)}</th>
                        {subjectIds.map((s) => {
                          const p = all.find((x) => x.classId === classId && x.subjectId === s)!;
                          return (
                            <th key={s} className="min-w-[72px] px-1 pb-1.5 text-left align-bottom font-semibold text-muted-foreground">
                              <span className="block max-w-[84px] truncate" title={names.subjectName(s)}>
                                {names.subjectName(s)}
                              </span>
                              <span className="block text-[11px] font-medium text-faint">{p.isTermGrade ? c.marksTab.termGrades : fmtDay(p.examDate)}</span>
                            </th>
                          );
                        })}
                      </tr>
                    </thead>
                    <tbody>
                      {sectionIds.map((sectionId) => (
                        <tr key={sectionId ?? "none"}>
                          <td className="sticky left-0 z-[1] bg-card py-0.5 pr-3 font-medium text-ink-2">{sectionId ? names.sectionName(sectionId) : c.marksTab.noSection}</td>
                          {subjectIds.map((s) => {
                            const r = classRows.find((x) => x.sectionId === sectionId && paperById.get(x.scheduleId)!.subjectId === s);
                            if (!r) return <td key={s} className="px-1 py-0.5" />;
                            const st = stateOf(r);
                            return (
                              <td key={s} className="px-1 py-0.5">
                                <Link
                                  href={href(r)}
                                  title={`${label(r)} · ${c.list.entered(r.entered, r.students)}${r.teacher ? ` · ${r.teacher}` : ""}`}
                                  className={cn("flex h-8 items-center justify-center rounded-[8px] px-2 font-semibold tabular-nums transition-transform hover:scale-[1.04]", CELL[st])}
                                >
                                  {st === "later" ? "–" : st === "checked" || st === "done" ? r.students : `${r.entered}/${r.students}`}
                                </Link>
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              );
            })}
          </div>
        </Card>

        <Card className="xl:sticky xl:top-4">
          <CardHead
            title={c.marksTab.behind}
            meta={behind.length || undefined}
            right={
              behind.length ? (
                <div className="flex gap-1.5">
                  {has("exam:update") ? (
                    <button type="button" className={btn.secSm} disabled={remind.isPending} title={c.marksTab.remindHint} onClick={() => void sendReminder()}>
                      <BellIcon />
                      {c.marksTab.remindApp}
                    </button>
                  ) : null}
                  <button type="button" className={btn.secSm} onClick={() => void copyReminder()} title={c.marksTab.copyList}>
                    <CopyIcon />
                    {c.marksTab.copyShort}
                  </button>
                </div>
              ) : null
            }
          />
          <p className="px-[18px] pt-1 text-xs text-muted-foreground">{c.marksTab.behindHint}</p>
          {behind.length === 0 ? (
            all.some(written) ? (
              <p className="px-[18px] py-6 text-[13.5px] font-medium text-primary-strong">{c.marksTab.nobodyBehind}</p>
            ) : (
              <p className="px-[18px] py-6 text-[13.5px] text-muted-foreground">{c.marksTab.noneWritten}</p>
            )
          ) : (
            <ul className="mt-2 max-h-[520px] divide-y overflow-y-auto pb-2">
              {behind.map((r) => (
                <li key={`${r.scheduleId}:${r.sectionId}`}>
                  <Link href={href(r)} className="flex items-center gap-3 px-[18px] py-2.5 hover:bg-sunk">
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[13.5px] font-semibold">{label(r)}</div>
                      <div className="truncate text-xs text-muted-foreground">{r.teacher ?? c.marksTab.noTeacher}</div>
                    </div>
                    <span className={cn("rounded-full px-2 text-xs leading-[22px] font-semibold", r.entered === 0 ? "bg-danger-tint text-danger" : "bg-caution-tint text-caution")}>
                      {c.marksTab.left(r.students - r.entered)}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}
