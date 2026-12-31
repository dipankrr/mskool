"use client";

import { AlertTriangleIcon, PencilIcon, PrinterIcon, XIcon } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import { Card, CardHead, Skeleton, btn } from "@/features/fees/desk/ui";
import { printHtml } from "@/features/fees/desk/format";
import { useActiveContext } from "@/features/session/active-context";
import { intlLocale } from "@/lib/i18n";
import { errorMessage } from "@/lib/errors";
import { todayIso } from "@/lib/format";
import { trpc } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";

import { attendanceCopy } from "../copy";
import { addDaysIso, dayShort, dayWeekShort, escapeHtml } from "../shared";
import { LoadFailed, readFailed } from "@/components/load-failed";

const t = attendanceCopy.calendar;
type Kind = "working" | "half_day" | "exam_day" | "holiday" | "weekend";
type WeekDay = "working" | "half_day" | "weekend";
const MONTH = new Intl.DateTimeFormat(intlLocale, { month: "long", year: "numeric", timeZone: "UTC" });

const CELL: Record<Kind, string> = {
  working: "bg-[#F0F8F3] text-ink-2",
  half_day: "bg-[#FDF0D5] text-[#93400A]",
  exam_day: "bg-[#E4E2FC] font-semibold text-[#3730A3]",
  holiday: "bg-[#FDE4E1] font-semibold text-[#A1261B]",
  weekend: "bg-transparent text-faint",
};
const SWATCH: Record<Kind, string> = { holiday: "#F7A399", exam_day: "#A5A0F5", half_day: "#F5C977", working: "#8FD1AD", weekend: "#E4E7EC" };
const WEEK_TONE: Record<WeekDay, string> = { working: "bg-[#F0F8F3] text-primary-strong", half_day: "bg-[#FDF0D5] text-[#93400A]", weekend: "bg-sunk text-faint" };
const NEXT_WEEKDAY: Record<WeekDay, WeekDay> = { working: "half_day", half_day: "weekend", weekend: "working" };
const isSchool = (k: string) => k === "working" || k === "half_day" || k === "exam_day";

/**
 * SCHOOL CALENDAR — the whole session on one page (ADR-069). Click days (Shift
 * for a range) and say what they become; a day already marked keeps its marks
 * but stops counting once it is a holiday. A session with no calendar gets the
 * guided set-up first. Mockup: attendance-desk.html#calendar.
 */
