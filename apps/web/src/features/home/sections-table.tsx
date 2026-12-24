"use client";

import { AlertTriangleIcon, ChevronRightIcon, ClockIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { Avatar, attendedPct, dayShort, sectionLabel } from "@/features/attendance/desk/shared";
import { monthLong, monthShort, paise } from "@/features/fees/desk/format";
import { Card, Seg, Skeleton, Tag, btn, td, th } from "@/features/fees/desk/ui";
import { ALONE, trpc } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";

import { band } from "./attendance-card";
import { Failed, Head, pct1 } from "./bits";
import { homeCopy } from "./copy";
import { useAttendance, useBase, useFees } from "./data";
import { tip } from "./tip";

const t = homeCopy.sections;
const SHOWN = 15;

function RowSpark({ values }: { values: readonly number[] }) {
  const W = 92;
  const H = 24;
  const low = Math.min(78, ...values);
  const x = (i: number) => (values.length === 1 ? W / 2 : 4 + (i * (W - 8)) / (values.length - 1));
  const y = (v: number) => 4 + (H - 8) * (1 - (v - low) / (100 - low));
  const last = values.at(-1)!;
  return (
    <svg width={W} height={H} aria-hidden>
      <path d={values.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join("")} fill="none" stroke="#B8C0CC" strokeWidth={1.75} strokeLinejoin="round" />
      <circle cx={x(values.length - 1)} cy={y(last)} r={3.5} fill={band(last).color} stroke="#fff" strokeWidth={1.5} />
    </svg>
  );
}

function MiniBar({ pct, color }: { pct: number; color: string }) {
  return (
    <span className="flex items-center gap-2.5">
      <span className="h-1.5 w-[clamp(40px,4vw,84px)] overflow-hidden rounded-full bg-neutral-tint">
        <i className="block h-full rounded-full" style={{ width: `${Math.min(100, pct)}%`, background: color }} />
      </span>
      <b className="min-w-9 font-semibold tabular-nums">{Math.round(pct)}%</b>
    </span>
  );
}

/** Every section on one line: the day, the session and the month's fees. */
export function SectionsTable() {
  const router = useRouter();
  const { args, has, ready } = useBase();
  const a = useAttendance();
  const fees = useFees();
  const monthly = trpc.attendance.monthly.useQuery(args, { ...ALONE, enabled: a.enabled, staleTime: 5 * 60_000 });
  const teaching = trpc.assignment.overview.useQuery(args, { ...ALONE, enabled: ready && has("teacher_assignment:read") && a.enabled, staleTime: 60_000, retry: false });
  const [sort, setSort] = useState<"need" | "order">("need");
  const [all, setAll] = useState(false);
  if (!a.enabled) return null;

  const teachers = new Map((teaching.data?.sections ?? []).map((s) => [s.sectionId, s.classTeacher]));
  const showTeacher = has("teacher_assignment:read") && (teaching.data?.classTeachersEnabled ?? true) && !teaching.isError;
  const feeOf = new Map((fees.home?.sections ?? []).map((s) => [s.sectionId, s]));
  const showFees = fees.enabled && !fees.none && !fees.failed;
  const key = (r: { year: number; month: number }) => `${r.year}-${String(r.month).padStart(2, "0")}`;
  const latest = (monthly.data ?? []).map(key).sort().at(-1);

  const rows = (a.day?.sections ?? []).map((s) => {
    const months = (monthly.data ?? []).filter((m) => m.sectionId === s.sectionId && m.marked > 0).sort((x, y) => key(x).localeCompare(key(y)));
    const marked = months.reduce((n, m) => n + m.marked, 0);
    const fee = feeOf.get(s.sectionId);
    const billed = paise(fee?.billed);
    return {
      s,
      pct: attendedPct(s.counts, a.lateCounts),
      months: months.map((m) => ({ key: key(m), pct: (m.attended / m.marked) * 100 })),
      session: marked ? (months.reduce((n, m) => n + m.attended, 0) / marked) * 100 : null,
      below: months.find((m) => key(m) === latest)?.below75 ?? 0,
      paid: billed > 0n ? Number((paise(fee?.paid) * 100n) / billed) : null,
    };
  });
  // Unmarked first, then low today, then students falling below 75%, then the rest from the lowest.
  const need = (r: (typeof rows)[number]) => (r.pct === null ? -1000 : band(r.pct).look === "low" ? -500 + r.pct : r.below ? -200 - Math.min(r.below, 99) : r.pct);
  const sorted = sort === "need" ? [...rows].sort((x, y) => need(x) - need(y)) : rows;
  const shown = all ? sorted : sorted.slice(0, SHOWN);

  return (
    <Card className="overflow-hidden">
      <Head
        title={t.title}
        meta={showFees ? t.meta : t.metaNoFees}
        right={<Seg label={t.sort} value={sort} onChange={setSort} options={[{ value: "need", label: t.need }, { value: "order", label: t.order }]} />}
      />
      {a.failed ? (
        <Failed retry={a.retry} />
      ) : a.loading ? (
        <div className="flex flex-col gap-3 p-[18px]">{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-6 w-full" />)}</div>
      ) : (
        <div className="overflow-x-auto pt-2 pb-1.5">
          <table className="w-full border-separate border-spacing-0 text-[13.5px] [&_td:first-child]:pl-[18px] [&_th:first-child]:pl-[18px] [&_tr:last-child>td]:border-b-0">
            <thead>
              <tr>
                <th className={th}>{t.cols.section}</th>
                {showTeacher ? <th className={th}>{t.cols.teacher}</th> : null}
                <th className={cn(th, "text-right")}>{t.cols.students}</th>
                <th className={th}>{a.isToday ? t.cols.today : t.cols.onDay(dayShort(a.date))}</th>
                <th className={th}>{t.cols.session}</th>
                <th className={cn(th, "text-right")} title={t.belowTip}>{t.cols.below}</th>
                {showFees ? <th className={th}>{t.cols.fees(fees.month ? monthLong(fees.month.key) : "")}</th> : null}
                <th className={th} aria-hidden />
              </tr>
            </thead>
            <tbody>
              {shown.map(({ s, pct, months, session, below, paid }) => {
                const name = sectionLabel(s.className, s.sectionName);
                const teacher = teachers.get(s.sectionId);
                const href = `/classes/${s.classId}`;
                return (
                  <tr key={s.sectionId} className="cursor-pointer hover:[&>td]:bg-sunk" onClick={() => router.push(href)}>
                    <td className={cn(td, "font-semibold")}>{name}</td>
                    {showTeacher ? (
                      <td className={td}>
                        {teacher ? (
                          <span className="flex items-center gap-[9px]"><Avatar name={teacher.name} seed={teacher.staffId} size={28} />{teacher.name}</span>
                        ) : teaching.isLoading ? <Skeleton className="h-4 w-28" /> : <span className="text-muted-foreground">{t.noTeacher}</span>}
                      </td>
                    ) : null}
                    <td className={cn(td, "text-right tabular-nums")}>{s.students}</td>
                    <td className={td}>
                      {pct === null ? (
                        <Tag tone="cau"><ClockIcon className="size-3" aria-hidden />{t.notMarked}</Tag>
                      ) : (
                        <span className="flex items-center gap-2.5">
                          <MiniBar pct={pct} color={band(pct).color} />
                          {band(pct).look === "low" ? <Tag tone="cri"><AlertTriangleIcon className="size-3" aria-hidden />{t.low}</Tag> : null}
                        </span>
                      )}
                    </td>
                    <td className={td}>
                      {session === null ? (
                        <span className="text-faint">–</span>
                      ) : (
                        <span className="flex items-center gap-2.5" {...tip({ title: t.monthByMonth(name), rows: months.map((m) => [pct1(m.pct), monthShort(m.key)] as const) })}>
                          <RowSpark values={months.map((m) => m.pct)} />
                          <b className="font-semibold tabular-nums">{pct1(session)}</b>
                        </span>
                      )}
                    </td>
                    <td className={cn(td, "text-right")}>{below ? <Tag tone={below >= 3 ? "cri" : "cau"}>{below}</Tag> : <span className="text-faint">–</span>}</td>
                    {showFees ? <td className={td}>{paid === null ? <span className="text-faint">–</span> : <MiniBar pct={paid} color="var(--area-fees)" />}</td> : null}
                    <td className={cn(td, "w-10 pr-3 pl-0 text-right")}>
                      <Link href={href} className={btn.iconSm} aria-label={t.openClass(name)} onClick={(e) => e.stopPropagation()}><ChevronRightIcon aria-hidden /></Link>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {sorted.length > SHOWN ? (
            <div className="border-t px-[18px] pt-3 pb-2">
              <button type="button" className={cn(btn.link, "text-[13px]")} onClick={() => setAll(!all)}>{all ? t.fewer : t.all(sorted.length)}</button>
            </div>
          ) : null}
        </div>
      )}
    </Card>
  );
}
