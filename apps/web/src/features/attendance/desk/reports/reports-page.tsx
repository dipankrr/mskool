"use client";

import { DownloadIcon, PrinterIcon } from "lucide-react";
import Link from "@/components/link";
import { useMemo, useState } from "react";
import { toast } from "sonner";

import { Card, Seg, Skeleton, Tabs, btn, td, th } from "@/features/fees/desk/ui";
import { printHtml, toCsv } from "@/features/fees/desk/format";
import { isLowAttendance } from "@repo/contracts/parent-messages";

import { WhatsAppButton, WhatsAppIcon, WhatsAppQueue, useParentMessages } from "@/components/whatsapp";
import { LoadFailed, readFailed } from "@/components/load-failed";
import { useActiveContext } from "@/features/session/active-context";
import { intlLocale, monthStyle } from "@/lib/i18n";
import { todayIso } from "@/lib/format";
import { trpc } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";

import { attendanceCopy, attendancePrintCopy } from "../copy";
import { dayListHtml } from "../print";
import { useSectionOptions } from "../section-picker";
import { Avatar, STATUSES, addDaysIso, dayWeekShort, sectionLabel, type DayListRow } from "../shared";
import { useOpenStudent } from "../student-sheet";

const t = attendanceCopy.reports;
type Tab = "low" | "monthly" | "daily";
const MONTH_SHORT = new Intl.DateTimeFormat(intlLocale, { month: monthStyle, timeZone: "UTC" });