export function CalendarPage() {
  const { scopeArgs, activeSession, has } = useActiveContext();
  const utils = trpc.useUtils();
  const yearId = activeSession?.id ?? "";
  const today = todayIso();
  const canWrite = has("attendance:update");
  const enabled = Boolean(yearId) && has("attendance:read");
  const overview = trpc.attendance.calendar.overview.useQuery({ ...scopeArgs(), academicYearId: yearId }, { enabled });
  const list = trpc.attendance.calendar.list.useQuery({ ...scopeArgs(), academicYearId: yearId }, { enabled });
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [last, setLast] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [patternOpen, setPatternOpen] = useState(false);

  const days = useMemo(() => new Map((list.data ?? []).map((d) => [d.date, d])), [list.data]);
  const selDates = useMemo(() => [...sel].sort(), [sel]);
  const pastSel = selDates.filter((d) => d <= today && isSchool(days.get(d)?.dayType ?? ""));
  const usage = trpc.attendance.calendar.usage.useQuery({ ...scopeArgs(), academicYearId: yearId, dates: pastSel }, { enabled: enabled && pastSel.length > 0 });
  const markedDates = new Set((usage.data ?? []).map((u) => u.date));

  const refresh = () => Promise.all([utils.attendance.calendar.invalidate(), utils.home.attendanceToday.invalidate()]);
  const setDays = trpc.attendance.calendar.setDays.useMutation({
    onSuccess: async (r) => {
      toast.success(t.saved(r.set));
      setSel(new Set());
      setReason("");
      await refresh();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const fill = trpc.attendance.calendar.fillGaps.useMutation({
    onSuccess: async (r) => {
      toast.success(t.filled(r.generated));
      await refresh();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const months = useMemo(() => {
    const out: string[] = [];
    const start = overview.data?.startDate;
    const end = overview.data?.endDate;
    if (!start || !end) return out;
    for (let m = start.slice(0, 7); m <= end.slice(0, 7) && out.length < 14; ) {
      out.push(m);
      const [y, mm] = m.split("-").map(Number);
      m = new Date(Date.UTC(y!, mm!, 1)).toISOString().slice(0, 7);
    }
    return out;
  }, [overview.data]);

  const runs = useMemo(() => {
    const out: { kind: Kind; reason: string | null; from: string; to: string }[] = [];
    let cur: (typeof out)[number] | null = null;
    for (const d of list.data ?? []) {
      if ((d.dayType === "holiday" || d.dayType === "exam_day") && (d.reason || d.dayType === "exam_day")) {
        if (cur && cur.kind === d.dayType && cur.reason === d.reason && addDaysIso(cur.to, 1) === d.date) cur.to = d.date;
        else {
          cur = { kind: d.dayType as Kind, reason: d.reason, from: d.date, to: d.date };
          out.push(cur);
        }
      } else if (d.dayType !== "weekend" || !cur || cur.kind !== "holiday") {
        cur = null;
      }
    }
    return out;
  }, [list.data]);

  const doneDays = (list.data ?? []).filter((d) => d.date <= today && isSchool(d.dayType)).length;

  const click = (e: React.MouseEvent, date: string) => {
    if (!canWrite) return;
    setSel((prev) => {
      const next = new Set(prev);
      if (e.shiftKey && last) {
        const [a, b] = [last, date].sort();
        for (let d = a!; d <= b!; d = addDaysIso(d, 1)) if (days.has(d)) next.add(d);
      } else if (next.has(date)) next.delete(date);
      else next.add(date);
      return next;
    });
    setLast(date);
  };

  const apply = (kind: Kind) =>
    setDays.mutate({ ...scopeArgs(), data: { academicYearId: yearId, dates: selDates, dayType: kind, ...(reason.trim() && kind !== "working" && kind !== "weekend" ? { reason: reason.trim() } : {}) } });

  const print = () => {
    const blocks = months
      .map((m) => {
        const first = `${m}-01`;
        const lead = (new Date(`${first}T00:00:00Z`).getUTCDay() + 6) % 7;
        const dim = new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5)), 0)).getUTCDate();
        let cells = "<td></td>".repeat(lead);
        for (let i = 1; i <= dim; i++) {
          const iso = `${m}-${String(i).padStart(2, "0")}`;
          const k = days.get(iso)?.dayType ?? "";
          cells += `<td class="${k}">${i}</td>`;
          if ((lead + i) % 7 === 0) cells += "</tr><tr>";
        }
        return `<div class="m"><h3>${MONTH.format(new Date(`${first}T00:00:00Z`))}</h3><table><tr>${t.weekLetters.map((l) => `<th>${l}</th>`).join("")}</tr><tr>${cells}</tr></table></div>`;
      })
      .join("");
    const list2 = runs.map((r) => `<li><b>${r.from === r.to ? dayWeekShort(r.from) : `${dayShort(r.from)} – ${dayShort(r.to)}`}</b> ${escapeHtml(r.reason ?? t.kinds[r.kind]!)}</li>`).join("");
    const html = `<!doctype html><html><head><meta charset="utf-8"><title>${t.title}</title><style>
@page{size:A4 landscape;margin:10mm}body{font-family:system-ui,sans-serif;font-size:10px}h1{font-size:15px;margin:0 0 8px}.g{display:grid;grid-template-columns:repeat(4,1fr);gap:10px}
.m h3{font-size:11px;margin:0 0 4px}table{border-collapse:collapse;width:100%}td,th{text-align:center;padding:2px;font-size:9px}td.holiday{background:#FDE4E1}td.exam_day{background:#E4E2FC}td.half_day{background:#FDF0D5}td.weekend{color:#98A2B3}
ul{columns:3;padding-left:14px;margin-top:12px}</style></head><body><h1>${t.title} · ${escapeHtml(activeSession?.name ?? "")}</h1><div class="g">${blocks}</div><ul>${list2}</ul></body></html>`;
    printHtml(html, () => toast.error(attendanceCopy.today.printBlocked));
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setSel(new Set());
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  if (!has("attendance:read")) return <p className="p-8 text-muted-foreground">{attendanceCopy.noAccess}</p>;
  if (overview.isLoading || list.isLoading) return <Card className="mt-6 p-6"><Skeleton className="h-80 w-full" /></Card>;
  if (readFailed(overview, list)) return <Card className="mt-6"><LoadFailed of={[overview, list]} /></Card>;
  if (overview.data && overview.data.entries === 0) return <Setup canWrite={canWrite} onDone={refresh} />;
  const o = overview.data;

  return (
    <div className="pb-24">
      <div className="mt-2.5 mb-[22px] flex items-end gap-4">
        <div>
          <h1 className="font-heading text-[32px] leading-[1.1] font-semibold tracking-[-0.01em]">{t.title}</h1>
          <p className="mt-1.5 text-[14.5px] text-muted-foreground">
            {o ? t.subtitle(activeSession?.name ?? "", dayShort(o.startDate), dayShort(o.endDate)) : ""}
          </p>
        </div>
        <div className="ml-auto flex gap-2">
          <button type="button" className={btn.sec} onClick={print}><PrinterIcon />{t.print}</button>
        </div>
      </div>

      {!canWrite ? <Card className="mb-4 px-5 py-3 text-[13px] text-muted-foreground">{t.readOnly}</Card> : null}
      {o && o.missing.length > 0 ? (
        <div className="mb-4 flex items-center gap-3 rounded-xl bg-caution-tint px-4 py-3">
          <AlertTriangleIcon className="size-[18px] text-caution" />
          <span className="text-[13.5px] font-semibold text-caution">{t.missing(o.missing.length)}</span>
          {canWrite ? <button type="button" className={cn(btn.secSm, "ml-auto")} disabled={fill.isPending} onClick={() => fill.mutate({ ...scopeArgs(), data: { academicYearId: yearId } })}>{t.fill}</button> : null}
        </div>
      ) : null}

      <div className="grid grid-cols-[minmax(0,1fr)_340px] items-start gap-4">
        <Card>
          <div className="grid grid-cols-4 gap-x-[22px] gap-y-[18px] px-5 pt-[18px] pb-5 select-none">
            {months.map((m) => {
              const first = `${m}-01`;
              const lead = (new Date(`${first}T00:00:00Z`).getUTCDay() + 6) % 7;
              const dim = new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5)), 0)).getUTCDate();
              const dates = Array.from({ length: dim }, (_, i) => `${m}-${String(i + 1).padStart(2, "0")}`);
              const school = dates.filter((d) => isSchool(days.get(d)?.dayType ?? "")).length;
              return (
                <div key={m}>
                  <h5 className="mb-2 flex items-baseline gap-1.5 text-[13px] font-semibold">
                    {MONTH.format(new Date(`${first}T00:00:00Z`))}
                    <small className="text-[11.5px] font-medium text-faint">{t.daysIn(school)}</small>
                  </h5>
                  <div className="grid grid-cols-7 gap-[3px]">
                    {t.weekLetters.map((l, i) => <span key={i} className="pb-0.5 text-center text-[10px] font-semibold text-faint">{l}</span>)}
                    {Array.from({ length: lead }, (_, i) => <i key={`e${i}`} />)}
                    {dates.map((d) => {
                      const row = days.get(d);
                      const k = (row?.dayType ?? "") as Kind | "";
                      return (
                        <button
                          key={d}
                          type="button"
                          disabled={!row}
                          onClick={(e) => click(e, d)}
                          title={`${dayWeekShort(d)} · ${row?.reason ?? (k ? t.kinds[k] : "")}`}
                          className={cn(
                            "relative grid aspect-square place-items-center rounded-md text-[11px] font-medium",
                            k ? CELL[k] : "bg-sunk text-faint opacity-40",
                            canWrite && row && "hover:shadow-[inset_0_0_0_1.5px_var(--ink-2)]",
                            d === today && "font-bold text-foreground shadow-[inset_0_0_0_1.5px_var(--foreground)]",
                            d < today && !sel.has(d) && "opacity-[0.62]",
                            sel.has(d) && "!bg-foreground !text-white",
                            d < today && isSchool(k) && "after:absolute after:bottom-0.5 after:left-1/2 after:size-[3px] after:-translate-x-1/2 after:rounded-full after:bg-current after:opacity-45",
                          )}
                        >
                          {Number(d.slice(8))}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
          <div className="flex flex-wrap gap-3.5 border-t px-5 py-3 text-[12.5px] text-muted-foreground">
            {(["working", "half_day", "exam_day", "holiday", "weekend"] as Kind[]).map((k) => (
              <span key={k} className="inline-flex items-center gap-1.5">
                <i className={cn("block size-3.5 rounded", CELL[k], k === "weekend" && "shadow-[inset_0_0_0_1px_var(--line-strong)]")} />
                {t.kinds[k]}
              </span>
            ))}
            <span className="ml-auto">{t.legendDot}</span>
          </div>
        </Card>

        <div className="sticky top-[76px] grid gap-4">
          <Card>
            <CardHead title={t.thisSession} />
            <div className="mt-3 grid grid-cols-2 border-t [&>div]:px-[18px] [&>div]:py-2.5 [&>div:nth-child(even)]:border-l [&>div:nth-child(n+3)]:border-t">
              <div><small className="block text-xs text-muted-foreground">{t.schoolDays}</small><b className="font-heading text-xl font-medium">{o?.schoolDays ?? 0}</b> <span className="text-xs text-faint">{t.done(doneDays)}</span></div>
              <div><small className="block text-xs text-muted-foreground">{t.holidays}</small><b className="font-heading text-xl font-medium">{o?.counts.holiday ?? 0}</b></div>
              <div><small className="block text-xs text-muted-foreground">{t.examDays}</small><b className="font-heading text-xl font-medium">{o?.counts.exam_day ?? 0}</b></div>
              <div><small className="block text-xs text-muted-foreground">{t.halfDays}</small><b className="font-heading text-xl font-medium">{o?.counts.half_day ?? 0}</b></div>
            </div>
          </Card>
          <Card>
            <CardHead title={t.everyWeek} right={canWrite ? <button type="button" className={btn.ghostSm} onClick={() => setPatternOpen((v) => !v)}><PencilIcon />{t.change}</button> : null} />
            {patternOpen && o ? (
              <PatternEditor yearId={yearId} start={(o.weekdays ?? ["weekend", "working", "working", "working", "working", "working", "working"]) as WeekDay[]} onClose={() => setPatternOpen(false)} onDone={refresh} />
            ) : (
              <div className="grid grid-cols-7 gap-1 px-[18px] pt-3 pb-4">
                {[1, 2, 3, 4, 5, 6, 0].map((wd) => {
                  const k = (o?.weekdays?.[wd] ?? "working") as WeekDay;
                  return (
                    <div key={wd} className={cn("rounded-[9px] py-[7px] text-center text-[11.5px] font-semibold", WEEK_TONE[k])}>
                      {t.weekdays[wd]}
                      <small className="block text-[10.5px] font-medium opacity-80">{t.weekShort[k]}</small>
                    </div>
                  );
                })}
              </div>
            )}
          </Card>
          <Card className="overflow-hidden">
            <CardHead title={t.holidaysAndExams} meta={`· ${runs.length}`} />
            <div className="max-h-[400px] overflow-auto px-2 pt-1.5 pb-2">
              {runs.length === 0 ? (
                <p className="p-4 text-[13px] text-muted-foreground">{t.noHolidays}</p>
              ) : (
                runs.map((r) => {
                  const n = (Date.parse(r.to) - Date.parse(r.from)) / 86_400_000 + 1;
                  return (
                    <div key={r.from} className={cn("flex items-center gap-3 rounded-[10px] px-2.5 py-[7px] hover:bg-sunk", r.to < today && "opacity-55")}>
                      <div className="w-[46px] shrink-0 text-center leading-[1.1]">
                        <small className="block text-[10.5px] font-semibold text-faint uppercase">{dayShort(r.from).split(" ")[1]}</small>
                        <b className="font-heading text-[17px] font-medium">{Number(r.from.slice(8))}</b>
                      </div>
                      <i className="block size-2 shrink-0 rounded-[3px]" style={{ background: SWATCH[r.kind] }} />
                      <div className="min-w-0">
                        <div className="font-semibold">{r.reason ?? t.kinds[r.kind]}</div>
                        <div className="text-[12.5px] text-muted-foreground">{n > 1 ? `${dayShort(r.from)} – ${dayShort(r.to)} · ${t.daysIn(n)}` : dayWeekShort(r.from)}</div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </Card>
        </div>
      </div>

      {sel.size > 0 ? (
        <div className="fixed bottom-[22px] left-1/2 z-40 flex -translate-x-1/2 items-center gap-1.5 rounded-2xl bg-foreground py-2 pr-2 pl-4 text-white shadow-[0_12px_32px_rgb(16_24_40/0.28)]">
          <span className="mr-2 font-semibold whitespace-nowrap">
            {t.selected(sel.size)}
            {markedDates.size ? <small className="block text-[11.5px] font-medium text-[#FFC98A]">{t.markedWarn(markedDates.size)}</small> : null}
          </span>
          {(["holiday", "exam_day", "half_day", "working"] as Kind[]).map((k) => (
            <button key={k} type="button" disabled={setDays.isPending} onClick={() => apply(k)} className="flex h-[34px] items-center gap-[7px] rounded-[9px] px-3 text-[13px] font-semibold whitespace-nowrap hover:bg-white/12">
              <i className="block size-2.5 rounded-[3px]" style={{ background: SWATCH[k] }} />
              {t.kinds[k]}
            </button>
          ))}
          <span className="mx-1 h-5 w-px bg-white/20" />
          <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder={t.reasonPlaceholder} maxLength={255} className="h-[34px] w-[180px] rounded-[9px] bg-white/10 px-2.5 text-white outline-none placeholder:text-white/50" />
          <button type="button" aria-label={t.clear} onClick={() => setSel(new Set())} className="grid size-[34px] place-items-center rounded-[9px] hover:bg-white/12"><XIcon className="size-4" /></button>
        </div>
      ) : null}
    </div>
  );
}

function PatternEditor({ yearId, start, onClose, onDone }: { yearId: string; start: WeekDay[]; onClose: () => void; onDone: () => Promise<unknown> }) {
  const { scopeArgs } = useActiveContext();
  const [week, setWeek] = useState<WeekDay[]>(start);
  const [from, setFrom] = useState(todayIso());
  const data = { academicYearId: yearId, weekdays: week, from };
  const preview = trpc.attendance.calendar.changePattern.useMutation();
  const apply = trpc.attendance.calendar.changePattern.useMutation({
    onSuccess: async (r) => {
      toast.success(t.patternDone(r.changed));
      onClose();
      await onDone();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const key = week.join(",") + from;
  useEffect(() => {
    if (week.some((d) => d !== "weekend")) preview.mutate({ ...scopeArgs(), data: { ...data, dryRun: true } });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return (
    <div className="px-[18px] pt-3 pb-4">
      <div className="grid grid-cols-7 gap-1">
        {[1, 2, 3, 4, 5, 6, 0].map((wd) => (
          <button key={wd} type="button" onClick={() => setWeek((w) => w.map((d, i) => (i === wd ? NEXT_WEEKDAY[d] : d)))} className={cn("rounded-[9px] py-[7px] text-center text-[11.5px] font-semibold shadow-[inset_0_0_0_1px_var(--line-strong)]", WEEK_TONE[week[wd]!])}>
            {t.weekdays[wd]}
            <small className="block text-[10.5px] font-medium opacity-80">{t.weekShort[week[wd]!]}</small>
          </button>
        ))}
      </div>
      <label className="mt-3 flex items-center gap-2 text-[13px] font-semibold">
        {t.patternFrom}
        <input type="date" value={from} onChange={(e) => e.target.value && setFrom(e.target.value)} className="h-8 rounded-lg border border-line-strong px-2 outline-none focus:border-primary" />
      </label>
      {preview.data ? <p className="mt-2 text-[12.5px] text-muted-foreground">{t.patternPreview(preview.data.changed, preview.data.skipped)}</p> : null}
      <div className="mt-3 flex justify-end gap-1.5">
        <button type="button" className={btn.ghostSm} onClick={onClose}>{t.patternCancel}</button>
        <button type="button" className={cn(btn.pri, "h-[30px] rounded-lg px-2.5 text-[12.5px]")} disabled={apply.isPending || !week.some((d) => d !== "weekend")} onClick={() => apply.mutate({ ...scopeArgs(), data })}>{t.patternApply}</button>
      </div>
    </div>
  );
}

function Setup({ canWrite, onDone }: { canWrite: boolean; onDone: () => Promise<unknown> }) {
  const { scopeArgs, activeSession } = useActiveContext();
  const yearId = activeSession?.id ?? "";
  const [week, setWeek] = useState<WeekDay[]>(["weekend", "working", "working", "working", "working", "working", "half_day"]);
  const previous = trpc.attendance.calendar.previousEntries.useQuery({ ...scopeArgs(), academicYearId: yearId }, { enabled: Boolean(yearId) && canWrite });
  const [picked, setPicked] = useState<Set<string> | null>(null);
  const entries = previous.data?.entries ?? [];
  const chosen = picked ?? new Set(entries.filter((e) => !e.check).map((e) => e.date));
  const setup = trpc.attendance.calendar.setup.useMutation({
    onSuccess: async (r) => {
      toast.success(t.setupDone(r.generated));
      await onDone();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const create = () =>
    setup.mutate({
      ...scopeArgs(),
      data: {
        academicYearId: yearId,
        weekdays: week,
        entries: entries.filter((e) => chosen.has(e.date)).map((e) => ({ from: e.date, to: e.date, dayType: e.dayType, reason: e.reason })),
      },
    });
  return (
    <div className="pb-16">
      <div className="mt-2.5 mb-[22px]">
        <h1 className="font-heading text-[32px] leading-[1.1] font-semibold tracking-[-0.01em]">{t.title}</h1>
      </div>
      <Card className="max-w-[760px] p-6">
        <h2 className="font-heading text-2xl font-semibold">{t.setupTitle}</h2>
        <p className="mt-1 text-muted-foreground">{t.setupBody}</p>
        {!canWrite ? (
          <p className="mt-4 text-muted-foreground">{t.readOnly}</p>
        ) : (
          <>
            <h3 className="mt-5 mb-1 text-sm font-semibold">{t.setupWeek}</h3>
            <p className="mb-2 text-[12.5px] text-muted-foreground">{t.setupTapHint}</p>
            <div className="grid max-w-[460px] grid-cols-7 gap-1">
              {[1, 2, 3, 4, 5, 6, 0].map((wd) => (
                <button key={wd} type="button" onClick={() => setWeek((w) => w.map((d, i) => (i === wd ? NEXT_WEEKDAY[d] : d)))} className={cn("rounded-[9px] py-2 text-center text-xs font-semibold shadow-[inset_0_0_0_1px_var(--line-strong)]", WEEK_TONE[week[wd]!])}>
                  {t.weekdays[wd]}
                  <small className="block text-[10.5px] font-medium opacity-80">{t.weekShort[week[wd]!]}</small>
                </button>
              ))}
            </div>
            <h3 className="mt-6 mb-1 text-sm font-semibold">{t.setupPrevious(entries.length)}</h3>
            {entries.length ? (
              <>
                <p className="mb-2 text-[12.5px] text-muted-foreground">{t.setupPreviousHint}</p>
                <div className="grid max-h-[300px] grid-cols-2 gap-x-4 overflow-auto rounded-xl bg-sunk p-2">
                  {entries.map((e) => (
                    <label key={e.date} className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-[13px] hover:bg-card">
                      <input
                        type="checkbox"
                        checked={chosen.has(e.date)}
                        onChange={() => {
                          const next = new Set(chosen);
                          if (next.has(e.date)) next.delete(e.date);
                          else next.add(e.date);
                          setPicked(next);
                        }}
                      />
                      <b className="w-[54px] font-semibold">{dayShort(e.date)}</b>
                      <span className={cn("truncate", e.check && "text-caution")}>{e.reason ?? t.kinds[e.dayType]}</span>
                    </label>
                  ))}
                </div>
              </>
            ) : (
              <p className="text-[13px] text-muted-foreground">{t.setupNone}</p>
            )}
            <button type="button" className={cn(btn.pri, "mt-6")} disabled={setup.isPending || !week.some((d) => d !== "weekend")} onClick={create}>{t.setupCreate}</button>
          </>
        )}
      </Card>
    </div>
  );
}
