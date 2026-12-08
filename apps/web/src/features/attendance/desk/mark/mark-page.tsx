"use client";

import { ArrowRightIcon, CalendarIcon, CheckIcon, ChevronLeftIcon, ChevronRightIcon, InfoIcon, LayersIcon, XIcon } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { Card, CardHead, Skeleton, Tag, btn } from "@/features/fees/desk/ui";
import { DeskPopover } from "@/features/students/desk-list/desk-popover";
import { usePolicy } from "@/features/attendance/desk/use-policy";
import { useActiveContext } from "@/features/session/active-context";
import { errorMessage } from "@/lib/errors";
import { todayIso } from "@/lib/format";
import { trpc } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";

import { attendanceCopy } from "../copy";
import { useSectionRoster } from "../roster";
import { Avatar, RingPct, STATUSES, StatusRing, addDaysIso, dayLong, dayShort, sectionLabel, timeOf, type MarkStatus } from "../shared";

const t = attendanceCopy.mark;
/** The marking order: present, absent, late, half day, leave. */
const MARK_ORDER = (["present", "absent", "late", "half_day", "on_leave"] as const).map((k) => STATUSES.find((x) => x.key === k)!);
const KEYS: Record<string, MarkStatus> = { p: "present", a: "absent", l: "late", h: "half_day", v: "on_leave" };

/**
 * MARK ATTENDANCE — the office marking a section when its teacher can't.
 * Everyone starts present; type the absent roll numbers, or move with the
 * arrows and press P A L H V. Ctrl+Enter saves. A section already marked
 * loads its marks, and on a past day a change needs a reason (ADR-030).
 */