function download(name: string, text: string) {
  const blob = new Blob([text], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  URL.revokeObjectURL(a.href);
}

const heat = (v: number) =>
  v >= 92 ? "bg-[#CFEBDC] text-primary-strong" : v >= 85 ? "bg-[#E6F4EC] text-[#1E7A4D]" : v >= 75 ? "bg-[#FDF0D5] text-[#93400A]" : "bg-[#FDE4E1] text-[#A1261B]";

/**
 * REPORTS — who is falling behind, how each section does month by month, and
 * who was away on which days. Mockup: attendance-desk.html#reports.
 */
export function ReportsPage() {
  const { activeSession, has } = useActiveContext();
  const [tab, setTab] = useState<Tab>("low");
  if (!has("attendance:read")) return <p className="p-8 text-muted-foreground">{attendanceCopy.noAccess}</p>;
  return (
    <div className="pb-16">
      <div className="mt-2.5 mb-4 flex items-end gap-4">
        <div>
          <h1 className="font-heading text-[32px] leading-[1.1] font-semibold tracking-[-0.01em]">{t.title}</h1>
          <p className="mt-1.5 text-[14.5px] text-muted-foreground">{t.subtitle(activeSession?.name ?? "")}</p>
        </div>
      </div>
      <Tabs
        className="mb-4 px-0"
        value={tab}
        onChange={setTab}
        tabs={[
          { value: "low", label: t.tabLow },
          { value: "monthly", label: t.tabMonthly },
          { value: "daily", label: t.tabDaily },
        ]}
      />
      {tab === "low" ? <LowTab /> : tab === "monthly" ? <MonthlyTab /> : <DailyTab />}
    </div>
  );
}

function LowTab() {
  const { scopeArgs, activeSession, has } = useActiveContext();
  const [below, setBelow] = useState<"75" | "80" | "85">("75");
  const pct = Number(below);
  const list = trpc.student.roster.useQuery(
    { ...scopeArgs(), academicYearId: activeSession?.id ?? "", view: "current", sort: "class", attendanceBelow: pct, limit: 100 },
    { enabled: Boolean(activeSession?.id) && has("student:read"), staleTime: 60_000 },
  );
  const openStudent = useOpenStudent();
  const { m, school } = useParentMessages();
  const [queue, setQueue] = useState(false);
  const rows = useMemo(() => [...(list.data?.rows ?? [])].sort((a, b) => (a.attendancePercent ?? 101) - (b.attendancePercent ?? 101)), [list.data]);
  if (!has("student:read")) return <Card className="p-8 text-center text-muted-foreground">{t.needsStudentRead}</Card>;
  const name = (r: (typeof rows)[number]) => [r.firstName, r.middleName, r.lastName].filter(Boolean).join(" ");
  const textOf = (r: (typeof rows)[number]) =>
    isLowAttendance(r.attendanceDays, pct)
      ? m?.lowAttendance({ parent: r.guardian?.name, child: name(r), school, ...r.attendanceDays })
      : m?.hello({ parent: r.guardian?.name, child: name(r), school });
  // Session % also counts days nobody marked; only a child who truly stayed away is told so.
  const low = rows.filter((r) => isLowAttendance(r.attendanceDays, pct));
  const exportCsv = () =>
    download(
      t.csvLow,
      toCsv(
        ["Student", "Admission no.", "Class", "Roll", "Session %"],
        rows.map((r) => [name(r), r.admissionNumber, r.className && r.sectionName ? sectionLabel(r.className, r.sectionName) : "", r.rollNumber ?? "", r.attendancePercent === null ? "" : String(r.attendancePercent)]),
      ),
    );
  return (
    <>
      <div className="mb-3.5 flex items-center gap-2">
        <span className="text-[13px] font-semibold text-muted-foreground">{t.thresholdLabel}</span>
        <Seg label={t.thresholdLabel} value={below} onChange={setBelow} options={[{ value: "75", label: "75%" }, { value: "80", label: "80%" }, { value: "85", label: "85%" }]} />
        <div className="ml-auto flex gap-2">
          <button type="button" className={btn.sec} onClick={() => setQueue(true)} disabled={!low.some((r) => r.guardian?.whatsapp)} title={rows.length && !low.some((r) => r.guardian?.whatsapp) ? t.noneToTell : undefined}><WhatsAppIcon />{attendanceCopy.today.messageAll}</button>
          <button type="button" className={btn.sec} onClick={exportCsv} disabled={!rows.length}><DownloadIcon />{t.export}</button>
        </div>
      </div>
      <Card className="overflow-hidden">
        <table className="w-full border-separate border-spacing-0">
          <thead>
            <tr>
              <th className={th}>{t.student}</th>
              <th className={th}>{t.class}</th>
              <th className={th}>{t.sessionPct}</th>
              <th className={th}>{t.guardian}</th>
              <th className={th} />
            </tr>
          </thead>
          <tbody>
            {list.isLoading ? (
              <tr><td className={td} colSpan={5}><Skeleton className="h-6 w-full" /></td></tr>
            ) : readFailed(list) ? (
              <tr><td className={td} colSpan={5}><LoadFailed of={[list]} className="px-0 py-1" /></td></tr>
            ) : rows.length === 0 ? (
              <tr><td className={cn(td, "py-10 text-center text-muted-foreground")} colSpan={5}>{t.noneLow(pct)}</td></tr>
            ) : (
              rows.map((r) => {
                const p = r.attendancePercent ?? 0;
                return (
                  <tr key={r.id} className="group hover:[&>td]:bg-sunk">
                    <td className={td}>
                      <div className="flex items-center gap-2.5">
                        <Avatar name={name(r)} seed={r.id} size={34} />
                        <div>
                          {r.sectionId ? (
                            <button type="button" onClick={() => openStudent({ studentId: r.id, name: name(r), sectionId: r.sectionId!, sectionLabel: r.className && r.sectionName ? sectionLabel(r.className, r.sectionName) : "" })} className="block text-left font-semibold hover:text-primary-strong hover:underline">{name(r)}</button>
                          ) : (
                            <Link href={`/students/${r.id}`} className="block font-semibold hover:underline">{name(r)}</Link>
                          )}
                          <span className="text-[12.5px] text-muted-foreground">{r.rollNumber ? attendanceCopy.today.roll(r.rollNumber) : r.admissionNumber}</span>
                        </div>
                      </div>
                    </td>
                    <td className={cn(td, "font-semibold")}>{r.className && r.sectionName ? sectionLabel(r.className, r.sectionName) : "–"}</td>
                    <td className={td}>
                      <div className="flex items-center gap-2">
                        <div className="h-[5px] w-[70px] overflow-hidden rounded-full bg-neutral-tint"><i className="block h-full" style={{ width: `${p}%`, background: p < 70 ? "var(--absent)" : "var(--late)" }} /></div>
                        <b className="font-semibold text-danger">{r.attendancePercent === null ? "–" : `${p}%`}</b>
                      </div>
                    </td>
                    <td className={td}>
                      {r.guardian ? (
                        <div><b className="block font-medium">{r.guardian.name}</b><span className="text-[12.5px] text-muted-foreground">{r.guardian.relation ?? ""}</span></div>
                      ) : <span className="text-faint">–</span>}
                    </td>
                    <td className={cn(td, "text-right whitespace-nowrap")}>
                      <WhatsAppButton digits={r.guardian?.whatsapp} name={r.guardian?.name} text={textOf(r)} className="align-middle" />
                      <Link href={`/attendance/register?section=${r.sectionId}`} className={cn(btn.ghostSm, "opacity-0 group-hover:opacity-100")}>{t.register}</Link>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
        <div className="flex items-center gap-2.5 border-t px-4 py-[11px] text-[13px] text-muted-foreground">
          <span>{list.data ? t.lowCount(rows.length, pct) : null}</span>
          <span className="ml-auto text-faint">{t.lowNote}</span>
        </div>
      </Card>
      <WhatsAppQueue
        open={queue}
        onOpenChange={setQueue}
        items={low.map((r) => ({ key: r.id, student: name(r), parent: r.guardian?.name ?? "", digits: r.guardian?.whatsapp ?? null, text: textOf(r) }))}
      />
    </>
  );
}

function MonthlyTab() {
  const { scopeArgs, activeSession } = useActiveContext();
  const { options } = useSectionOptions();
  const today = todayIso();
  const data = trpc.attendance.monthly.useQuery({ ...scopeArgs(), academicYearId: activeSession?.id ?? "" }, { enabled: Boolean(activeSession?.id), staleTime: 5 * 60_000 });
  const months = useMemo(() => {
    const list: string[] = [];
    const start = activeSession?.startDate?.slice(0, 7);
    if (!start) return list;
    for (let m = start; m <= today.slice(0, 7) && list.length < 12; ) {
      list.push(m);
      const [y, mm] = m.split("-").map(Number);
      m = new Date(Date.UTC(y!, mm!, 1)).toISOString().slice(0, 7);
    }
    return list;
  }, [activeSession?.startDate, today]);
  const cell = useMemo(() => {
    const map = new Map<string, { w: number; a: number; low: number }>();
    for (const r of data.data ?? []) map.set(`${r.sectionId}|${r.year}-${String(r.month).padStart(2, "0")}`, { w: r.marked, a: r.attended, low: r.below75 });
    return map;
  }, [data.data]);
  if (data.isLoading) return <Card className="p-5"><Skeleton className="h-40 w-full" /></Card>;
  if (!data.data?.length) return <Card className="p-10 text-center text-muted-foreground">{t.noMonthly}</Card>;
  const last = months[months.length - 1];
  return (
    <>
      <div className="mb-3.5 flex justify-end gap-3.5 text-[12.5px] text-muted-foreground">
        {["bg-[#CFEBDC]", "bg-[#E6F4EC]", "bg-[#FDF0D5]", "bg-[#FDE4E1]"].map((c, i) => (
          <span key={c} className="inline-flex items-center gap-1.5"><i className={cn("block size-2 rounded-[3px]", c)} />{t.legend[i]}</span>
        ))}
      </div>
      <Card className="overflow-auto">
        <table className="w-full border-separate border-spacing-0">
          <thead>
            <tr>
              <th className={th}>{t.section}</th>
              {months.map((m) => <th key={m} className={cn(th, "text-center")}>{MONTH_SHORT.format(new Date(`${m}-01T00:00:00Z`))}</th>)}
              <th className={cn(th, "text-center shadow-[inset_1px_0_0_var(--line-strong)]")}>{t.sessionCol}</th>
              <th className={cn(th, "text-right")}>{t.below75}</th>
            </tr>
          </thead>
          <tbody>
            {options.map((o) => {
              let w = 0;
              let a = 0;
              return (
                <tr key={o.id} className="hover:[&>td]:bg-sunk">
                  <td className={cn(td, "font-semibold")}>{o.label}</td>
                  {months.map((m) => {
                    const c = cell.get(`${o.id}|${m}`);
                    if (!c || c.w === 0) return <td key={m} className={cn(td, "px-1 text-center text-faint")}>–</td>;
                    w += c.w;
                    a += c.a;
                    const v = (c.a / c.w) * 100;
                    return (
                      <td key={m} className={cn(td, "px-1 text-center")}>
                        <span className={cn("block rounded-[7px] text-xs leading-[30px] font-semibold", heat(v))}>{Math.round(v)}</span>
                      </td>
                    );
                  })}
                  <td className={cn(td, "px-1 text-center shadow-[inset_1px_0_0_var(--line-strong)]")}>
                    <span className="block rounded-[7px] bg-sunk text-xs leading-[30px] font-semibold">{w ? ((a / w) * 100).toFixed(1) : "–"}</span>
                  </td>
                  <td className={cn(td, "text-right font-semibold", (cell.get(`${o.id}|${last}`)?.low ?? 0) > 0 ? "text-danger" : "text-faint")}>
                    {cell.get(`${o.id}|${last}`)?.low || "–"}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </Card>
    </>
  );
}

function DailyTab() {
  const { scopeArgs, activeSession, schoolId, schools } = useActiveContext();
  const today = todayIso();
  const [from, setFrom] = useState(addDaysIso(today, -6));
  const [to, setTo] = useState(today);
  const span = (Date.parse(to) - Date.parse(from)) / 86_400_000;
  const valid = from <= to && span < 31;
  const data = trpc.attendance.dayList.useQuery(
    { ...scopeArgs(), academicYearId: activeSession?.id ?? "", from, to, awayOnly: true },
    { enabled: Boolean(activeSession?.id) && valid, staleTime: 60_000 },
  );
  const byDate = useMemo(() => {
    const map = new Map<string, DayListRow[]>();
    for (const r of data.data ?? []) map.set(r.date, [...(map.get(r.date) ?? []), r]);
    return [...map.entries()].sort((a, b) => b[0].localeCompare(a[0]));
  }, [data.data]);
  const label = (k: string) => STATUSES.find((s) => s.key === k)?.label ?? k;
  // Exported files stay English, like the printed lists.
  const csvMark = (k: string) => ({ present: attendancePrintCopy.status.present, late: attendancePrintCopy.status.late, absent: attendancePrintCopy.status.absent, on_leave: attendancePrintCopy.status.onLeave, half_day: attendancePrintCopy.status.halfDay })[k] ?? k;
  const exportCsv = () =>
    download(
      t.csvDaily(from, to),
      toCsv(["Date", "Section", "Roll", "Student", "Admission no.", "Mark", "Days running"], (data.data ?? []).map((r) => [r.date, sectionLabel(r.className, r.sectionName), r.rollNumber ?? "", r.name, r.admissionNumber, csvMark(r.status), r.absentRun ? String(r.absentRun) : ""])),
    );
  const print = () => {
    const school = schools.find((s) => s.id === schoolId)?.name ?? "";
    const pages = byDate.map(([date, rows]) => dayListHtml({ rows, full: false, school, date, session: activeSession?.name ?? "" }));
    // One window: the day lists one after another.
    const html = pages.length ? pages[0]!.replace("</body></html>", pages.slice(1).map((p) => `<div style="break-before:page"></div>${p.slice(p.indexOf("<header>"), p.indexOf("</body>"))}`).join("") + "</body></html>") : "";
    if (html) printHtml(html, () => toast.error(attendanceCopy.today.printBlocked));
  };
  const field = "h-[38px] rounded-[10px] border border-line-strong bg-card px-3 font-semibold outline-none focus:border-primary focus:ring-[3px] focus:ring-primary/15";
  return (
    <>
      <div className="mb-3.5 flex items-center gap-2">
        <label className="flex items-center gap-2 text-[13px] font-semibold text-muted-foreground">{t.from}<input type="date" className={field} value={from} max={today} onChange={(e) => e.target.value && setFrom(e.target.value)} /></label>
        <label className="flex items-center gap-2 text-[13px] font-semibold text-muted-foreground">{t.to}<input type="date" className={field} value={to} max={today} onChange={(e) => e.target.value && setTo(e.target.value)} /></label>
        {!valid ? <span className="text-[13px] font-semibold text-danger">{t.rangeTooLong}</span> : null}
        <div className="ml-auto flex gap-2">
          <button type="button" className={btn.sec} onClick={exportCsv} disabled={!data.data?.length}><DownloadIcon />{t.export}</button>
          <button type="button" className={btn.sec} onClick={print} disabled={!data.data?.length}><PrinterIcon />{t.print}</button>
        </div>
      </div>
      {data.isLoading ? (
        <Card className="p-5"><Skeleton className="h-40 w-full" /></Card>
      ) : byDate.length === 0 ? (
        <Card className="p-10 text-center text-muted-foreground">{t.noAbsentees}</Card>
      ) : (
        <div className="grid gap-4">
          {byDate.map(([date, rows]) => (
            <Card key={date} className="overflow-hidden">
              <div className="flex items-center gap-2 px-[18px] pt-4 pb-3">
                <h3 className="text-sm font-semibold">{dayWeekShort(date)}</h3>
                <span className="text-[12.5px] text-muted-foreground">· {t.dayTotal(rows.length)}</span>
              </div>
              <table className="w-full border-separate border-spacing-0">
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.studentId} className="hover:[&>td]:bg-sunk">
                      <td className={cn(td, "w-[110px] font-semibold")}>{sectionLabel(r.className, r.sectionName)}</td>
                      <td className={cn(td, "w-[60px] text-muted-foreground")}>{r.rollNumber ?? "–"}</td>
                      <td className={td}>{r.name}</td>
                      <td className={cn(td, "font-semibold", r.status === "absent" ? "text-danger" : r.status === "late" ? "text-caution" : "text-neutral")}>{label(r.status)}</td>
                      <td className={cn(td, "text-right text-[12.5px] text-muted-foreground")}>{r.absentRun && r.absentRun > 1 ? t.run(r.absentRun) : ""}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
          ))}
        </div>
      )}
    </>
  );
}
