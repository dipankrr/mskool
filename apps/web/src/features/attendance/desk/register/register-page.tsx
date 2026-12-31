"use client";

import { ChevronLeftIcon, ChevronRightIcon, DownloadIcon, PlusIcon, PrinterIcon, ScanTextIcon } from "lucide-react";
import Link from "@/components/link";
import { LoadFailed, readFailed } from "@/components/load-failed";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import { Card, Seg, Skeleton, btn } from "@/features/fees/desk/ui";
import { printHtml, toCsv } from "@/features/fees/desk/format";
import { usePolicy } from "@/features/attendance/desk/use-policy";
import { useActiveContext } from "@/features/session/active-context";
import { errorMessage } from "@/lib/errors";
import { intlLocale } from "@/lib/i18n";
import { todayIso } from "@/lib/format";
import { trpc } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";

import { attendanceCopy } from "../copy";
import { useSectionRoster } from "../roster";
import { SectionPicker, useSectionOptions } from "../section-picker";
import { STATUSES, addDaysIso, dayLong, escapeHtml, type MarkStatus } from "../shared";
import { useOpenStudent } from "../student-sheet";

const t = attendanceCopy.register;
const MONTH = new Intl.DateTimeFormat(intlLocale, { month: "long", year: "numeric", timeZone: "UTC" });
const WD = Array.from({ length: 7 }, (_, i) => new Intl.DateTimeFormat(intlLocale, { weekday: "short", timeZone: "UTC" }).format(new Date(Date.UTC(2023, 0, 1 + i))));
// The printed register stays English whatever the desk language.
const MONTH_EN = new Intl.DateTimeFormat("en-IN", { month: "long", year: "numeric", timeZone: "UTC" });
const WD_EN = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];

const lastDay = (month: string) => {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y!, m!, 0)).toISOString().slice(0, 10);
};
const shiftMonth = (month: string, n: number) => {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y!, m! - 1 + n, 1)).toISOString().slice(0, 7);
};

const CELL: Record<MarkStatus, string> = {
  present: "",
  absent: "bg-absent text-white",
  late: "bg-[#FDECC8] text-[#93400A]",
  half_day: "bg-[linear-gradient(135deg,#D3EEDD_50%,#FAD7D3_50%)] text-ink-2 text-[10px]",
  on_leave: "bg-neutral-tint text-neutral text-[10px]",
};

/** `status` null: nobody marked this day yet, so this is a first mark, not a correction. */
type Popover = { studentId: string; name: string; roll: string | null; date: string; status: MarkStatus | null; x: number; y: number };

/**
 * REGISTER — the paper register on screen: one section, one month, every
 * student's mark by day. Click a mark to correct it (a past day needs a reason,
 * ADR-030), or an empty school day to mark it. Totals stay pinned on the right.
 */
