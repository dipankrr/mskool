"use client";

import { AlertTriangleIcon, ArrowDownIcon, ArrowUpIcon, CalendarCheckIcon, UsersIcon, WalletIcon } from "lucide-react";
import Link from "@/components/link";
import type { ReactNode } from "react";

import { dayShort, dayWeekShort } from "@/features/attendance/desk/shared";
import { localMonthLabel, monthLong, monthShort, paise, rupees } from "@/features/fees/desk/format";
import { Skeleton } from "@/features/fees/desk/ui";
import { cn } from "@/lib/utils";

import { AreaIcon, SparkBars, SparkLine, pct1, shortMoney, tileMoney, type Hue, type Icon } from "./bits";
import { homeCopy } from "./copy";
import { signed, useAttendance, useBase, useFees, useSchool } from "./data";
import { addDays } from "./logic";

const t = homeCopy.kpi;

function Delta({ tone, dir, children }: { tone: "good" | "bad" | "flat"; dir?: "up" | "down"; children: ReactNode }) {
  const Arrow = dir === "up" ? ArrowUpIcon : ArrowDownIcon;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-[3px] rounded-full px-[7px] text-[12.5px] leading-[21px] font-semibold whitespace-nowrap",
        { good: "bg-primary-tint text-primary-strong", bad: "bg-danger-tint text-danger", flat: "bg-neutral-tint text-neutral" }[tone],
      )}
    >
      {dir ? <Arrow className="size-[11px]" strokeWidth={2.6} aria-hidden /> : null}
      {children}
    </span>
  );
}

function Kpi({ href, icon, hue, label, side, value, unit, delta, sub, quiet, loading, children }: {
  href: string; icon: Icon; hue: Hue; label: string; side?: string; value: string; unit?: string; delta?: ReactNode; sub: ReactNode; quiet?: boolean; loading: boolean; children?: ReactNode;
}) {
  return (
    <Link href={href} className="flex min-w-0 flex-col rounded-[14px] bg-card px-[18px] pt-4 pb-3.5 shadow-card transition-shadow hover:shadow-[0_0_0_1px_var(--line-strong),0_6px_18px_rgb(16_24_40/0.07)]">
      <div className="flex min-w-0 items-center gap-2 text-[13px] font-semibold whitespace-nowrap text-ink-2">
        <AreaIcon icon={icon} hue={hue} size={24} />
        {label}
        {side ? <span className="ml-auto min-w-0 truncate text-xs font-medium text-muted-foreground">{side}</span> : null}
      </div>
      {loading ? (
        <div className="mt-3 flex flex-col gap-2.5">
          <Skeleton className="h-8 w-28" />
          <Skeleton className="h-3.5 w-40" />
          <Skeleton className="mt-1 h-9 w-full" />
        </div>
      ) : (
        <>
          <div className="mt-3 flex flex-wrap items-baseline gap-x-2 gap-y-1">
            <span className={cn("font-heading text-[clamp(28px,2.5vw,36px)] leading-none font-medium tracking-[-0.02em]", quiet && "text-muted-foreground")}>
              {value}
              {unit ? <small className="ml-0.5 text-lg tracking-normal text-muted-foreground">{unit}</small> : null}
            </span>
            {delta}
          </div>
          <div className="mt-1.5 truncate text-[12.5px] text-muted-foreground [&_b]:font-semibold [&_b]:text-foreground">{sub}</div>
          <div className="mt-3">{children}</div>
        </>
      )}
    </Link>
  );
}

function PresentKpi() {
  const a = useAttendance();
  if (!a.enabled || a.failed) return null;
  const base = { href: "/attendance", icon: CalendarCheckIcon, hue: "attendance" as const };
  const rate = (d: { attended: number; marked: number }) => (d.attended / d.marked) * 100;
  const last = a.previous.at(-1);
  if (a.loading || !a.day) return <Kpi {...base} label={t.presentToday} value="" sub="" loading />;

  const points = a.previous.slice(-13).map((d) => ({ label: dayWeekShort(d.date), value: rate(d), text: pct1(rate(d)), note: t.present }));
  const spark = (list: typeof points) => <SparkLine points={list} color="var(--present)" lo={85} hi={100} />;
  if (a.day.early || a.day.pct === null) {
    const delta = a.isToday && a.day.sections.length > 0 ? <Delta tone="flat">{t.early(a.day.marked.length, a.day.sections.length)}</Delta> : null;
    return (
      <Kpi {...base} quiet loading={false} label={last ? t.presentOn(dayShort(last.date)) : t.presentToday} value={last ? rate(last).toFixed(1) : "–"} unit={last ? "%" : ""} delta={delta} sub={last ? t.earlySub : t.noMarks}>
        {spark(points)}
      </Kpi>
    );
  }
  const pct = a.day.pct;
  const avg = points.length ? points.reduce((sum, p) => sum + p.value, 0) / points.length : null;
  const diff = avg === null ? 0 : pct - avg;
  const flat = Math.abs(diff) < 0.5;
  const [n, rest] = t.ofMarked(a.day.attended, a.day.markedStudents, avg === null ? null : pct1(avg));
  return (
    <Kpi
      {...base}
      loading={false}
      label={a.isToday ? t.presentToday : t.presentOn(dayShort(a.date))}
      side={a.isToday && a.day.unmarked.length ? t.toMark(a.day.unmarked.length) : undefined}
      value={pct.toFixed(1)}
      unit="%"
      delta={avg === null ? null : <Delta tone={flat ? "flat" : diff > 0 ? "good" : "bad"} dir={flat ? undefined : diff > 0 ? "up" : "down"}>{t.points(`${diff >= 0 ? "+" : "−"}${Math.abs(diff).toFixed(1)}`)}</Delta>}
      sub={<><b>{n}</b>{rest}</>}
    >
      {spark([...points, { label: dayWeekShort(a.date), value: pct, text: pct1(pct), note: t.present }])}
    </Kpi>
  );
}

