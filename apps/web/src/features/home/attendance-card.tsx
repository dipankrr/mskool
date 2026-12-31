"use client";

import { AlertTriangleIcon, CalendarCheckIcon, ClockIcon, PhoneIcon } from "lucide-react";
import Link from "@/components/link";
import { LoadFailed, readFailed } from "@/components/load-failed";

import { STATUSES, attendedPct, Avatar, countsList, dayLong, dayShort, dayWeekShort, sectionLabel, statusLabel, timeOf } from "@/features/attendance/desk/shared";
import { Card, Skeleton, btn } from "@/features/fees/desk/ui";
import { trpc } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";

import { Blank, Failed, Head, Legend, SubLabel, Swatch, TextLink, pct1, useWidth } from "./bits";
import { homeCopy } from "./copy";
import { shortSection, useAttendance, useBase, type SectionToday } from "./data";
import { tip } from "./tip";

const t = homeCopy.attendance;
const RUNS = 5;

/** The bands every section is coloured by. Same cut-offs in the tiles and the table below. */
export function band(exact: number): { look: "good" | "watch" | "low"; color: string } {
  const pct = Math.round(exact); // by the figure people read, so two tiles saying 92% look alike
  return pct >= 92 ? { look: "good", color: "var(--present)" } : pct >= 85 ? { look: "watch", color: "var(--late)" } : { look: "low", color: "var(--absent)" };
}

function Tile({ s, date, lateCounts }: { s: SectionToday; date: string; lateCounts: boolean }) {
  const name = shortSection(s);
  const look = "relative min-w-0 rounded-[10px] px-[9px] pt-2 pb-[9px] text-left transition-[transform,box-shadow] hover:-translate-y-px motion-reduce:hover:translate-y-0";
  const pct = attendedPct(s.counts, lateCounts);
  if (pct === null) {
    return (
      <Link
        href={s.canMark ? `/attendance/mark?section=${s.sectionId}&date=${date}` : "/attendance"}
        {...tip({ title: `${sectionLabel(s.className, s.sectionName)} · ${t.notMarked}`, rows: [[String(s.students), t.studentsWaiting]], note: s.markers.join(", ") || undefined })}
        className={cn(look, "bg-card outline-[1.5px] -outline-offset-[1.5px] outline-[#C9CFD8] outline-dashed")}
      >
        <span className="flex items-center gap-1 text-xs font-semibold text-ink-2">
          <span className="truncate" title={name}>{name}</span>
          <ClockIcon className="ml-auto size-[13px] shrink-0 text-caution" aria-hidden />
        </span>
        <span className="mt-1.5 block text-[12.5px] leading-tight font-semibold text-caution">{t.toMark}</span>
        <span className="mt-[3px] block truncate text-[11.5px] text-muted-foreground">{s.markers[0]?.split(" ")[0] ?? " "}</span>
      </Link>
    );
  }
  const b = band(pct);
  return (
    <Link
      href={`/attendance/register?section=${s.sectionId}&month=${date.slice(0, 7)}`}
      {...tip({
        title: sectionLabel(s.className, s.sectionName),
        rows: countsList(s.counts).flatMap((n, i) => (n || i < 3 ? [[String(n), STATUSES[i]!.label, STATUSES[i]!.color] as const] : [])),
        note: s.markedBy ? t.markedBy(s.markedBy.name, timeOf(s.markedBy.at)) : undefined,
      })}
      className={cn(look, { good: "bg-[#F1F9F4] shadow-[inset_0_0_0_1px_var(--border)]", watch: "bg-[#FFF8EC] shadow-[inset_0_0_0_1px_var(--border)]", low: "bg-danger-tint shadow-[inset_0_0_0_1px_rgb(220_75_63/0.28)]" }[b.look])}
    >
      <span className="flex items-center gap-1 text-xs font-semibold text-ink-2">
        <span className="truncate" title={name}>{name}</span>
        {b.look === "low" ? <AlertTriangleIcon className="ml-auto size-[13px] shrink-0 text-absent" aria-hidden /> : null}
      </span>
      <span className="mt-[3px] block font-heading text-xl leading-[1.1] font-medium tracking-[-0.01em]">
        {Math.round(pct)}
        <small className="ml-px text-xs text-muted-foreground">%</small>
      </span>
      <span className="mt-1.5 block h-1 overflow-hidden rounded-full bg-foreground/8">
        <i className="block h-full rounded-full" style={{ width: `${pct}%`, background: b.color }} />
      </span>
    </Link>
  );
}

