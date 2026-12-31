"use client";

import { WhatsAppButton, WhatsAppIcon, WhatsAppQueue, useParentMessages } from "@/components/whatsapp";
import { BellIcon, CalendarOffIcon, CheckIcon, ChevronDownIcon, ClockIcon, LayersIcon, PencilIcon, PrinterIcon, UserPlusIcon, XIcon } from "lucide-react";
import Link from "@/components/link";
import { createContext, useContext, useMemo, useState } from "react";
import { toast } from "sonner";

import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { LoadFailed, readFailed } from "@/components/load-failed";
import { Card, CardHead, Skeleton, Tag, btn } from "@/features/fees/desk/ui";
import { printHtml } from "@/features/fees/desk/format";
import { DeskPopover } from "@/features/students/desk-list/desk-popover";
import { usePolicy } from "@/features/attendance/desk/use-policy";
import { nextSchoolDay } from "@/features/home/logic";
import { useActiveContext } from "@/features/session/active-context";
import { intlLocale } from "@/lib/i18n";
import { errorMessage } from "@/lib/errors";
import { todayIso } from "@/lib/format";
import { trpc } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";

import { attendanceCopy } from "../copy";
import { dayListHtml } from "../print";
import {
  Avatar,
  RingPct,
  STATUSES,
  StatusRing,
  attendedPct,
  countsList,
  dayLong,
  dayShort,
  offWords,
  sectionLabel,
  sumCounts,
  timeOf,
  type DayListRow,
  type SectionDay,
  DayNav,
} from "../shared";
import { useOpenStudent } from "../student-sheet";
import { CoverDialog } from "../who-marks/parts";

const t = attendanceCopy.today;

type Scope = { kind: "school" } | { kind: "class"; classId: string } | { kind: "section"; sectionId: string };
/** One decimal, except a plain 100, which has to fit inside the ring. */
const pctText = (pct: number) => (pct === 100 ? "100" : pct.toFixed(1));

type FollowTab = "absent" | "other" | "unmarked";

/** Buckets the board by the number in the class name; anything else is pre-primary. */
function groupOf(className: string): keyof typeof t.groups {
  const n = Number.parseInt(className.replace(/^\D+/, ""), 10);
  if (!Number.isFinite(n) || n < 1) return "pre";
  if (n <= 5) return "primary";
  if (n <= 8) return "middle";
  if (n <= 10) return "secondary";
  return "senior";
}
const GROUP_ORDER = ["pre", "primary", "middle", "secondary", "senior"] as const;

/**
 * ATTENDANCE · TODAY — the office's look at the day. Teachers mark on the
 * phone; this shows who hasn't, how the school is doing, and who to follow up.
 * Mockup: docs/design/web/prototype/attendance-desk.html#today2.
 */
/** Whether each absent or late child's family was told in the app, by student. */
const NoticeContext = createContext<Map<string, { state: "told" | "soon" | "no_app" | "not_sent"; at: string | null }>>(new Map());