export function RegisterPage() {
  const router = useRouter();
  const params = useSearchParams();
  const { scopeArgs, activeSession, has, schoolId, schools } = useActiveContext();
  const utils = trpc.useUtils();
  const yearId = activeSession?.id ?? "";
  const today = todayIso();
  const { options } = useSectionOptions();
  const [sectionId, setSectionId] = useState(params.get("section") ?? "");
  const [month, setMonth] = useState(params.get("month") ?? today.slice(0, 7));
  const [sort, setSort] = useState<"roll" | "low">("roll");
  const [pop, setPop] = useState<Popover | null>(null);
  const [pick, setPick] = useState<MarkStatus>("present");
  const [reason, setReason] = useState("");

  useEffect(() => {
    if (!sectionId && options.length) setSectionId(options[0]!.id);
  }, [sectionId, options]);

  const from = `${month}-01`;
  const to = lastDay(month);
  const readTo = to < today ? to : today;
  const started = from <= today;
  const section = options.find((o) => o.id === sectionId);
  const canWrite = has("attendance:create");
  const enabled = Boolean(yearId && sectionId) && has("attendance:read");

  const history = trpc.attendance.statusHistory.useQuery({ ...scopeArgs(), sectionId, fromDate: from, toDate: readTo }, { enabled: enabled && started });
  const calendar = trpc.attendance.calendar.list.useQuery({ ...scopeArgs(), academicYearId: yearId, month: Number(month.slice(5)) }, { enabled: Boolean(yearId), staleTime: 60_000 });
  const { roster, query: rosterQuery } = useSectionRoster(sectionId);
  const pcts = trpc.student.roster.useQuery(
    { ...scopeArgs(), academicYearId: yearId, sectionId, view: "current", sort: "class", limit: 100 },
    { enabled: enabled && has("student:read"), staleTime: 60_000 },
  );
  const policy = usePolicy(schoolId ?? "");
  const lateCounts = policy.data?.lateCountsAsPresent ?? true;

  const days = useMemo(() => {
    const kinds = new Map((calendar.data ?? []).map((d) => [d.date, d]));
    const list: { date: string; d: number; wd: number; kind: string; reason: string | null }[] = [];
    for (let s = from; s <= to; s = addDaysIso(s, 1)) {
      const row = kinds.get(s);
      const wd = new Date(`${s}T00:00:00Z`).getUTCDay();
      list.push({ date: s, d: Number(s.slice(8)), wd, kind: row?.dayType ?? (wd === 0 ? "weekend" : "working"), reason: row?.reason ?? null });
    }
    return list;
  }, [calendar.data, from, to]);

  const marks = useMemo(() => {
    const m = new Map<string, MarkStatus>();
    for (const r of history.data ?? []) m.set(`${r.studentId}|${r.date}`, r.status as MarkStatus);
    return m;
  }, [history.data]);
  // Where a day's mark came from: the paper register, or a monthly total (mskool's pick of days).
  const sources = useMemo(() => {
    const m = new Map<string, "register" | "totals">();
    for (const r of history.data ?? []) if (r.source !== "marked") m.set(`${r.studentId}|${r.date}`, r.source);
    return m;
  }, [history.data]);
  const anyFilled = useMemo(() => [...sources.values()].some((s) => s === "totals"), [sources]);
  const anyRegister = useMemo(() => [...sources.values()].some((s) => s === "register"), [sources]);
  const sessionPct = useMemo(() => new Map((pcts.data?.rows ?? []).map((r) => [r.id, r.attendancePercent])), [pcts.data]);

  // Before mskool an enrolment date is usually when the student was typed in,
  // so it doesn't hide them from earlier months; nor does it hide anyone with marks.
  const firstDay = activeSession?.onMskoolFrom ?? null;
  const rows = useMemo(() => {
    const withMarks = new Set([...marks.keys()].map((k) => k.split("|")[0]));
    const list = roster
      .filter((r) => withMarks.has(r.studentId) || ((!r.enrolledOn || r.enrolledOn <= to || (firstDay !== null && from < firstDay)) && (!r.leftOn || r.leftOn > from)))
      .map((r) => {
        let p = 0;
        let a = 0;
        let n = 0;
        for (const d of days) {
          const st = marks.get(`${r.studentId}|${d.date}`);
          if (!st) continue;
          n++;
          if (st === "present" || (lateCounts && st === "late")) p++;
          if (st === "absent") a++;
        }
        return { ...r, p, a, n, monthPct: n ? (p / n) * 100 : null, sessionPct: sessionPct.get(r.studentId) ?? null };
      });
    if (sort === "low") list.sort((x, y) => (x.sessionPct ?? 101) - (y.sessionPct ?? 101));
    return list;
  }, [roster, days, marks, sessionPct, sort, from, to, lateCounts, firstDay]);

  const mark = trpc.attendance.mark.useMutation({
    onSuccess: async () => {
      toast.success(pop?.status === null ? t.savedFirst : t.saved);
      setPop(null);
      await Promise.all([utils.attendance.statusHistory.invalidate(), utils.home.attendanceToday.invalidate(), utils.attendance.dayList.invalidate(), utils.student.roster.invalidate()]);
    },
    onError: (error) => toast.error(errorMessage(error)),
  });

  const setSectionAndUrl = (id: string) => {
    setSectionId(id);
    router.replace(`/attendance/register?section=${id}&month=${month}`);
  };
  const go = (n: number) => {
    const next = shiftMonth(month, n);
    setMonth(next);
    router.replace(`/attendance/register?section=${sectionId}&month=${next}`);
  };
  const sessionStart = activeSession?.startDate?.slice(0, 7) ?? "0000-00";
  const sessionEnd = activeSession?.endDate?.slice(0, 7) ?? "9999-99";

  const openCell = (e: React.MouseEvent, r: (typeof rows)[number], date: string, status: MarkStatus | null) => {
    if (!canWrite) return;
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const x = Math.max(260, Math.min(rect.left + rect.width / 2 - 146, window.innerWidth - 310));
    const y = rect.bottom + 300 > window.innerHeight ? rect.top - 290 : rect.bottom + 8;
    setPop({ studentId: r.studentId, name: r.name, roll: r.roll, date, status, x, y });
    setPick(status ?? "present");
    setReason("");
  };

  const saveChange = () => {
    if (!pop) return;
    if (pick === pop.status) return setPop(null);
    // A first mark isn't a correction, so it needs no reason.
    const needsReason = pop.status !== null && pop.date < today;
    if (needsReason && !reason.trim()) return toast.error(t.reasonNeeded);
    mark.mutate({ ...scopeArgs(), sectionId, date: pop.date, entries: [{ studentId: pop.studentId, status: pick, ...(reason.trim() ? { correctionReason: reason.trim() } : {}) }] });
  };

  const label = section?.label ?? "";
  const openStudent = useOpenStudent();
  const exportCsv = () => {
    const header = ["Roll", "Student", ...days.map((d) => String(d.d)), "P", "A", "Month %", "Session %"];
    const lines = rows.map((r) => [
      r.roll ?? "",
      r.name,
      ...days.map((d) => STATUSES.find((x) => x.key === marks.get(`${r.studentId}|${d.date}`))?.short ?? ""),
      String(r.p),
      String(r.a),
      r.monthPct === null ? "" : String(Math.round(r.monthPct)),
      r.sessionPct === null ? "" : String(r.sessionPct),
    ]);
    const blob = new Blob([toCsv(header, lines)], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = t.csvName(label, month);
    a.click();
    URL.revokeObjectURL(a.href);
  };
  const printRegister = () => {
    const school = schools.find((s) => s.id === schoolId)?.name ?? "";
    const head = days.map((d) => `<th class="${d.kind === "working" || d.kind === "exam_day" || d.kind === "half_day" ? "" : "off"}">${d.d}<br><small>${WD_EN[d.wd]}</small></th>`).join("");
    const body = rows
      .map(
        (r) =>
          `<tr><td class="n">${escapeHtml(r.roll ?? "")}</td><td class="nm">${escapeHtml(r.name)}</td>${days
            .map((d) => {
              const st = marks.get(`${r.studentId}|${d.date}`);
              const sh = st ? STATUSES.find((x) => x.key === st)!.short : "";
              return `<td class="${st ?? ""}${d.kind === "holiday" || d.kind === "weekend" ? " off" : ""}">${st === "present" ? "·" : sh}</td>`;
            })
            .join("")}<td class="t">${r.p}</td><td class="t">${r.a}</td><td class="t">${r.monthPct === null ? "" : Math.round(r.monthPct) + "%"}</td></tr>`,
      )
      .join("");
    const html = `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(label)} · ${MONTH_EN.format(new Date(`${from}T00:00:00Z`))}</title><style>
@page{size:A4 landscape;margin:10mm}body{font-family:system-ui,sans-serif;font-size:10px;color:#101828}h1{font-size:15px;margin:0}p{margin:2px 0 10px;color:#5D6674}
table{border-collapse:collapse;width:100%}th,td{border:1px solid #D0D5DD;padding:2px;text-align:center}th{font-size:9px}td.nm{text-align:left;white-space:nowrap;padding:2px 6px}td.n{width:22px}
.off{background:#F2F4F7}td.absent{color:#B42318;font-weight:700}td.late{color:#B54708;font-weight:700}td.present{color:#3BA672}td.t{font-weight:600}
</style></head><body><h1>${escapeHtml(label)} · ${MONTH_EN.format(new Date(`${from}T00:00:00Z`))}</h1><p>${escapeHtml(school)} · ${escapeHtml(activeSession?.name ?? "")}</p>
<table><thead><tr><th>#</th><th>Student</th>${head}<th>P</th><th>A</th><th>%</th></tr></thead><tbody>${body}</tbody></table></body></html>`;
    printHtml(html, () => toast.error(attendanceCopy.today.printBlocked));
  };

  if (!has("attendance:read")) return <p className="p-8 text-muted-foreground">{attendanceCopy.noAccess}</p>;

  const isSchool = (k: string) => k === "working" || k === "half_day" || k === "exam_day";
  const onBooks = (r: { enrolledOn?: string | null; leftOn?: string | null }, date: string) =>
    (!r.enrolledOn || r.enrolledOn <= date || (firstDay !== null && date < firstDay)) && (!r.leftOn || r.leftOn > date);
  const colBg = (k: string) =>
    k === "weekend" ? "bg-[#FAFAFB]" : k === "holiday" ? "bg-[repeating-linear-gradient(135deg,#FAFAFB_0_5px,#F2F4F7_5px_10px)]" : k === "exam_day" ? "bg-[#F6F5FE]" : "";
  const dayTitle = (d: (typeof days)[number]) =>
    d.kind === "holiday" ? t.holidayTitle(d.reason) : d.kind === "weekend" ? t.weekOff : d.kind === "exam_day" ? t.examDay : d.kind === "half_day" ? t.halfDay : dayLong(d.date);
  const sticky = "sticky z-[2] bg-card";
  const sums = [
    { key: "p", label: t.p, right: 156, w: 40 },
    { key: "a", label: t.a, right: 116, w: 40 },
    { key: "m", label: t.month, right: 62, w: 54 },
    { key: "s", label: t.session, right: 0, w: 62 },
  ];

  return (
    <div className="pb-16">
      <div className="mt-2.5 mb-[22px] flex items-end gap-4">
        <div>
          <h1 className="font-heading text-[32px] leading-[1.1] font-semibold tracking-[-0.01em]">{t.title}</h1>
          <p className="mt-1.5 text-[14.5px] text-muted-foreground">{t.subtitle}</p>
        </div>
        <div className="ml-auto flex gap-2">
          {canWrite ? (
            <Link href={`/attendance/register/import?section=${sectionId}&month=${month}`} className={btn.sec}>
              <ScanTextIcon />
              {attendanceCopy.importReg.entry}
            </Link>
          ) : null}
          <button type="button" className={btn.sec} onClick={exportCsv} disabled={!rows.length}><DownloadIcon />{t.export}</button>
          <button type="button" className={btn.sec} onClick={printRegister} disabled={!rows.length}><PrinterIcon />{t.print}</button>
        </div>
      </div>

      <div className="mb-3.5 flex items-center gap-2">
        <SectionPicker options={options} value={sectionId} onPick={setSectionAndUrl} placeholder={t.pickSection} />
        <div className="ml-1.5 inline-flex h-[38px] items-center rounded-[10px] bg-card shadow-[inset_0_0_0_1px_var(--line-strong)]">
          <button type="button" aria-label={t.prevMonth} disabled={month <= sessionStart} onClick={() => go(-1)} className="grid h-[38px] w-[34px] place-items-center text-muted-foreground hover:text-foreground disabled:opacity-35"><ChevronLeftIcon className="size-4" /></button>
          <span className="min-w-[140px] px-1.5 text-center font-semibold">{MONTH.format(new Date(`${from}T00:00:00Z`))}</span>
          <button type="button" aria-label={t.nextMonth} disabled={month >= sessionEnd} onClick={() => go(1)} className="grid h-[38px] w-[34px] place-items-center text-muted-foreground hover:text-foreground disabled:opacity-35"><ChevronRightIcon className="size-4" /></button>
        </div>
        <div className="ml-auto">
          <Seg label={t.sortLabel} value={sort} onChange={setSort} options={[{ value: "roll", label: t.sortRoll }, { value: "low", label: t.sortLow }]} />
        </div>
      </div>

      {!sectionId ? (
        <Card className="px-5 py-10 text-center text-muted-foreground">{t.pickFirst}</Card>
      ) : (
        <Card className="overflow-hidden">
          <div className="max-h-[calc(100vh-250px)] overflow-auto">
            {rosterQuery.isLoading || history.isLoading ? (
              <div className="grid gap-2 p-4">{[0, 1, 2, 3, 4, 5].map((i) => <Skeleton key={i} className="h-8 w-full" />)}</div>
            ) : readFailed(rosterQuery, history) ? (
              <LoadFailed of={[rosterQuery, history]} />
            ) : rows.length === 0 ? (
              <p className="p-10 text-center text-muted-foreground">{t.noStudents}</p>
            ) : (
              <>
              {started && canWrite && marks.size === 0 && days.some((d) => isSchool(d.kind) && d.date <= today) ? (
                <div className="sticky left-0 flex flex-wrap items-center gap-3 border-b bg-sunk px-4 py-3 text-[13px]">
                  <span className="text-ink-2">{firstDay && to < firstDay ? attendanceCopy.importReg.emptyMonthBefore(dayLong(firstDay)) : attendanceCopy.importReg.emptyMonth}</span>
                  <Link href={`/attendance/register/import?section=${sectionId}&month=${month}`} className={cn(btn.pri, "h-8 text-[12.5px]")}>
                    <ScanTextIcon />
                    {attendanceCopy.importReg.emptyMonthAction}
                  </Link>
                  {firstDay && from < firstDay ? (
                    <Link href={`/attendance/register/totals?section=${sectionId}`} className={cn(btn.secSm)}>
                      {attendanceCopy.totals.instead}
                    </Link>
                  ) : null}
                </div>
              ) : null}
              <table className="border-separate border-spacing-0 text-[12.5px]">
                <thead>
                  <tr>
                    <th className={cn(sticky, "top-0 left-0 z-[4] h-[46px] min-w-[210px] border-b px-3.5 text-left text-[11px] font-semibold text-muted-foreground shadow-[inset_-1px_0_0_var(--border)]")}>{t.student}</th>
                    {days.map((d) => (
                      <th key={d.date} title={dayTitle(d)} className={cn("sticky top-0 z-[3] h-[46px] w-7 min-w-7 border-b bg-card p-0 text-center text-[11px] leading-[1.15] font-semibold text-muted-foreground", colBg(d.kind))}>
                        <span className={cn("inline-block rounded-lg px-1 py-[3px]", d.date === today && "bg-foreground text-white")}>
                          <b className={cn("block text-[12.5px]", d.date === today ? "text-white" : isSchool(d.kind) ? "text-foreground" : "text-faint")}>{d.d}</b>
                          {WD[d.wd]}
                        </span>
                      </th>
                    ))}
                    {sums.map((c) => (
                      <th key={c.key} className={cn(sticky, "top-0 z-[4] border-b px-1.5 text-center text-[11px] font-semibold text-muted-foreground", c.key === "p" && "shadow-[inset_1px_0_0_var(--line-strong)]")} style={{ right: c.right, width: c.w, minWidth: c.w }}>
                        {c.label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.studentId} className="group">
                      <td className={cn(sticky, "left-0 border-b px-3.5 py-1.5 shadow-[inset_-1px_0_0_var(--border)] group-hover:bg-sunk")}>
                        <div className="flex items-center gap-2.5 whitespace-nowrap">
                          <span className="inline-block w-[22px] font-medium text-muted-foreground">{r.roll ?? "–"}</span>
                          <button type="button" onClick={() => openStudent({ studentId: r.studentId, name: r.name, sectionId, sectionLabel: label })} className="text-left text-[13px] font-semibold hover:text-primary-strong hover:underline">{r.name}</button>
                        </div>
                      </td>
                      {days.map((d) => {
                        const st = marks.get(`${r.studentId}|${d.date}`);
                        const src = sources.get(`${r.studentId}|${d.date}`);
                        const open = !st && canWrite && isSchool(d.kind) && d.date <= today && onBooks(r, d.date);
                        return (
                          <td key={d.date} className={cn("h-10 w-7 min-w-7 border-b p-0 text-center", colBg(d.kind), d.date === today && "shadow-[inset_1.5px_0_0_var(--foreground),inset_-1.5px_0_0_var(--foreground)]")}>
                            {st ? (
                              <button
                                type="button"
                                title={`${dayLong(d.date)} · ${STATUSES.find((x) => x.key === st)?.label}${src === "totals" ? ` · ${t.fromTotals}` : src === "register" ? ` · ${t.fromRegister}` : ""}`}
                                onClick={(e) => openCell(e, r, d.date, st)}
                                className={cn(
                                  "relative inline-grid size-6 place-items-center rounded-[7px] text-[11px] font-bold hover:shadow-[0_0_0_1.5px_var(--foreground)]",
                                  CELL[st],
                                  src === "totals" && "opacity-60 outline-[1.5px] outline-offset-[-1.5px] outline-[#98A2B3] outline-dashed",
                                  !canWrite && "cursor-default hover:shadow-none",
                                )}
                              >
                                {st === "present" ? <span className="size-1.5 rounded-full bg-present opacity-75" /> : STATUSES.find((x) => x.key === st)?.short}
                              </button>
                            ) : open ? (
                              <button
                                type="button"
                                title={t.markTitle(dayLong(d.date))}
                                aria-label={t.markAria(r.name, dayLong(d.date))}
                                onClick={(e) => openCell(e, r, d.date, null)}
                                className="inline-grid size-6 place-items-center rounded-[7px] text-faint opacity-0 shadow-[inset_0_0_0_1.5px_var(--line-strong)] transition-opacity group-hover:opacity-40 hover:!opacity-100 hover:text-foreground focus-visible:opacity-100"
                              >
                                <PlusIcon className="size-3" aria-hidden />
                              </button>
                            ) : null}
                          </td>
                        );
                      })}
                      {sums.map((c) => {
                        const v =
                          c.key === "p" ? (r.n ? r.p : "–")
                          : c.key === "a" ? (r.n ? r.a : "–")
                          : c.key === "m" ? (r.monthPct === null ? "–" : `${Math.round(r.monthPct)}%`)
                          : r.sessionPct === null ? "–" : `${r.sessionPct}%`;
                        const low = (c.key === "m" && r.monthPct !== null && r.monthPct < 75) || (c.key === "s" && r.sessionPct !== null && r.sessionPct < 75);
                        return (
                          <td key={c.key} className={cn(sticky, "border-b px-1.5 text-center font-semibold whitespace-nowrap group-hover:bg-sunk", c.key === "p" && "shadow-[inset_1px_0_0_var(--line-strong)]", (low || (c.key === "a" && r.a > 0)) && "text-danger")} style={{ right: c.right, width: c.w, minWidth: c.w }}>
                            {v}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <td className="sticky bottom-0 left-0 z-[3] h-9 border-t bg-sunk px-3.5 text-[11.5px] font-semibold text-muted-foreground">{t.presentRow}</td>
                    {days.map((d) => {
                      let n = 0;
                      let any = false;
                      for (const r of rows) {
                        const st = marks.get(`${r.studentId}|${d.date}`);
                        if (st) any = true;
                        if (st === "present" || (lateCounts && st === "late")) n++;
                      }
                      return <td key={d.date} className="sticky bottom-0 z-[2] border-t bg-sunk text-center text-[11.5px] font-semibold text-ink-2">{any ? n : ""}</td>;
                    })}
                    {sums.map((c) => <td key={c.key} className="sticky bottom-0 z-[3] border-t bg-sunk" style={{ right: c.right }} />)}
                  </tr>
                </tfoot>
              </table>
              </>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-4 border-t px-4 py-3 text-[12.5px] text-muted-foreground">
            {STATUSES.map((s) => (
              <span key={s.key} className="inline-flex items-center gap-[7px]">
                <i className={cn("inline-grid size-5 place-items-center rounded-md text-[10px] font-bold not-italic", CELL[s.key], s.key === "present" && "bg-transparent")}>
                  {s.key === "present" ? <span className="size-1.5 rounded-full bg-present opacity-75" /> : s.short}
                </i>
                {s.label}
              </span>
            ))}
            <span className="inline-flex items-center gap-[7px]"><i className="block size-5 rounded-md bg-[repeating-linear-gradient(135deg,#FAFAFB_0_5px,#E4E7EC_5px_10px)]" />{t.legendHoliday}</span>
            {anyFilled ? (
              <span className="inline-flex items-center gap-[7px]" title={t.fromTotalsHint}>
                <i className="inline-grid size-5 place-items-center rounded-md opacity-60 outline-[1.5px] outline-offset-[-1.5px] outline-[#98A2B3] outline-dashed"><span className="size-1.5 rounded-full bg-present opacity-75" /></i>
                {t.fromTotals}
              </span>
            ) : null}
            {anyRegister ? <span className="text-faint">{t.someFromRegister}</span> : null}
            <span className="ml-auto">{t.sessionNote}</span>
          </div>
        </Card>
      )}

      {pop ? (
        <>
          <button type="button" aria-label={t.cancel} className="fixed inset-0 z-[60] cursor-default" onClick={() => setPop(null)} />
          <div role="dialog" className="fixed z-[70] w-[292px] rounded-[14px] bg-popover p-3.5 shadow-pop" style={{ left: pop.x, top: pop.y }}>
            <h4 className="text-sm font-semibold">{t.correctTitle(pop.name, pop.roll)}</h4>
            {pop.status === null ? <span className="mt-1 inline-block rounded-md bg-neutral-tint px-1.5 py-0.5 text-[11px] font-semibold text-ink-2">{t.notMarkedYet}</span> : null}
            <div className="mt-0.5 text-[12.5px] text-muted-foreground">{dayLong(pop.date)}</div>
            <div className="mt-3 grid grid-cols-5 gap-1">
              {STATUSES.map((s) => (
                <button
                  key={s.key}
                  type="button"
                  onClick={() => setPick(s.key)}
                  className={cn(
                    "flex h-11 flex-col items-center justify-center gap-px rounded-[9px] text-xs leading-[1.1] font-semibold shadow-[inset_0_0_0_1px_var(--line-strong)]",
                    pick === s.key && "text-white shadow-none",
                  )}
                  style={pick === s.key ? { background: s.color, color: s.key === "late" ? "#4a2a00" : undefined } : undefined}
                >
                  {s.short}
                  <small className="text-[10px] font-medium opacity-80">{s.key === "on_leave" ? attendanceCopy.status.leaveShort : s.label}</small>
                </button>
              ))}
            </div>
            {pop.status !== null && pop.date < today ? (
              <textarea autoFocus value={reason} onChange={(e) => setReason(e.target.value)} placeholder={t.reasonPlaceholder} maxLength={500} className="mt-2.5 h-[58px] w-full resize-none rounded-[9px] border border-line-strong px-2.5 py-2 text-[13px] outline-none focus:border-primary focus:ring-[3px] focus:ring-primary/15" />
            ) : (
              <p className="mt-2.5 text-xs text-muted-foreground">{pop.status === null ? t.firstMarkNote : t.sameDayNote}</p>
            )}
            <div className="mt-3 flex justify-end gap-1.5">
              <button type="button" className={btn.ghostSm} onClick={() => setPop(null)}>{t.cancel}</button>
              <button type="button" className={cn(btn.pri, "h-[30px] rounded-lg px-2.5 text-[12.5px]")} disabled={mark.isPending} onClick={saveChange}>{pop.status === null ? t.saveMark : t.saveChange}</button>
            </div>
          </div>
        </>
      ) : null}
      {sectionId && started && !history.isLoading && rows.length > 0 && days.some((d) => d.date === today && isSchool(d.kind)) && !rows.some((r) => marks.has(`${r.studentId}|${today}`)) ? (
        <p className="mt-3 text-[13px] text-muted-foreground">
          {t.notMarkedDay} · <Link className={btn.link} href={`/attendance/mark?section=${sectionId}&date=${today}`}>{t.markDay}</Link>
        </p>
      ) : null}
    </div>
  );
}