/** The day's marks as one bar, each part as long as its share of the school. */
function DayBar({ parts, total }: { parts: { label: string; n: number; color: string; ink: string }[]; total: number }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const shown = parts.filter((p) => p.n > 0);
  return (
    <div ref={ref} className="mx-[18px] mt-4 flex h-7 gap-0.5" role="img" aria-label={shown.map((p) => `${p.label} ${p.n}`).join(", ")}>
      {shown.map((p) => (
        <span
          key={p.label}
          className="flex h-full min-w-[3px] items-center overflow-hidden rounded px-0 text-[12.5px] font-semibold"
          style={{ flex: `${p.n} 0 0`, background: p.color, color: p.ink }}
          {...tip({ title: p.label, rows: [[String(p.n), t.ofAll(pct1((p.n / total) * 100), total), p.color]] })}
        >
          {(p.n / total) * width >= String(p.n).length * 8 + 18 ? <span className="px-2">{p.n}</span> : null}
        </span>
      ))}
    </div>
  );
}

function Runs({ date, days }: { date: string; days: string[] }) {
  const { args, ready } = useBase();
  const away = trpc.attendance.dayList.useQuery({ ...args, from: date, to: date, awayOnly: true }, { enabled: ready, staleTime: 60_000 });
  const all = (away.data ?? []).filter((r) => (r.absentRun ?? 0) >= 3).sort((a, b) => b.absentRun! - a.absentRun! || a.name.localeCompare(b.name));
  const rows = all.slice(0, RUNS);
  const sections = [...new Set(rows.map((r) => r.sectionId))];
  const scope = { organizationId: args.organizationId, schoolId: args.schoolId };
  const history = trpc.useQueries((q) => sections.map((sectionId) => q.attendance.statusHistory({ ...scope, sectionId, fromDate: days[0] ?? date, toDate: date }, { enabled: ready && days.length > 0, staleTime: 60_000 })));
  const marks = new Map(history.flatMap((h) => h.data ?? []).map((m) => [`${m.studentId}${m.date}`, m.status]));
  return (
    <>
      <SubLabel right={rows.length ? t.last7 : undefined}>{t.runs}</SubLabel>
      {away.isLoading ? (
        <div className="px-[18px] pb-4">
          <Skeleton className="h-10 w-full" />
        </div>
      ) : readFailed(away) ? (
        <LoadFailed of={[away]} className="pt-0 pb-4 text-[13px]" />
      ) : rows.length === 0 ? (
        <p className="px-[18px] pb-4 text-[13px] text-muted-foreground">{t.noRuns}</p>
      ) : (
        <ul className="px-2.5 pb-2.5">
          {rows.map((r) => (
            <li key={r.studentId} className="grid grid-cols-[32px_minmax(0,1fr)_auto_auto] items-center gap-3 rounded-[10px] px-2 py-[7px] hover:bg-sunk">
              <Avatar name={r.name} seed={r.studentId} size={32} />
              <Link href={`/students/${r.studentId}`} className="min-w-0">
                <b className="block truncate leading-tight font-semibold">{r.name}</b>
                <span className="block truncate text-[12.5px] text-muted-foreground">
                  {shortSection(r)}
                  {r.parent ? ` · ${r.parent.name}` : ""}
                </span>
              </Link>
              <div className="flex items-center gap-[3px]" role="img" aria-label={t.days(r.absentRun!)}>
                {days.map((d) => {
                  const status = marks.get(`${r.studentId}${d}`);
                  return <i key={d} className="hidden size-[11px] rounded-[3px] sm:block" style={{ background: status ? STATUSES.find((s) => s.key === status)?.color : "#DCE0E7" }} {...tip({ title: dayWeekShort(d), rows: [[status ? statusLabel(status) : t.notMarked, ""]] })} />;
                })}
                <em className="ml-2 min-w-11 text-xs font-semibold text-danger not-italic">{t.days(r.absentRun!)}</em>
              </div>
              {r.parent?.phone ? (
                <a href={`tel:${r.parent.phone}`} title={`${t.call(r.parent.name)} · ${r.parent.phone}`} aria-label={t.call(r.parent.name)} className="grid size-8 place-items-center rounded-[9px] bg-primary-tint text-primary-strong hover:bg-[#D5EEDF]">
                  <PhoneIcon className="size-[15px]" aria-hidden />
                </a>
              ) : (
                <span className="grid size-8 place-items-center text-faint" title={t.noParent}>–</span>
              )}
            </li>
          ))}
          {all.length > RUNS ? (
            <li className="px-2 pt-1">
              <TextLink href="/attendance">{t.allAbsent(all.length - RUNS)}</TextLink>
            </li>
          ) : null}
        </ul>
      )}
    </>
  );
}

