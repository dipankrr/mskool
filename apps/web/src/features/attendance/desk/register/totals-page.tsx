"use client";

import { ArrowLeftIcon } from "lucide-react";
import Link from "@/components/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import { Spinner } from "@/components/ui/spinner";
import { Note } from "@/features/exams/desk/ui";
import { Card, Skeleton, btn } from "@/features/fees/desk/ui";
import { useActiveContext } from "@/features/session/active-context";
import { intlLocale, monthStyle } from "@/lib/i18n";
import { errorMessage } from "@/lib/errors";
import { trpc } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";

import { attendanceCopy } from "../copy";
import { useSectionRoster } from "../roster";
import { SectionPicker, useSectionOptions } from "../section-picker";

const t = attendanceCopy.totals;
const MON = new Intl.DateTimeFormat(intlLocale, { month: monthStyle, timeZone: "UTC" });
const YEAR = new Intl.DateTimeFormat(intlLocale, { year: "numeric", timeZone: "UTC" });
const BATCH = 14;
const monthEnd = (month: string) => {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y!, m!, 0)).toISOString().slice(0, 10);
};
const LONG = new Intl.DateTimeFormat(intlLocale, { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

/**
 * TYPED TOTALS (ADR-087, release 2). One section, every month before mskool:
 * days present per student, as the paper register's total column has them.
 * mskool places the absences; the days are labelled "filled from totals".
 * A month a student has real marks in is shown, not typed over.
 */
export function RegisterTotalsPage() {
  const router = useRouter();
  const params = useSearchParams();
  const { scopeArgs, has, activeSession } = useActiveContext();
  const utils = trpc.useUtils();
  const { options } = useSectionOptions();
  const [sectionId, setSectionId] = useState(params.get("section") ?? "");
  const [typed, setTyped] = useState<Map<string, string>>(new Map());

  useEffect(() => {
    if (!sectionId && options.length) setSectionId(options[0]!.id);
  }, [sectionId, options]);

  const sheet = trpc.attendance.totalsSheet.useQuery({ ...scopeArgs(), sectionId }, { enabled: Boolean(sectionId) });
  const { roster, query: rosterQuery } = useSectionRoster(sectionId);
  const canWrite = has("attendance:create");

  const rows = useMemo(() => {
    const byId = new Map((sheet.data?.students ?? []).map((s) => [s.studentId, s]));
    return roster.flatMap((r) => {
      const s = byId.get(r.studentId);
      return s && s.months.some((m) => m.days > 0) ? [{ ...r, months: s.months }] : [];
    });
  }, [roster, sheet.data]);
  const months = sheet.data?.months ?? [];

  const key = (studentId: string, month: string) => `${studentId}|${month}`;
  const cells = useMemo(() => {
    const out: { studentId: string; month: string; present: number; bad: boolean }[] = [];
    for (const r of rows) {
      for (const m of r.months) {
        const raw = typed.get(key(r.studentId, m.month));
        if (raw === undefined || raw.trim() === "") continue;
        const n = Number(raw);
        const bad = !/^\d+$/.test(raw.trim()) || n > m.days;
        if (!bad && m.present === n) continue;
        out.push({ studentId: r.studentId, month: m.month, present: n, bad });
      }
    }
    return out;
  }, [rows, typed]);
  const bad = cells.filter((c) => c.bad).length;

  const firstBad = useMemo(() => {
    for (const [ri, r] of rows.entries()) {
      for (const [ci, m] of r.months.entries()) {
        const raw = typed.get(key(r.studentId, m.month));
        if (raw !== undefined && raw.trim() !== "" && (!/^\d+$/.test(raw.trim()) || Number(raw) > m.days)) return { ri, ci, name: r.name, month: m.month, days: m.days };
      }
    }
    return null;
  }, [rows, typed]);
  const showBad = () => {
    if (!firstBad) return;
    const el = document.querySelector(`[data-cell="${firstBad.ri}-${firstBad.ci}"]`) as HTMLInputElement | null;
    el?.scrollIntoView({ block: "center", inline: "center", behavior: "smooth" });
    el?.focus();
  };

  // A whole class is thousands of days: saved a few students at a time, so
  // one slow moment can't lose it all, and a retry just carries on.
  const fill = trpc.attendance.fillFromTotals.useMutation();
  const [progress, setProgress] = useState<{ done: number; of: number } | null>(null);
  const save = async () => {
    const byStudent = new Map<string, typeof cells>();
    for (const c of cells) byStudent.set(c.studentId, [...(byStudent.get(c.studentId) ?? []), c]);
    const groups = [...byStudent.values()];
    const batches: (typeof cells)[] = [];
    for (let i = 0; i < groups.length; i += BATCH) batches.push(groups.slice(i, i + BATCH).flat());
    let saved = 0;
    let students = 0;
    setProgress({ done: 0, of: groups.length });
    try {
      for (const batch of batches) {
        const out = await fill.mutateAsync({ ...scopeArgs(), sectionId, rows: batch.map(({ studentId, month, present }) => ({ studentId, month, present })) });
        saved += out.saved;
        students += new Set(batch.map((c) => c.studentId)).size;
        setProgress({ done: students, of: groups.length });
      }
      toast.success(t.saved(saved));
      setTyped(new Map());
    } catch (e) {
      toast.error(students ? t.partly(students, groups.length, errorMessage(e)) : errorMessage(e));
    } finally {
      setProgress(null);
      await Promise.all([utils.attendance.totalsSheet.invalidate(), utils.attendance.statusHistory.invalidate(), utils.attendance.summary.invalidate(), utils.student.roster.invalidate()]);
    }
  };

  // Paste a block from a spreadsheet: across the months, down the students.
  const paste = (e: React.ClipboardEvent<HTMLInputElement>, row: number, col: number) => {
    const text = e.clipboardData.getData("text");
    if (!/[\t\n]/.test(text.trim())) return;
    e.preventDefault();
    const lines = text.replace(/\r/g, "").replace(/\n$/, "").split("\n").map((l) => l.split("\t"));
    setTyped((prev) => {
      const next = new Map(prev);
      lines.forEach((cellsInLine, i) => {
        const r = rows[row + i];
        if (!r) return;
        cellsInLine.forEach((v, j) => {
          const m = r.months[col + j];
          if (!m || m.marked > 0 || m.days === 0) return;
          next.set(key(r.studentId, m.month), v.trim());
        });
      });
      return next;
    });
  };

  const move = (e: React.KeyboardEvent<HTMLInputElement>, row: number, col: number) => {
    const to = e.key === "Enter" || e.key === "ArrowDown" ? [row + 1, col] : e.key === "ArrowUp" ? [row - 1, col] : null;
    if (!to) return;
    e.preventDefault();
    (document.querySelector(`[data-cell="${to[0]}-${to[1]}"]`) as HTMLInputElement | null)?.focus();
  };

  if (!has("attendance:read")) return <p className="p-8 text-muted-foreground">{attendanceCopy.noAccess}</p>;
  const loading = sheet.isLoading || rosterQuery.isLoading;
  const lastDay = sheet.data?.lastDay ?? null;

  return (
    <div className="pb-10">
      <Link href={`/attendance/register?section=${sectionId}`} className="mt-1 inline-flex items-center gap-1 text-[13px] font-semibold text-muted-foreground hover:text-foreground">
        <ArrowLeftIcon className="size-3.5" />
        {t.back}
      </Link>
      <div className="mt-2 mb-5">
        <h1 className="font-heading text-[32px] leading-[1.1] font-semibold tracking-[-0.01em]">{t.title}</h1>
        <p className="mt-1.5 max-w-[680px] text-[14.5px] text-muted-foreground">{t.lead}</p>
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <SectionPicker
          options={options}
          value={sectionId}
          onPick={(id) => {
            setSectionId(id);
            setTyped(new Map());
            router.replace(`/attendance/register/totals?section=${id}`);
          }}
          placeholder={attendanceCopy.register.pickSection}
        />
        {lastDay ? <span className="text-[13px] text-muted-foreground">{t.until(LONG.format(new Date(`${lastDay}T00:00:00Z`)), activeSession?.onMskoolFrom ? LONG.format(new Date(`${activeSession.onMskoolFrom}T00:00:00Z`)) : null)}</span> : null}
      </div>

      {sheet.error ? (
        <Note tone="cri">{errorMessage(sheet.error)}</Note>
      ) : loading ? (
        <Card className="grid gap-3 p-6"><Skeleton className="h-6 w-60" /><Skeleton className="h-40 w-full" /></Card>
      ) : !lastDay || months.length === 0 ? (
        <Note tone="info">{t.nothing}</Note>
      ) : rows.length === 0 ? (
        <Note tone="info">{t.noStudents}</Note>
      ) : (
        <>
          <Card className="overflow-hidden">
            <div className="max-h-[calc(100vh-300px)] overflow-auto">
              <table className="border-separate border-spacing-0 text-[13px]">
                <thead>
                  <tr>
                    <th className="sticky top-0 left-0 z-[4] h-[52px] min-w-[150px] border-b bg-card px-3 sm:min-w-[240px] sm:px-4 text-left text-[11px] font-semibold text-muted-foreground shadow-[inset_-1px_0_0_var(--border)]">{t.student}</th>
                    {months.map((m) => {
                      const d = new Date(`${m.month}-01T00:00:00Z`);
                      return (
                        <th key={m.month} className="sticky top-0 z-[3] h-[52px] min-w-[92px] border-b bg-card px-2 text-center text-[11px] leading-[1.25] font-semibold text-muted-foreground">
                          <b className="block text-[13px] text-foreground">{MON.format(d)} <span className="font-medium text-muted-foreground">{YEAR.format(d).slice(2)}</span></b>
                          {lastDay && lastDay.startsWith(m.month) && lastDay < monthEnd(m.month) ? t.partMonth(Number(lastDay.slice(8))) : ""}
                          {t.monthDays(m.schoolDays)}
                        </th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r, ri) => (
                    <tr key={r.studentId}>
                      <td className="sticky left-0 z-[2] border-b bg-card px-3 py-2 whitespace-nowrap sm:px-4 shadow-[inset_-1px_0_0_var(--border)]">
                        <span className="inline-block w-[26px] font-medium text-muted-foreground">{r.roll ?? "–"}</span>
                        <span className="font-semibold">{r.name}</span>
                      </td>
                      {r.months.map((m, ci) => {
                        const k = key(r.studentId, m.month);
                        const raw = typed.get(k);
                        const value = raw ?? (m.present !== null ? String(m.present) : "");
                        const wrong = raw !== undefined && raw.trim() !== "" && (!/^\d+$/.test(raw.trim()) || Number(raw) > m.days);
                        const changed = raw !== undefined && raw.trim() !== "" && !wrong && Number(raw) !== m.present;
                        if (m.days === 0) return <td key={m.month} className="border-b bg-[#FAFAFB] text-center text-faint">–</td>;
                        if (m.marked > 0) {
                          return (
                            <td key={m.month} className="border-b bg-[#FAFAFB] px-2 text-center" title={t.markedTitle(m.marked)}>
                              <span className="rounded-md bg-neutral-tint px-1.5 py-0.5 text-[11.5px] font-semibold text-neutral">{t.marked}</span>
                            </td>
                          );
                        }
                        return (
                          <td key={m.month} className="border-b px-2 py-1.5 text-center">
                            <div className="relative inline-flex items-center">
                              <input
                                data-cell={`${ri}-${ci}`}
                                inputMode="numeric"
                                aria-label={`${r.name}, ${MON.format(new Date(`${m.month}-01T00:00:00Z`))}`}
                                disabled={!canWrite}
                                value={value}
                                onChange={(e) => setTyped((prev) => new Map(prev).set(k, e.target.value))}
                                onPaste={(e) => paste(e, ri, ci)}
                                onKeyDown={(e) => move(e, ri, ci)}
                                onFocus={(e) => e.currentTarget.select()}
                                className={cn(
                                  "h-9 w-[52px] rounded-lg border bg-card text-center font-semibold tabular-nums outline-none focus:border-primary focus:ring-[3px] focus:ring-primary/15",
                                  wrong ? "border-danger bg-danger-tint text-danger" : changed ? "border-primary bg-primary-tint" : "border-line-strong",
                                )}
                              />
                              <span className="ml-1 w-7 text-left text-[11px] text-faint">/{m.days}</span>
                              {m.filled > 0 && raw === undefined ? <span title={t.filled} className="absolute -top-1 left-[46px] size-2 rounded-full bg-[#98A2B3] ring-2 ring-card" /> : null}
                            </div>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex flex-wrap items-center gap-x-5 gap-y-1 border-t px-4 py-3 text-[12.5px] text-muted-foreground">
              <span>{t.pasteHint}</span>
              <span>{t.clearNote}</span>
              <span className="inline-flex items-center gap-1.5"><i className="size-2 rounded-full bg-[#98A2B3]" />{t.filledLegend}</span>
              <span className="inline-flex items-center gap-1.5"><span className="rounded-md bg-neutral-tint px-1.5 text-[11px] font-semibold text-neutral">{t.marked}</span>{t.markedLegend}</span>
            </div>
          </Card>

          <div className="sticky bottom-0 z-[20] -mx-1 mt-4 rounded-[14px] bg-white/95 shadow-[0_0_0_1px_var(--border),0_-8px_24px_rgb(16_24_40/0.06)] backdrop-blur-[8px]">
            <div className="flex flex-wrap items-center gap-3 px-5 py-3.5">
              <span className={cn("min-w-0 flex-1 text-[13px]", firstBad ? "font-semibold text-danger" : "text-muted-foreground")}>
                {progress ? t.progress(progress.done, progress.of) : firstBad ? t.badBox(firstBad.name, MON.format(new Date(`${firstBad.month}-01T00:00:00Z`)), firstBad.days, bad) : cells.length ? t.changed(cells.length) : t.noChanges}
                {firstBad && !progress ? (
                  <button type="button" className="ml-2 font-semibold text-foreground underline-offset-2 hover:underline" onClick={showBad}>
                    {t.showBad}
                  </button>
                ) : null}
              </span>
              <button
                type="button"
                className={cn(btn.pri, "ml-auto h-[42px] rounded-[11px] px-[18px] text-sm")}
                disabled={!canWrite || bad > 0 || cells.length === 0 || progress !== null}
                onClick={() => void save()}
              >
                {progress ? <Spinner /> : null}
                {progress ? t.saving : t.save}
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