export function MarkPage() {
  const router = useRouter();
  const params = useSearchParams();
  const { scopeArgs, activeSession, has, schoolId } = useActiveContext();
  const utils = trpc.useUtils();
  const yearId = activeSession?.id ?? "";
  const today = todayIso();
  const [date, setDate] = useState(params.get("date") ?? today);
  const [sectionId, setSectionId] = useState(params.get("section") ?? "");
  const [pickOpen, setPickOpen] = useState(false);
  const [marks, setMarks] = useState<Record<string, MarkStatus>>({});
  const [focus, setFocus] = useState(0);
  const [absentText, setAbsentText] = useState("");
  const [reason, setReason] = useState("");
  const [periodId, setPeriodId] = useState("");
  const [done, setDone] = useState(false);
  const rowsRef = useRef<HTMLDivElement>(null);

  const enabled = Boolean(yearId) && has("attendance:read");
  const day = trpc.home.attendanceToday.useQuery({ ...scopeArgs(), academicYearId: yearId, date }, { enabled, staleTime: 15_000 });
  const sections = useMemo(() => (day.data?.sections ?? []).filter((s) => s.students > 0), [day.data]);
  const section = sections.find((s) => s.sectionId === sectionId) ?? null;
  const { roster, query: rosterQuery } = useSectionRoster(sectionId, date);
  const existing = trpc.attendance.status.useQuery({ ...scopeArgs(), sectionId, date }, { enabled: enabled && Boolean(sectionId) });
  const policy = usePolicy(schoolId ?? "");
  const periodWise = policy.data?.markingMode === "period_wise";
  const periods = trpc.attendance.period.list.useQuery({ ...scopeArgs(), sectionId }, { enabled: enabled && periodWise && Boolean(sectionId) });
  const lateCounts = policy.data?.lateCountsAsPresent ?? true;

  const before = useMemo(() => new Map((existing.data ?? []).map((r) => [r.studentId, r.status as MarkStatus])), [existing.data]);
  const alreadyMarked = before.size > 0;
  const needsReason = alreadyMarked && date < today;
  const offDay = day.data?.day && (day.data.day.kind === "holiday" || day.data.day.kind === "weekend") ? day.data.day : null;

  // Load the section's marks (or everyone present) when the section, day or saved marks change.
  useEffect(() => {
    const next: Record<string, MarkStatus> = {};
    for (const r of roster) next[r.studentId] = before.get(r.studentId) ?? "present";
    setMarks(next);
    setAbsentText("");
    setReason("");
    setFocus(0);
  }, [roster, before]);

  // A new section or day starts a fresh marking.
  useEffect(() => setDone(false), [sectionId, date]);

  useEffect(() => {
    if (periodWise && !periodId && periods.data?.length) setPeriodId(periods.data[0]!.id);
  }, [periodWise, periodId, periods.data]);

  const pickSection = (id: string) => {
    setSectionId(id);
    setPickOpen(false);
    router.replace(`/attendance/mark?section=${id}&date=${date}`);
  };

  const setOne = (studentId: string, status: MarkStatus) => setMarks((m) => ({ ...m, [studentId]: status }));

  const onAbsentText = (value: string) => {
    setAbsentText(value);
    const rolls = new Set((value.match(/\d+/g) ?? []).map((n) => String(Number(n))));
    setMarks((m) => {
      const next = { ...m };
      for (const r of roster) {
        const roll = r.roll ? String(Number(r.roll)) : null;
        if (roll && rolls.has(roll)) next[r.studentId] = "absent";
        else if (next[r.studentId] === "absent" && before.get(r.studentId) !== "absent") next[r.studentId] = "present";
      }
      return next;
    });
  };

  const counts = useMemo(() => {
    const c = { present: 0, late: 0, absent: 0, onLeave: 0, halfDay: 0 };
    for (const r of roster) {
      const s = marks[r.studentId] ?? "present";
      if (s === "present") c.present++;
      else if (s === "late") c.late++;
      else if (s === "absent") c.absent++;
      else if (s === "on_leave") c.onLeave++;
      else c.halfDay++;
    }
    return c;
  }, [marks, roster]);
  const total = roster.length;
  const here = counts.present + (lateCounts ? counts.late : 0);
  const pct = total ? (here / total) * 100 : null;

  const mark = trpc.attendance.mark.useMutation({
    onSuccess: async () => {
      toast.success(t.saved);
      setDone(true);
      await Promise.all([utils.attendance.status.invalidate(), utils.home.attendanceToday.invalidate(), utils.attendance.dayList.invalidate(), utils.attendance.trend.invalidate()]);
    },
    onError: (error) => toast.error(errorMessage(error)),
  });

  const save = () => {
    if (!sectionId || roster.length === 0 || mark.isPending) return;
    if (needsReason && !reason.trim()) {
      toast.error(t.reasonNeeded);
      return;
    }
    mark.mutate({
      ...scopeArgs(),
      sectionId,
      date,
      ...(periodWise && periodId ? { periodId } : {}),
      entries: roster.map((r) => {
        const status = marks[r.studentId] ?? "present";
        const changed = alreadyMarked && before.get(r.studentId) !== status;
        return { studentId: r.studentId, status, ...(changed && reason.trim() ? { correctionReason: reason.trim() } : {}) };
      }),
    });
  };

  // Keys: arrows move, P A L H V set and move on, Ctrl+Enter saves.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
        e.preventDefault();
        save();
        return;
      }
      if ((e.target as HTMLElement | null)?.closest("input, textarea, [contenteditable], [role=dialog]")) return;
      if (!roster.length || done) return;
      const k = e.key.toLowerCase();
      if (k === "arrowdown" || k === "arrowup") {
        e.preventDefault();
        setFocus((f) => Math.max(0, Math.min(roster.length - 1, f + (k === "arrowdown" ? 1 : -1))));
      } else if (KEYS[k] && !e.ctrlKey && !e.metaKey && !e.altKey) {
        setOne(roster[focus]!.studentId, KEYS[k]!);
        setFocus((f) => Math.min(roster.length - 1, f + 1));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  useEffect(() => {
    rowsRef.current?.querySelector(`[data-row="${focus}"]`)?.scrollIntoView({ block: "nearest" });
  }, [focus]);

  if (!has("attendance:create")) return <p className="p-8 text-muted-foreground">{attendanceCopy.noAccess}</p>;

  const label = section ? sectionLabel(section.className, section.sectionName) : "";
  const nextUnmarked = sections.find((s) => s.marked === 0 && s.sectionId !== sectionId);
  const classes = [...new Set(sections.map((s) => s.classId))].map((id) => sections.filter((s) => s.classId === id));

  return (
    <div className="pb-16">
      <div className="mt-2.5 mb-[18px] flex items-end gap-4">
        <div>
          <h1 className="font-heading text-[32px] leading-[1.1] font-semibold tracking-[-0.01em]">{t.title}</h1>
          <p className="mt-1.5 text-[14.5px] text-muted-foreground">{t.subtitle}</p>
        </div>
        <div className="ml-auto flex items-center gap-2">
          <DeskPopover
            open={pickOpen}
            onOpenChange={setPickOpen}
            set={Boolean(section)}
            align="end"
            popupClassName="w-[320px] max-h-[440px] overflow-auto"
            trigger={
              <>
                <LayersIcon className="lead size-4 text-muted-foreground" />
                {section ? label : t.pickSection}
                {section ? <Tag tone={section.marked ? "pos" : "cau"} className="ml-0.5">{section.marked ? t.marked : t.notMarked}</Tag> : null}
              </>
            }
          >
            {classes.map((list) => (
              <div key={list[0]!.classId} className="py-0.5">
                {list.map((s) => (
                  <button
                    key={s.sectionId}
                    type="button"
                    aria-pressed={s.sectionId === sectionId}
                    onClick={() => pickSection(s.sectionId)}
                    className="flex h-9 w-full items-center gap-2 rounded-[9px] px-2.5 text-left font-semibold hover:bg-sunk aria-pressed:bg-primary-tint aria-pressed:text-primary-strong"
                  >
                    {sectionLabel(s.className, s.sectionName)}
                    <small className="font-medium text-faint">{s.students}</small>
                    <span className="ml-auto">
                      {s.marked ? <Tag tone="pos">{t.marked}</Tag> : <Tag tone="cau">{t.notMarked}</Tag>}
                    </span>
                  </button>
                ))}
              </div>
            ))}
          </DeskPopover>
          <div className="inline-flex h-[38px] items-center rounded-[10px] bg-card shadow-[inset_0_0_0_1px_var(--line-strong)]">
            <button type="button" className="grid h-[38px] w-[34px] place-items-center text-muted-foreground hover:text-foreground" aria-label={attendanceCopy.today.prevDay} onClick={() => setDate(addDaysIso(date, -1))}>
              <ChevronLeftIcon className="size-4" />
            </button>
            <label className="relative flex min-w-[120px] cursor-pointer items-center justify-center gap-1.5 px-1.5 font-semibold">
              <CalendarIcon className="size-4 text-muted-foreground" />
              {date === today ? `${attendanceCopy.today.today}, ${dayShort(date)}` : dayShort(date)}
              <input type="date" aria-label={attendanceCopy.today.pickDay} className="absolute inset-0 cursor-pointer opacity-0" value={date} max={today} onChange={(e) => e.target.value && setDate(e.target.value)} />
            </label>
            <button type="button" className="grid h-[38px] w-[34px] place-items-center text-muted-foreground hover:text-foreground disabled:opacity-35" aria-label={attendanceCopy.today.nextDay} disabled={date >= today} onClick={() => setDate(addDaysIso(date, 1))}>
              <ChevronRightIcon className="size-4" />
            </button>
          </div>
        </div>
      </div>

      {offDay ? (
        <Card className="px-5 py-4 text-muted-foreground">{t.offDay(offDay.reason || attendanceCopy.today.dayKinds[offDay.kind] || "")}</Card>
      ) : !sectionId || !section ? (
        <Card className="px-5 py-10 text-center text-muted-foreground">{day.isLoading ? <Skeleton className="mx-auto h-5 w-48" /> : t.noSection}</Card>
      ) : (
        <>
          <div className={cn("mb-4 flex items-center gap-3 rounded-xl px-4 py-3.5", alreadyMarked ? "bg-area-fees-tint" : "bg-caution-tint")}>
            <span className={cn("grid size-[34px] place-items-center rounded-[10px] bg-card", alreadyMarked ? "text-area-fees" : "text-caution")}>
              <InfoIcon className="size-[18px]" />
            </span>
            <div>
              <b className="font-semibold">
                {alreadyMarked && section.markedBy ? t.alreadyMarked(label, section.markedBy.name, timeOf(section.markedBy.at)) : t.forTeacher(label)}
              </b>
              <span className="block text-[12.5px] text-ink-2">{alreadyMarked ? (needsReason ? t.pastDay : t.alreadyMarkedBody) : t.forTeacherBody}</span>
            </div>
          </div>

          <div className="grid grid-cols-[minmax(0,1fr)_330px] items-start gap-4">
            <Card>
              <div className="flex items-center gap-3 border-b px-4 py-3.5">
                <label htmlFor="absent-rolls" className="text-[13px] font-semibold whitespace-nowrap">{t.absentRolls}</label>
                <div className="flex h-10 flex-1 items-center gap-2 rounded-[10px] bg-card px-3 shadow-[inset_0_0_0_1px_var(--line-strong)] focus-within:shadow-[inset_0_0_0_1.5px_var(--absent),0_0_0_4px_rgb(224_87_75/0.12)]">
                  <XIcon className="size-4 text-danger" />
                  <input id="absent-rolls" value={absentText} onChange={(e) => onAbsentText(e.target.value)} placeholder={t.absentRollsPlaceholder} autoComplete="off" className="min-w-0 flex-1 bg-transparent text-sm font-semibold outline-none" />
                </div>
                <small className="text-xs whitespace-nowrap text-faint">{t.everyoneElse}</small>
              </div>
              {periodWise && periods.data?.length ? (
                <div className="flex items-center gap-2 border-b px-4 py-2.5">
                  <span className="text-[13px] font-semibold">{t.period}</span>
                  <div className="flex flex-wrap gap-1">
                    {periods.data.map((p) => (
                      <button key={p.id} type="button" onClick={() => setPeriodId(p.id)} className={cn("h-8 rounded-lg px-2.5 text-[12.5px] font-semibold shadow-[inset_0_0_0_1px_var(--line-strong)]", p.id === periodId && "bg-foreground text-white shadow-none")}>
                        {p.name}
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}
              <div ref={rowsRef}>
                {rosterQuery.isLoading ? (
                  <div className="grid gap-2 p-4">{[0, 1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-9 w-full" />)}</div>
                ) : roster.length === 0 ? (
                  <p className="p-8 text-center text-muted-foreground">{t.noStudents}</p>
                ) : (
                  roster.map((r, i) => {
                    const st = marks[r.studentId] ?? "present";
                    return (
                      <div
                        key={r.studentId}
                        data-row={i}
                        onClick={() => setFocus(i)}
                        className={cn(
                          "grid grid-cols-[40px_minmax(0,1fr)_auto] items-center gap-2.5 border-b px-4 py-[7px] last:border-b-0 hover:bg-sunk",
                          st === "absent" && "bg-[#FFF6F5]",
                          i === focus && "bg-[#F4F7FB] shadow-[inset_3px_0_0_var(--foreground)]",
                        )}
                      >
                        <span className={cn("text-right font-semibold text-muted-foreground", st === "absent" && "text-danger")}>{r.roll ?? "–"}</span>
                        <div className="flex min-w-0 items-center gap-2.5">
                          <Avatar name={r.name} seed={r.studentId} />
                          <b className="truncate font-semibold">{r.name}</b>
                          {alreadyMarked && before.get(r.studentId) && before.get(r.studentId) !== st ? <Tag tone="info">{STATUSES.find((x) => x.key === before.get(r.studentId))?.short} → {STATUSES.find((x) => x.key === st)?.short}</Tag> : null}
                        </div>
                        <div className="inline-flex gap-[3px]" role="radiogroup" aria-label={r.name}>
                          {MARK_ORDER.map((x) => (
                            <button
                              key={x.key}
                              type="button"
                              role="radio"
                              aria-checked={st === x.key}
                              title={x.label}
                              onClick={(e) => { e.stopPropagation(); setFocus(i); setOne(r.studentId, x.key); }}
                              className={cn(
                                "h-8 min-w-10 rounded-lg px-2 text-[12.5px] font-semibold text-muted-foreground shadow-[inset_0_0_0_1px_var(--line-strong)] hover:text-foreground",
                                st === x.key && x.key === "present" && "bg-present text-white shadow-none hover:text-white",
                                st === x.key && x.key === "absent" && "bg-absent text-white shadow-none hover:text-white",
                                st === x.key && x.key === "late" && "bg-late text-[#4a2a00] shadow-none",
                                st === x.key && x.key === "half_day" && "bg-ink-2 text-white shadow-none hover:text-white",
                                st === x.key && x.key === "on_leave" && "bg-neutral text-white shadow-none hover:text-white",
                              )}
                            >
                              {x.short}
                            </button>
                          ))}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </Card>

            <div className="sticky top-[76px] grid gap-4">
              {done ? (
                <Card className="px-5 py-6 text-center">
                  <div className="mx-auto mb-3 grid size-14 place-items-center rounded-full bg-primary-tint text-primary"><CheckIcon className="size-6" /></div>
                  <h3 className="font-heading text-2xl font-semibold">{t.doneTitle(label)}</h3>
                  <p className="mt-1 mb-4 text-muted-foreground">{t.doneBody(counts.present, counts.absent, counts.late, counts.onLeave)}</p>
                  <div className="grid gap-2">
                    {nextUnmarked ? (
                      <button type="button" className={btn.pri} onClick={() => pickSection(nextUnmarked.sectionId)}>
                        {t.nextUnmarked(sectionLabel(nextUnmarked.className, nextUnmarked.sectionName))}
                        <ArrowRightIcon />
                      </button>
                    ) : null}
                    <Link href="/attendance" className={btn.sec}>{t.backToToday}</Link>
                  </div>
                </Card>
              ) : (
                <Card>
                  <CardHead title={`${label} · ${dayLong(date)}`} />
                  <div className="flex items-center gap-3.5 px-[18px] py-3.5">
                    <div>
                      <div className="font-heading text-[40px] leading-none font-medium tracking-[-0.02em]">{pct === null ? "–" : `${Math.round(pct)}%`}</div>
                      <div className="mt-1.5 text-[13px] text-muted-foreground">{t.here(here, total)}</div>
                    </div>
                    <StatusRing counts={total ? counts : null} size={64} stroke={4} className="ml-auto">
                      <RingPct pct={pct} className="text-sm" />
                    </StatusRing>
                  </div>
                  <div className="grid grid-cols-5 border-t">
                    {[counts.present, counts.late, counts.absent, counts.onLeave, counts.halfDay].map((v, i) => (
                      <div key={STATUSES[i]!.key} className="px-1 py-2.5 text-center [&+&]:border-l">
                        <b className="block font-heading text-xl font-medium" style={{ color: v ? STATUSES[i]!.color : "var(--faint)" }}>{v}</b>
                        <small className="text-[11.5px] font-semibold text-muted-foreground">{STATUSES[i]!.key === "on_leave" ? attendanceCopy.status.leaveShort : STATUSES[i]!.label}</small>
                      </div>
                    ))}
                  </div>
                  {needsReason ? (
                    <div className="border-t px-[18px] pt-3">
                      <label htmlFor="mark-reason" className="text-xs font-semibold text-ink-2">{t.reasonLabel}</label>
                      <textarea id="mark-reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder={t.reasonPlaceholder} maxLength={500} className="mt-1.5 h-[58px] w-full resize-none rounded-[9px] border border-line-strong px-2.5 py-2 text-[13px] outline-none focus:border-primary focus:ring-[3px] focus:ring-primary/15" />
                    </div>
                  ) : null}
                  <div className="border-t px-[18px] pt-3.5 pb-4">
                    <button type="button" onClick={save} disabled={mark.isPending || roster.length === 0} className={cn(btn.pri, "h-[46px] w-full rounded-xl text-[15px]")}>
                      <CheckIcon />
                      {mark.isPending ? t.saving : alreadyMarked ? t.saveChanges : t.save}
                      <kbd className="ml-1.5 rounded-[5px] bg-white/20 px-1.5 text-[11px] leading-[17px] font-medium">Ctrl ↵</kbd>
                    </button>
                    <div className="mt-3 flex flex-wrap justify-center gap-3 text-xs text-faint">
                      <span>↑ ↓ {t.keysMove}</span>
                      <span>P A L H V {t.keysSet}</span>
                    </div>
                  </div>
                </Card>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