function FeeKpis() {
  const f = useFees();
  const today = useBase().today;
  if (!f.enabled || f.failed || f.none) return null;
  const collected = { href: "/fees", icon: WalletIcon, hue: "fees" as const };
  const owed = { href: "/fees/dues", icon: AlertTriangleIcon, hue: "danger" as const, label: t.owedNow };
  if (!f.overview || !f.home || !f.month || !f.desk) {
    return (
      <>
        <Kpi {...collected} label={t.collectedTitle} value="" sub="" loading />
        <Kpi {...owed} value="" sub="" loading />
      </>
    );
  }
  const m = f.month;
  const big = tileMoney(m.collected);
  const ahead = m.sameDay === null ? null : m.collected - m.sameDay;
  const amounts = new Map(f.home.daily.map((d) => [d.date, d.amount]));
  const days = Array.from({ length: 14 }, (_, i) => addDays(today, i - 13)).map((date) => {
    const amount = amounts.get(date) ?? "0.00";
    return { label: dayWeekShort(date), value: Number(amount), text: shortMoney(signed(amount)), note: t.collected };
  });

  const all = paise(f.overview.allTimeDue);
  const older = all - paise(f.overview.dueThisMonth);
  const dueBig = tileMoney(all);
  const [n, owes] = t.owes(f.overview.studentsWithDue);
  // Months with nothing left to pay before the first unpaid one say nothing.
  const firstOwed = f.overview.trend.findIndex((x) => paise(x.balance) > 0n);
  const months = firstOwed < 0 ? [] : f.overview.trend.slice(firstOwed);
  return (
    <>
      <Kpi
        {...collected}
        loading={false}
        label={t.collectedIn(monthLong(m.key))}
        value={big.value}
        unit={big.unit}
        delta={ahead === null || ahead === 0n ? null : <Delta tone={ahead > 0n ? "good" : "bad"} dir={ahead > 0n ? "up" : "down"}>{ahead > 0n ? t.ahead(shortMoney(ahead)) : t.behind(shortMoney(-ahead))}</Delta>}
        sub={`${m.billed > 0n ? t.ofBilled(shortMoney(m.billed)) : t.nothingBilled}${m.previous && m.sameDay !== null ? ` · ${t.monthHad(monthShort(m.previous), shortMoney(m.sameDay))}` : ""}`}
      >
        <SparkBars points={days} color="var(--area-fees)" />
      </Kpi>
      <Kpi
        {...owed}
        loading={false}
        side={months.length > 1 ? t.byMonth : undefined}
        value={dueBig.value}
        unit={dueBig.unit}
        delta={older > 0n ? <Delta tone="bad">{t.older(shortMoney(older))}</Delta> : null}
        sub={all > 0n ? <><b>{n}</b>{owes}</> : t.nothingOwed}
      >
        {months.length ? (
          <SparkBars color="var(--absent)" points={months.map((x) => ({ label: localMonthLabel(x.label), value: Number(x.balance), text: rupees(x.balance), note: t.stillOwedFor(localMonthLabel(x.label)) }))} />
        ) : null}
      </Kpi>
    </>
  );
}

function StudentsKpi() {
  const q = useSchool();
  if (q.isError || (!q.data && !q.isLoading)) return null;
  const base = { href: "/students", icon: UsersIcon, hue: "students" as const, label: t.students };
  if (!q.data) return <Kpi {...base} value="" sub="" loading />;
  const { byMonth, students, sections, left } = q.data;
  const last = byMonth.at(-1);
  const month = last && byMonth.length > 1 ? last.students - byMonth.at(-2)!.students : 0;
  const since = last ? last.students - byMonth[0]!.students : 0;
  const sign = (n: number) => `${n > 0 ? "+" : "−"}${Math.abs(n)}`;
  const [n, from] = t.since(sign(since), byMonth[0] ? monthLong(byMonth[0].month) : "");
  return (
    <Kpi
      {...base}
      loading={false}
      side={t.sections(sections.length)}
      value={String(students.total)}
      delta={month ? <Delta tone={month > 0 ? "good" : "bad"} dir={month > 0 ? "up" : "down"}>{t.thisMonth(Math.abs(month))}</Delta> : null}
      sub={<>{since ? <><b>{n}</b>{from}</> : null}{since && left ? " · " : ""}{left ? t.left(left) : ""}{!since && !left ? <>&nbsp;</> : null}</>}
    >
      <SparkLine color="var(--area-students)" points={byMonth.map((x) => ({ label: monthLong(x.month), value: x.students, text: String(x.students), note: t.studying }))} />
    </Kpi>
  );
}

export function Kpis() {
  return (
    <div className="col-span-full grid grid-cols-[repeat(auto-fit,minmax(min(100%,206px),1fr))] gap-4">
      <PresentKpi />
      <FeeKpis />
      <StudentsKpi />
    </div>
  );
}