/** Remind whoever should mark these sections today, with a toast that says what happened. */
function useRemindSections() {
  const { organizationId, schoolId } = useActiveContext();
  const m = trpc.deskReminders.attendance.useMutation();
  const send = async (sectionIds: string[]) => {
    if (!schoolId || sectionIds.length === 0) return;
    try {
      const out = (await m.mutateAsync({ organizationId, schoolId, sectionIds })) as { sent: number; recently: number; noTeacher: number; alreadyMarked: number };
      toast.success(t.reminded(out.sent, out.recently, out.noTeacher, out.alreadyMarked));
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };
  return { send, busy: m.isPending };
}

export function TodayPage() {
  const { scopeArgs, activeSession, has, schoolId, schools } = useActiveContext();
  const utils = trpc.useUtils();
  const yearId = activeSession?.id ?? "";
  const [date, setDate] = useState(todayIso());
  const [selected, setSelected] = useState<string | null>(null);
  const [tab, setTab] = useState<FollowTab>("absent");
  const [scope, setScope] = useState<Scope>({ kind: "school" });
  const [scopeOpen, setScopeOpen] = useState(false);
  const today = todayIso();
  const isToday = date === today;
  const enabled = Boolean(yearId) && has("attendance:read");
  const args = { ...scopeArgs(), academicYearId: yearId };

  const day = trpc.home.attendanceToday.useQuery({ ...args, date }, { enabled, staleTime: 30_000, refetchInterval: date === today ? 180_000 : false });
  const away = trpc.attendance.dayList.useQuery({ ...args, from: date, to: date, awayOnly: true }, { enabled, staleTime: 30_000 });
  const trend = trpc.attendance.trend.useQuery({ ...args, to: date, days: 14 }, { enabled, staleTime: 60_000 });
  const policy = usePolicy(schoolId ?? "");
  const lateCounts = policy.data?.lateCountsAsPresent ?? true;

  const allSections = useMemo(() => day.data?.sections ?? [], [day.data]);
  const offDay = day.data?.day && (day.data.day.kind === "holiday" || day.data.day.kind === "weekend") ? day.data.day : null;
  const isOff = offDay !== null;
  // A section with nobody in it has nothing to mark; it stays out of the day. On a day
  // off nothing is waiting to be marked, so only sections with saved marks are shown.
  const sections = useMemo(() => allSections.filter((s) => s.students > 0 && (!isOff || s.marked > 0)), [allSections, isOff]);
  const marked = sections.filter((s) => s.marked > 0);
  const unmarked = sections.filter((s) => s.marked === 0);
  const allDone = sections.length > 0 && unmarked.length === 0;
  const lastAt = marked.map((s) => s.markedBy?.at).filter((x): x is string => Boolean(x)).sort().pop() ?? null;
  const people = useMemo(() => away.data ?? [], [away.data]);
  const toldIds = useMemo(() => people.filter((p) => p.status === "absent" || p.status === "late").map((p) => p.studentId), [people]);
  const notices = trpc.deskReminders.familyNotices.useQuery(
    { organizationId: scopeArgs().organizationId, schoolId: schoolId ?? "", date, studentIds: toldIds },
    { enabled: enabled && Boolean(schoolId) && toldIds.length > 0, staleTime: 30_000, refetchInterval: date === today ? 180_000 : false, retry: false },
  );
  const noticeMap = useMemo(() => new Map((notices.data ?? []).map((n) => [n.studentId, n])), [notices.data]);
  const remind = useRemindSections();

  // Scope for the ring and the status boxes.
  const inScope = sections.filter((s) =>
    scope.kind === "school" ? true : scope.kind === "class" ? s.classId === scope.classId : s.sectionId === scope.sectionId,
  );
  const scopeMarked = inScope.filter((s) => s.marked > 0);
  const scopeCounts = sumCounts(scopeMarked.map((s) => s.counts));
  const scopeMarkedN = countsList(scopeCounts).reduce((a, v) => a + v, 0);
  const scopePct = attendedPct(scopeCounts, lateCounts);
  const scopeLabel =
    scope.kind === "school"
      ? t.wholeSchool
      : scope.kind === "class"
        ? (sections.find((s) => s.classId === scope.classId)?.className ?? "")
        : (() => {
            const s = sections.find((x) => x.sectionId === scope.sectionId);
            return s ? sectionLabel(s.className, s.sectionName) : "";
          })();
  const leftOut = inScope.length - scopeMarked.length;

  const classes = useMemo(() => {
    const map = new Map<string, { classId: string; className: string; sections: SectionDay[] }>();
    for (const s of sections) {
      const c = map.get(s.classId) ?? { classId: s.classId, className: s.className, sections: [] };
      c.sections.push(s);
      map.set(s.classId, c);
    }
    return [...map.values()];
  }, [sections]);

  const print = async (full: boolean) => {
    try {
      const rows = full
        ? await utils.attendance.dayList.fetch({ ...args, from: date, to: date })
        : people;
      if (rows.length === 0) {
        toast.info(attendanceCopy.today.nothingToPrint);
        return;
      }
      const school = schools.find((s) => s.id === schoolId)?.name ?? "";
      printHtml(dayListHtml({ rows, full, school, date, session: activeSession?.name ?? "" }), () => toast.error(t.printBlocked));
    } catch (error) {
      toast.error(errorMessage(error));
    }
  };

  if (!has("attendance:read")) return <p className="p-8 text-muted-foreground">{attendanceCopy.noAccess}</p>;

  const selectedSection = selected ? sections.find((s) => s.sectionId === selected) ?? null : null;

  return (
    <div className="pb-16">
      {/* head */}
      <div className="mt-2.5 mb-[18px] flex items-end gap-4">
        <div>
          <h1 className="flex items-center gap-3 font-heading text-[32px] leading-[1.1] font-semibold tracking-[-0.01em]">
            {isToday ? t.title : dayLong(date)}
            {day.data && !offDay && sections.length > 0 ? (
              allDone ? (
                <Tag tone="pos" className="px-3 text-[13px] leading-7">
                  <CheckIcon className="size-3.5" strokeWidth={2.4} />
                  {t.doneChip(lastAt ? timeOf(lastAt) : null)}
                </Tag>
              ) : (
                <button type="button" onClick={() => { setSelected(null); setTab("unmarked"); }}>
                  <Tag tone="cau" className="px-3 text-[13px] leading-7">
                    <ClockIcon className="size-3.5" strokeWidth={2.4} />
                    {t.notMarkedChip(unmarked.length)}
                  </Tag>
                </button>
              )
            ) : null}
          </h1>
          <p className="mt-1.5 text-[14.5px] text-muted-foreground">{isToday ? t.subtitle(dayLong(date), activeSession?.name ?? "") : activeSession?.name}</p>
        </div>
        <div className="ml-auto flex items-center gap-2">
          {isToday ? null : <button type="button" onClick={() => setDate(today)} className={btn.ghostSm}>{t.backToToday}</button>}
          <DayNav date={date} max={today} onChange={setDate} />
          <DropdownMenu>
            <DropdownMenuTrigger className={btn.sec}>
              <PrinterIcon />
              {t.print}
              <ChevronDownIcon className="text-faint" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-[290px]">
              <DropdownMenuItem onClick={() => void print(false)} className="items-start py-2">
                <XIcon className="mt-0.5 text-danger" />
                <span><b className="block font-semibold">{t.printAbsentees}</b><small className="text-muted-foreground">{t.printAbsenteesHint}</small></span>
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => void print(true)} className="items-start py-2">
                <CheckIcon className="mt-0.5 text-primary-strong" />
                <span><b className="block font-semibold">{t.printFull}</b><small className="text-muted-foreground">{t.printFullHint}</small></span>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      {offDay && sections.length > 0 ? (
        <Card className="mb-4 px-5 py-4 text-muted-foreground">
          {t.holidayMarked(offWords(offDay) || t.dayKinds[offDay.kind] || "")}
        </Card>
      ) : null}

      {/* hero */}
      {day.isLoading || (!day.data && !day.isError) ? (
        <Card className="mb-4 h-[200px] p-5"><Skeleton className="h-full w-full" /></Card>
      ) : offDay && sections.length === 0 ? (
        <DayOff what={offWords(offDay) || t.dayKinds[offDay.kind] || ""} date={date} trend={trend.data} onPick={setDate} />
      ) : sections.length === 0 ? (
        <Card className="mb-4 px-5 py-8 text-center text-muted-foreground">{t.noSections}</Card>
      ) : (
        <Card
          className={cn(
            "mb-4 grid [&>div]:px-5 [&>div]:py-[18px] [&>div+div]:border-l",
            allDone ? "grid-cols-[280px_minmax(0,1fr)_300px]" : "grid-cols-[370px_280px_minmax(0,1fr)]",
          )}
        >
          {allDone ? null : (
            <div>
              <div className="flex items-baseline gap-2">
                <div className="flex items-center gap-1.5 text-[12.5px] font-semibold text-caution">
                  <ClockIcon className="size-3.5" />
                  {isToday ? t.notDoneYet : t.notDonePast}
                </div>
                <div className="ml-auto font-heading text-[22px] font-medium">
                  {marked.length} <span className="text-sm text-muted-foreground">{t.sectionsOf(sections.length)}</span>
                </div>
              </div>
              <div className="mt-3 mb-2.5 flex gap-[3px]">
                {sections.map((s) => (
                  <i key={s.sectionId} className={cn("block h-2 flex-1 rounded-[3px]", s.marked > 0 ? "bg-present" : "bg-[#F5D9A6]")} />
                ))}
              </div>
              <div className="flex flex-wrap gap-1">
                {sections.map((s) => (
                  <button
                    key={s.sectionId}
                    type="button"
                    onClick={() => setSelected(s.sectionId)}
                    title={s.markedBy ? t.markedBy(s.markedBy.name, timeOf(s.markedBy.at)) : t.notMarked}
                    className={cn(
                      "inline-flex h-6 items-center gap-[3px] rounded-[7px] px-[7px] text-xs font-semibold",
                      s.marked > 0
                        ? "bg-primary-tint text-primary-strong hover:shadow-[inset_0_0_0_1px_var(--primary)]"
                        : "bg-caution-tint text-caution shadow-[inset_0_0_0_1px_#F0C77A]",
                    )}
                  >
                    {s.marked > 0 ? <CheckIcon className="size-[11px]" strokeWidth={2.6} /> : null}
                    {sectionLabel(s.className, s.sectionName)}
                  </button>
                ))}
              </div>
              {isToday ? (
                <div className="mt-2.5 flex items-center gap-2">
                  <span className="text-[12.5px] text-muted-foreground">
                    <b className="text-caution">{t.notMarkedTeachers(unmarked.length)}</b>{" "}
                    {unmarked.map((s) => sectionLabel(s.className, s.sectionName)).join(", ")}
                  </span>
                  <button
                    type="button"
                    disabled={remind.busy}
                    title={t.remindHint}
                    onClick={() => void remind.send(unmarked.map((s) => s.sectionId))}
                    className={cn(btn.secSm, "ml-auto")}
                  >
                    <BellIcon />
                    {t.remindAll(unmarked.length)}
                  </button>
                </div>
              ) : null}
            </div>
          )}

          <div className="flex items-center gap-4">
            <StatusRing counts={scopeMarkedN ? scopeCounts : null} size={112} stroke={4}>
              <b className="block font-heading text-[26px] font-medium tracking-[-0.02em]">{scopePct === null ? "–" : `${pctText(scopePct)}%`}</b>
              <small className="mt-0.5 block text-[11px] font-semibold text-muted-foreground">{attendanceCopy.status.present.toLowerCase()}</small>
            </StatusRing>
            <div>
              <div className="text-[12.5px] font-medium text-muted-foreground">{isToday ? t.hereToday : t.herePast}</div>
              <div className="mt-0.5 font-heading text-[22px] font-medium">
                {scopeMarkedN ? scopeCounts.present + (lateCounts ? scopeCounts.late : 0) : "–"}{" "}
                <span className="text-[15px] text-muted-foreground">{t.of(scopeMarkedN || inScope.reduce((a, s) => a + s.students, 0))}</span>
              </div>
              <div className="mt-2 text-[12.5px] text-muted-foreground">{scopeLabel}</div>
            </div>
          </div>

          <div className={cn(allDone && "order-none")}>
            <div className="flex items-center gap-2">
              <DeskPopover
                open={scopeOpen}
                onOpenChange={setScopeOpen}
                set={scope.kind !== "school"}
                popupClassName="w-[300px] max-h-[420px] overflow-auto"
                trigger={<><LayersIcon className="lead size-4 text-muted-foreground" />{scopeLabel}</>}
              >
                <button
                  type="button"
                  aria-pressed={scope.kind === "school"}
                  onClick={() => { setScope({ kind: "school" }); setScopeOpen(false); }}
                  className="flex h-9 w-full items-center rounded-[9px] px-2.5 text-left font-semibold hover:bg-sunk aria-pressed:bg-primary-tint aria-pressed:text-primary-strong"
                >
                  {t.wholeSchool}
                  <small className="ml-auto text-xs font-medium text-faint">{t.sectionsCount(sections.length)}</small>
                </button>
                {classes.map((c) => (
                  <div key={c.classId} className="flex items-center gap-1.5 rounded-[9px] py-[3px] pr-1 pl-2.5 hover:bg-sunk">
                    <button
                      type="button"
                      aria-pressed={scope.kind === "class" && scope.classId === c.classId}
                      onClick={() => { setScope({ kind: "class", classId: c.classId }); setScopeOpen(false); }}
                      className="h-[30px] flex-1 text-left font-semibold aria-pressed:text-primary-strong"
                    >
                      {c.className}
                      <small className="ml-1.5 font-medium text-faint">{c.sections.reduce((a, s) => a + s.students, 0)}</small>
                    </button>
                    {c.sections.length > 1
                      ? c.sections.map((s) => (
                          <button
                            key={s.sectionId}
                            type="button"
                            aria-pressed={scope.kind === "section" && scope.sectionId === s.sectionId}
                            onClick={() => { setScope({ kind: "section", sectionId: s.sectionId }); setScopeOpen(false); }}
                            className="h-[30px] min-w-[34px] rounded-lg px-1.5 font-semibold text-ink-2 shadow-[inset_0_0_0_1px_var(--line-strong)] hover:text-primary-strong aria-pressed:bg-primary aria-pressed:text-white aria-pressed:shadow-none"
                          >
                            {s.sectionName}
                          </button>
                        ))
                      : null}
                  </div>
                ))}
              </DeskPopover>
              {leftOut > 0 ? <span className="text-[12.5px] text-muted-foreground">{t.leftOut(leftOut)}</span> : null}
            </div>
            <div className="my-3.5 flex h-3.5 gap-0.5 overflow-hidden rounded-full bg-neutral-tint">
              {countsList(scopeCounts).map((v, i) =>
                v ? <i key={STATUSES[i]!.key} title={`${STATUSES[i]!.label} ${v}`} className="block h-full" style={{ flex: v, background: STATUSES[i]!.color }} /> : null,
              )}
            </div>
            <div className="grid grid-cols-5 gap-1.5">
              {countsList(scopeCounts).map((v, i) => {
                const st = STATUSES[i]!;
                const hot = st.key === "absent" && v > 0;
                return (
                  <div key={st.key} className={cn("min-w-0 rounded-[10px] px-2.5 py-[7px]", hot ? "bg-danger-tint" : "bg-sunk")}>
                    <small className="flex items-center gap-1.5 text-[11.5px] font-medium whitespace-nowrap text-muted-foreground">
                      <i className="block size-2 rounded-[3px]" style={{ background: st.color }} />
                      {st.key === "on_leave" ? attendanceCopy.status.leaveShort : st.label}
                    </small>
                    <b className={cn("mt-0.5 block font-heading text-xl font-medium", hot && "text-danger", !scopeMarkedN && "text-faint")}>
                      {scopeMarkedN ? v : "–"}
                    </b>
                  </div>
                );
              })}
            </div>
          </div>

          {allDone ? (
            <div>
              <div className="flex items-baseline gap-1.5">
                <div className="text-[12.5px] font-semibold">{t.lastTwoWeeks}</div>
                <span className="text-[12.5px] text-muted-foreground">{t.trendMeta}</span>
              </div>
              <TrendBars rows={trend.data ?? []} today={date} />
            </div>
          ) : null}
        </Card>
      )}

      {/* board + follow up */}
      {sections.length > 0 ? (
        <div className="grid grid-cols-[minmax(0,1fr)_380px] items-start gap-4">
          <Card>
            <CardHead
              title={t.everySection}
              meta={t.everySectionMeta}
              right={
                <div className="flex gap-3.5 text-[12.5px] text-muted-foreground">
                  {STATUSES.slice(0, 4).map((st) => (
                    <span key={st.key} className="inline-flex items-center gap-1.5">
                      <i className="block size-2 rounded-[3px]" style={{ background: st.color }} />
                      {st.key === "on_leave" ? attendanceCopy.status.leaveShort : st.label}
                    </span>
                  ))}
                </div>
              }
            />
            <div className="px-[18px] pt-1.5 pb-[18px]">
              {GROUP_ORDER.map((g) => {
                const list = sections.filter((s) => groupOf(s.className) === g);
                if (list.length === 0) return null;
                const gm = list.filter((s) => s.marked > 0);
                const gp = gm.length ? attendedPct(sumCounts(gm.map((s) => s.counts)), lateCounts) : null;
                return (
                  <div key={g} className="mt-3.5">
                    <h5 className="mb-2 flex items-center gap-2 text-[11.5px] font-semibold tracking-[0.06em] text-faint uppercase">
                      {t.groups[g]}
                      <span className="text-xs font-medium tracking-normal text-muted-foreground normal-case">
                        {t.groupMeta(gp, list.length - gm.length)}
                      </span>
                    </h5>
                    <div className="grid grid-cols-[repeat(auto-fill,minmax(168px,1fr))] gap-2.5">
                      {list.map((s) => (
                        <SectionTile
                          key={s.sectionId}
                          s={s}
                          date={date}
                          lateCounts={lateCounts}
                          on={selected === s.sectionId}
                          onClick={() => setSelected(selected === s.sectionId ? null : s.sectionId)}
                        />
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          </Card>

          <Card className="sticky top-[76px] flex max-h-[calc(100vh-92px)] flex-col overflow-hidden">
            <NoticeContext.Provider value={noticeMap}>
            {selectedSection ? (
              <SectionPanel s={selectedSection} people={people.filter((p) => p.sectionId === selectedSection.sectionId)} date={date} onClose={() => setSelected(null)} />
            ) : readFailed(away) ? (
              <LoadFailed of={[away]} />
            ) : (
              <FollowUp people={people} unmarked={unmarked} tab={tab} setTab={setTab} date={date} loading={away.isLoading} />
            )}
            </NoticeContext.Provider>
          </Card>
        </div>
      ) : null}
    </div>
  );
}

/** A holiday or weekly off with nothing marked: why, when school is next on, and the last day that was marked. */
function DayOff({ what, date, trend, onPick }: { what: string; date: string; trend: { date: string; marked: number; attended: number }[] | undefined; onPick: (date: string) => void }) {
  const { scopeArgs, activeSession } = useActiveContext();
  const calendar = trpc.attendance.calendar.list.useQuery({ ...scopeArgs(), academicYearId: activeSession?.id ?? "" }, { enabled: Boolean(activeSession), staleTime: 5 * 60_000 });
  const next = calendar.data ? nextSchoolDay(calendar.data, date) : null;
  const last = trend?.filter((d) => d.date < date && d.marked > 0).at(-1);
  return (
    <Card className="mb-4 px-6 py-6">
      <div className="flex items-start gap-4">
        <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-sunk text-muted-foreground"><CalendarOffIcon className="size-5" /></span>
        <div className="min-w-0 flex-1">
          <h2 className="font-heading text-[22px] leading-tight font-semibold tracking-[-0.01em]">{what}</h2>
          <p className="mt-1 text-[14.5px] text-muted-foreground">{t.dayOff.body(dayLong(date))}</p>
        </div>
        <Link href="/attendance/calendar" className={btn.secSm}>{t.dayOff.calendar}</Link>
      </div>
      <div className="mt-5 flex flex-wrap gap-x-14 gap-y-4 border-t pt-4">
        <div>
          <div className="text-[12.5px] font-medium text-muted-foreground">{t.dayOff.next}</div>
          {!calendar.data && calendar.isEnabled ? <Skeleton className="mt-1.5 h-5 w-40" /> : <div className="mt-0.5 text-[15px] font-semibold">{next ? dayLong(next) : t.dayOff.nextUnknown}</div>}
        </div>
        {last ? (
          <div>
            <div className="text-[12.5px] font-medium text-muted-foreground">{t.dayOff.last}</div>
            <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[15px] font-semibold">
              <span>{dayLong(last.date)} · {t.dayOff.lastPct(pctText((last.attended / last.marked) * 100))}</span>
              <button type="button" onClick={() => onPick(last.date)} className={btn.secSm}>{t.dayOff.seeLast}</button>
            </div>
          </div>
        ) : null}
      </div>
    </Card>
  );
}

function TrendBars({ rows, today }: { rows: { date: string; marked: number; attended: number }[]; today: string }) {
  if (rows.length === 0) return <p className="mt-6 text-[12.5px] text-muted-foreground">{t.noTrend}</p>;
  const pcts = rows.map((r) => (r.marked ? (r.attended / r.marked) * 100 : 0));
  const floor = Math.max(0, Math.min(...pcts) - 8);
  return (
    <div className="flex h-[108px] items-end gap-1.5 pt-4">
      {rows.map((r, i) => {
        const p = pcts[i]!;
        const now = r.date === today;
        return (
          <div key={r.date} className="flex h-full flex-1 flex-col items-center justify-end gap-[5px]" title={`${dayShort(r.date)} · ${p.toFixed(1)}%`}>
            <em className="text-[10.5px] font-semibold text-muted-foreground not-italic">{now || i === rows.length - 1 ? Math.round(p) : ""}</em>
            <i className={cn("block w-full rounded-t-[5px] rounded-b-[2px]", now ? "bg-present" : "bg-[#BFE3CF]")} style={{ height: `${Math.max(6, ((p - floor) / (100 - floor)) * 100)}%` }} />
            <span className={cn("text-[10.5px] font-medium text-faint", now && "font-semibold text-foreground")}>{Number(r.date.slice(8))}</span>
          </div>
        );
      })}
    </div>
  );
}

function SectionTile({ s, date, lateCounts, on, onClick }: { s: SectionDay; date: string; lateCounts: boolean; on: boolean; onClick: () => void }) {
  const isMarked = s.marked > 0;
  const pct = isMarked ? attendedPct(s.counts, lateCounts) : null;
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onClick}
      onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), onClick())}
      className={cn(
        "flex cursor-pointer flex-col gap-2 rounded-[14px] px-3 pt-[11px] pb-2.5 text-left transition-shadow outline-none focus-visible:ring-[3px] focus-visible:ring-primary/20",
        isMarked ? "bg-card shadow-[inset_0_0_0_1px_var(--line-strong)] hover:shadow-[inset_0_0_0_1px_rgb(16_24_40/0.28),0_4px_12px_rgb(16_24_40/0.06)]" : "bg-[#FFFBF0] shadow-[inset_0_0_0_1.5px_#F0C77A]",
        on && "shadow-[inset_0_0_0_2px_var(--foreground)]",
      )}
    >
      <div className="flex items-center gap-[11px]">
        <StatusRing counts={isMarked ? s.counts : null} size={46}>
          <RingPct pct={pct} className="text-[12.5px]" />
        </StatusRing>
        <div className="min-w-0">
          <b className="block font-heading text-[19px] leading-[1.15] font-semibold tracking-[-0.01em]">{sectionLabel(s.className, s.sectionName)}</b>
          <div className="truncate text-xs text-muted-foreground">
            {isMarked ? (
              <>
                {s.counts.absent ? <span className="font-semibold text-danger">{t.absentN(s.counts.absent)}</span> : <span className="font-semibold text-primary-strong">{t.allHere}</span>}
                {s.counts.late ? ` · ${t.lateN(s.counts.late)}` : ""}
                {s.counts.onLeave ? ` · ${t.leaveN(s.counts.onLeave)}` : ""}
              </>
            ) : (
              <span className="font-semibold text-caution">{t.notMarked}</span>
            )}
          </div>
        </div>
      </div>
      <div className={cn("flex items-center gap-2 border-t pt-[7px] text-[11.5px] text-faint", !isMarked && "border-[#F5E3BD]")}>
        <span className="truncate">{isMarked && s.markedBy ? `${s.markedBy.name.split(" ")[0]} · ${timeOf(s.markedBy.at)}` : t.studentsN(s.students)}</span>
        {!isMarked && s.canMark ? (
          <Link
            href={`/attendance/mark?section=${s.sectionId}&date=${date}`}
            onClick={(e) => e.stopPropagation()}
            className={cn(btn.pri, "ml-auto h-[26px] rounded-lg px-2.5 text-xs")}
          >
            {t.mark}
          </Link>
        ) : null}
      </div>
    </div>
  );
}

/** What a WhatsApp about this day says: the absence and its reason, or a hello. */
function useDayText(): (p: DayListRow) => string | undefined {
  const { m, school } = useParentMessages();
  return (p) => {
    const parent = p.parent?.name ?? "";
    return p.status === "absent"
      ? m?.absent({ parent, child: p.name, school, date: p.date, days: p.absentRun })
      : m?.hello({ parent, child: p.name, school });
  };
}

function MessageButtons({ p }: { p: DayListRow }) {
  const studentId = p.studentId;
  const textOf = useDayText();
  const notice = useContext(NoticeContext).get(studentId);
  const time = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString(intlLocale, { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" }) : "");
  const look = !notice
    ? null
    : notice.state === "told"
      ? { text: t.notice.told(time(notice.at)), title: t.notice.toldHint, cls: "text-primary-strong" }
      : notice.state === "soon"
        ? { text: t.notice.soon(time(notice.at)), title: t.notice.soonHint, cls: "text-muted-foreground" }
        : notice.state === "no_app"
          ? { text: t.notice.noApp, title: t.notice.noAppHint, cls: "text-faint" }
          : { text: t.notice.notSent, title: t.notice.notSentHint, cls: "text-faint" };
  return (
    <div className="flex items-center gap-1.5">
      {look ? (
        <span title={look.title} className={cn("flex items-center gap-1 text-[11.5px] font-medium whitespace-nowrap", look.cls)}>
          <BellIcon className="size-3.5" />
          {look.text}
        </span>
      ) : null}
      {p.parent?.whatsapp ? (
        <WhatsAppButton
          digits={p.parent.whatsapp}
          name={p.parent.name}
          text={textOf(p)}
          className="shadow-[inset_0_0_0_1px_var(--line-strong)]"
        />
      ) : (
        <span
          title={t.noWhatsapp}
          aria-label={t.noWhatsapp}
          className="grid size-[30px] place-items-center rounded-[9px] text-faint opacity-60 shadow-[inset_0_0_0_1px_var(--line-strong)]"
        >
          <WhatsAppIcon className="size-4" />
        </span>
      )}
    </div>
  );
}

function PersonRow({ p, showSection }: { p: DayListRow; showSection: boolean }) {
  const run = p.absentRun ?? 0;
  const open = useOpenStudent();
  return (
    <div className="flex items-center gap-2.5 rounded-[10px] px-2.5 py-2 hover:bg-sunk">
      <Avatar name={p.name} seed={p.studentId} />
      <div className="min-w-0 flex-1">
        <button type="button" onClick={() => open({ studentId: p.studentId, name: p.name, sectionId: p.sectionId, sectionLabel: sectionLabel(p.className, p.sectionName) })} className="block max-w-full truncate text-left text-[13.5px] font-semibold hover:text-primary-strong hover:underline">{p.name}</button>
        <div className="text-[12.5px] text-muted-foreground">
          {showSection ? `${sectionLabel(p.className, p.sectionName)} · ` : ""}
          {t.roll(p.rollNumber)}
        </div>
      </div>
      {p.status === "absent" && run >= 2 ? (
        <span className="rounded-full bg-danger-tint px-[7px] text-[11.5px] leading-5 font-semibold whitespace-nowrap text-danger">{t.nthDay(run)}</span>
      ) : p.status !== "absent" ? (
        <span className={cn("rounded-full px-[7px] text-[11.5px] leading-5 font-semibold whitespace-nowrap", p.status === "late" ? "bg-caution-tint text-caution" : "bg-neutral-tint text-neutral")}>
          {STATUSES.find((x) => x.key === p.status)?.label}
        </span>
      ) : null}
      <MessageButtons p={p} />
    </div>
  );
}

function FollowUp({
  people,
  unmarked,
  tab,
  setTab,
  date,
  loading,
}: {
  people: DayListRow[];
  unmarked: SectionDay[];
  tab: FollowTab;
  setTab: (t: FollowTab) => void;
  date: string;
  loading: boolean;
}) {
  const absent = people.filter((p) => p.status === "absent").sort((a, b) => (b.absentRun ?? 0) - (a.absentRun ?? 0));
  const longRun = absent.filter((p) => (p.absentRun ?? 0) >= 3);
  const rest = absent.filter((p) => (p.absentRun ?? 0) < 3);
  const other = people.filter((p) => p.status !== "absent");
  const current: FollowTab = tab === "unmarked" && unmarked.length === 0 ? "absent" : tab;
  const textOf = useDayText();
  const [queue, setQueue] = useState(false);
  const shown = current === "absent" ? absent : other;
  const tabs: { key: FollowTab; label: string; n: number; tone: string }[] = [
    { key: "absent", label: t.tabAbsent, n: absent.length, tone: "bg-danger-tint text-danger" },
    { key: "other", label: t.tabOther, n: other.length, tone: "bg-neutral-tint text-neutral" },
    ...(unmarked.length ? [{ key: "unmarked" as const, label: t.tabNotMarked, n: unmarked.length, tone: "bg-caution-tint text-caution" }] : []),
  ];
  return (
    <>
      <CardHead title={t.followUp} className="pb-0.5" />
      <div className="flex gap-0.5 border-b px-3.5 pt-2.5">
        {tabs.map((x) => (
          <button
            key={x.key}
            type="button"
            onClick={() => setTab(x.key)}
            className={cn(
              "relative flex h-9 items-center gap-1.5 px-2.5 text-[13px] font-semibold text-muted-foreground",
              current === x.key && "text-foreground after:absolute after:inset-x-1.5 after:-bottom-px after:h-0.5 after:rounded-sm after:bg-foreground",
            )}
          >
            {x.label}
            <span className={cn("rounded-full px-1.5 text-[11.5px] leading-[18px]", x.tone)}>{x.n}</span>
          </button>
        ))}
      </div>
      {current !== "unmarked" ? (
        <div className="mx-2.5 mt-2 mb-1 flex items-center gap-2 rounded-[10px] bg-sunk px-2.5 py-2 text-xs text-muted-foreground">
          <WhatsAppIcon className="size-4 shrink-0 text-[#128C4A]" />
          {t.messagesSoon}
          <button
            type="button"
            disabled={!shown.some((x) => x.parent?.whatsapp)}
            onClick={() => setQueue(true)}
            className={cn(btn.secSm, "ml-auto")}
          >
            <WhatsAppIcon />
            {t.messageAll}
          </button>
        </div>
      ) : null}
      <WhatsAppQueue
        open={queue}
        onOpenChange={setQueue}
        items={shown.map((x) => ({
          key: `${x.studentId}:${x.date}`,
          student: x.name,
          parent: x.parent?.name ?? "",
          digits: x.parent?.whatsapp ?? null,
          text: textOf(x),
        }))}
      />
      <div className="overflow-auto px-2 pt-1 pb-2.5">
        {loading ? (
          <div className="grid gap-2 p-2">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-9 w-full" />)}</div>
        ) : current === "absent" ? (
          absent.length === 0 ? (
            <p className="p-6 text-center text-muted-foreground">{t.nobodyAbsent}</p>
          ) : (
            <>
              {longRun.length ? (
                <>
                  <div className="px-2.5 pt-2.5 pb-1 text-[11.5px] font-semibold tracking-[0.06em] text-danger uppercase">{t.runGroup}</div>
                  {longRun.map((p) => <PersonRow key={p.studentId} p={p} showSection />)}
                  <div className="px-2.5 pt-2.5 pb-1 text-[11.5px] font-semibold tracking-[0.06em] text-faint uppercase">{date === todayIso() ? t.todayGroup : t.pastGroup}</div>
                </>
              ) : null}
              {rest.map((p) => <PersonRow key={p.studentId} p={p} showSection />)}
            </>
          )
        ) : current === "other" ? (
          other.length === 0 ? <p className="p-6 text-center text-muted-foreground">{t.nobodyOther}</p> : other.map((p) => <PersonRow key={p.studentId} p={p} showSection />)
        ) : (
          unmarked.map((s) => (
            <div key={s.sectionId} className="flex items-center gap-2.5 rounded-[10px] px-2.5 py-2 hover:bg-sunk">
              <span className="grid size-[30px] place-items-center rounded-[9px] bg-caution-tint text-[11px] font-semibold text-caution">{s.sectionName}</span>
              <div className="min-w-0 flex-1">
                <div className="text-[13.5px] font-semibold">{sectionLabel(s.className, s.sectionName)}</div>
                <div className="truncate text-[12.5px] text-muted-foreground">{markerNames(s) || t.studentsN(s.students)}</div>
              </div>
              <RemindButton sectionId={s.sectionId} date={date} className={btn.ghostSm} label={t.remind} />
              {s.canMark ? <Link href={`/attendance/mark?section=${s.sectionId}&date=${date}`} className={btn.secSm}>{t.mark}</Link> : null}
            </div>
          ))
        )}
      </div>
    </>
  );
}

/** Up to two names; a longer list is no help on one line. */
const markerNames = (s: SectionDay) => (s.markers.length <= 2 ? s.markers.join(", ") : "");

function SectionPanel({ s, people, date, onClose }: { s: SectionDay; people: DayListRow[]; date: string; onClose: () => void }) {
  const label = sectionLabel(s.className, s.sectionName);
  const { has } = useActiveContext();
  const [cover, setCover] = useState(false);
  const today = todayIso();
  const head = (
    <div className="border-b px-[18px] pt-4 pb-3">
      <button type="button" onClick={onClose} aria-label={t.close} className={cn(btn.iconSm, "float-right")}><XIcon /></button>
      <h3 className="font-heading text-2xl font-semibold tracking-[-0.01em]">{label}</h3>
      <div className="mt-0.5 text-[13px] text-muted-foreground">
        {s.markedBy ? t.markedBy(s.markedBy.name, timeOf(s.markedBy.at)) : t.classTeacher(s.students)}
      </div>
      {s.marked > 0 ? (
        <div className="mt-3 grid grid-cols-4 gap-1.5">
          {[
            [attendanceCopy.status.present, s.counts.present, "text-primary-strong"],
            [attendanceCopy.status.absent, s.counts.absent, "text-danger"],
            [attendanceCopy.status.late, s.counts.late, "text-caution"],
            [attendanceCopy.status.leaveShort, s.counts.onLeave, "text-foreground"],
          ].map(([l, v, c]) => (
            <div key={l as string} className="rounded-[10px] bg-sunk px-2.5 py-[7px]">
              <small className="block text-[11.5px] font-medium text-muted-foreground">{l}</small>
              <b className={cn("font-heading text-[19px] font-medium", v ? (c as string) : "text-faint")}>{v}</b>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
  if (s.marked === 0) {
    return (
      <>
        {head}
        <div className="px-[18px] py-[22px] text-center">
          <Tag tone="cau" dot className="px-3 text-[13px] leading-[26px]">{date === today ? t.notMarkedYet : t.notMarked}</Tag>
          <p className="mt-2.5 mb-4 text-muted-foreground">{date === today ? t.notMarkedBody(markerNames(s)) : t.notMarkedPast}</p>
          <div className="grid gap-2">
            {s.canMark ? <Link href={`/attendance/mark?section=${s.sectionId}&date=${date}`} className={btn.pri}><CheckIcon />{date === today ? t.markNow(label) : t.markFor(label, dayShort(date))}</Link> : null}
            <RemindButton sectionId={s.sectionId} date={date} className={btn.sec} label={t.remindTeacher} />
            {has("attendance:update") && date === today ? <button type="button" className={btn.sec} onClick={() => setCover(true)}><UserPlusIcon />{t.someoneElse}</button> : null}
          </div>
          {cover ? <CoverDialog section={{ id: s.sectionId, label }} onClose={() => setCover(false)} /> : null}
        </div>
      </>
    );
  }
  return (
    <>
      {head}
      <div className="overflow-auto px-2 pt-1 pb-2.5">
        {people.length ? people.map((p) => <PersonRow key={p.studentId} p={p} showSection={false} />) : <p className="p-6 text-center text-muted-foreground">{t.everyoneHere}</p>}
      </div>
      <div className="flex flex-wrap gap-1.5 border-t px-[18px] py-3">
        <Link href={`/attendance/register?section=${s.sectionId}&month=${date.slice(0, 7)}`} className={btn.secSm}><PencilIcon />{t.correct}</Link>
        <Link href={`/attendance/register?section=${s.sectionId}&month=${date.slice(0, 7)}`} className={btn.secSm}>{t.register}</Link>
      </div>
    </>
  );
}

function RemindButton({ sectionId, date, className, label }: { sectionId: string; date: string; className: string; label: string }) {
  const remind = useRemindSections();
  // A reminder is about today's attendance; a past day has nobody to remind.
  if (date !== todayIso()) return null;
  return (
    <button
      type="button"
      disabled={remind.busy}
      title={t.remindHint}
      onClick={() => void remind.send([sectionId])}
      className={className}
    >
      <BellIcon />
      {label}
    </button>
  );
}