export function AttendanceCard() {
  const a = useAttendance();
  const { has } = useBase();
  if (!a.enabled) return null;
  const head = (
    <Head
      icon={CalendarCheckIcon}
      hue="attendance"
      title={a.isToday ? t.today : t.on(dayLong(a.date))}
      meta={a.off && !a.isToday ? t.noSchool(a.off.reason ?? homeCopy.calendar.off) : a.updatedAt && a.isToday ? t.asOf(timeOf(new Date(a.updatedAt).toISOString())) : null}
      right={<TextLink href="/attendance/register">{t.openRegister}</TextLink>}
    />
  );
  if (a.failed) return <Card className="h-full">{head}<Failed retry={a.retry} /></Card>;
  if (a.loading || !a.day) {
    return (
      <Card className="h-full">
        {head}
        <div className="flex flex-col gap-4 p-[18px]">
          <Skeleton className="h-11 w-40" />
          <Skeleton className="h-7 w-full" />
          <Skeleton className="h-44 w-full" />
        </div>
      </Card>
    );
  }
  const d = a.day;
  if (d.marked.length === 0 && a.previous.length === 0) {
    return (
      <Card className="flex h-full flex-col">
        {head}
        <div className="grid flex-1 place-items-center">
          <Blank title={t.none} body={t.noneBody} action={has("attendance:create") ? <Link href="/attendance/mark" className={btn.secSm}>{t.mark}</Link> : undefined} />
        </div>
      </Card>
    );
  }
  const last = a.previous.at(-1);
  const total = d.markedStudents + d.waiting;
  const [present = 0, late = 0, absent = 0, leave = 0, half = 0] = countsList(d.counts);
  const parts = [
    { label: STATUSES[0]!.label, n: present, color: "var(--present)", ink: "#fff" },
    { label: STATUSES[1]!.label, n: late, color: "var(--late)", ink: "#101828" },
    { label: STATUSES[2]!.label, n: absent, color: "var(--absent)", ink: "#fff" },
    { label: t.others, n: leave + half, color: "#98A2B3", ink: "#fff" },
    { label: t.notMarked, n: d.waiting, color: "#DCE0E7", ink: "#344054" },
  ];
  const [p0, p1, p2, p3, p4] = t.present(d.attended, d.markedStudents);
  // The last seven marked days up to the day shown.
  const days = [...a.previous.map((x) => x.date), ...(d.marked.length ? [a.date] : [])].slice(-7);
  return (
    <Card className="h-full">
      {head}
      <div className="flex flex-wrap items-end gap-4 px-[18px] pt-3">
        <div className={cn("font-heading leading-[0.95] font-medium tracking-[-0.02em] [&_small]:text-[22px] [&_small]:tracking-normal [&_small]:text-muted-foreground", d.early ? "text-[40px]" : "text-5xl")}>
          {d.early || d.pct === null ? <>{d.marked.length}<small>{t.early(d.sections.length)}</small></> : <>{d.pct.toFixed(1)}<small className="ml-0.5">%</small></>}
        </div>
        <div className="pb-1 text-[13px] text-muted-foreground [&_b]:font-semibold [&_b]:text-foreground">
          {d.early || d.pct === null ? (
            <>
              {t.earlySub}
              <br />
              {last ? t.lastDay(dayShort(last.date), pct1((last.attended / last.marked) * 100)) : t.earlyPlain}
            </>
          ) : (
            <>
              {p0}<b>{p1}</b>{p2}<b>{p3}</b>{p4}
              <br />
              {d.unmarked.length ? t.waiting(d.waiting, d.unmarked.length) : t.allIn}
            </>
          )}
        </div>
      </div>
      <DayBar parts={parts} total={total} />
      <Legend className="px-[18px] pt-2.5">
        {parts.filter((p, i) => i < 3 || p.n > 0).map((p) => (
          <span key={p.label}><Swatch color={p.color} />{p.label} <b className="tabular-nums">{p.n}</b></span>
        ))}
      </Legend>
      <SubLabel
        right={(["good", "watch", "low"] as const).map((k) => (
          <span key={k} className="inline-flex items-center gap-[5px] text-xs">
            <Swatch color={{ good: "var(--present)", watch: "var(--late)", low: "var(--absent)" }[k]} />
            {t.bands[k]}
          </span>
        ))}
      >
        {t.each}
      </SubLabel>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(84px,1fr))] gap-1.5 px-[18px]">
        {d.sections.map((s) => <Tile key={s.sectionId} s={s} date={a.date} lateCounts={a.lateCounts} />)}
      </div>
      <Runs date={d.marked.length ? a.date : (last?.date ?? a.date)} days={days} />
    </Card>
  );
}
