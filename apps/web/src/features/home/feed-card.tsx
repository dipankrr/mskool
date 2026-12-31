"use client";

import Link from "@/components/link";
import type { ReactNode } from "react";

import { countsList, dayShort, sectionLabel, timeOf } from "@/features/attendance/desk/shared";
import { modeLabel, rupees } from "@/features/fees/desk/format";
import { Card, Skeleton } from "@/features/fees/desk/ui";
import { trpc } from "@/lib/trpc/client";

import { Blank, Failed, Head } from "./bits";
import { homeCopy } from "./copy";
import { useAttendance, useBase, useSchool } from "./data";

const t = homeCopy.feed;
const SHOWN = 8;
const IST_DATE = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" });

type Item = { id: string; at: string; color: string; href: string; text: ReactNode; sub: string };

/** Receipts, sections marked and admissions, newest first. */
export function FeedCard() {
  const { args, has, ready, today } = useBase();
  const receipts = trpc.fees.dashboard.receipts.useQuery({ ...args, pageSize: SHOWN }, { enabled: ready && has("fee_payment:read"), staleTime: 30_000 });
  const attendance = useAttendance();
  const school = useSchool();
  if (!has("fee_payment:read") && !attendance.enabled && !has("student:read")) return null;

  const items: Item[] = [
    ...(receipts.data?.rows ?? [])
      .filter((r) => r.status === "cleared" || r.status === "pending")
      .map((r) => {
        const [a, amount, b] = t.received(rupees(r.totalAmount), r.studentName);
        return { id: r.id, at: String(r.createdAt), color: "var(--area-fees)", href: `/fees/students/${r.studentId}`, text: <>{a}<b>{amount}</b>{b}</>, sub: [r.className && r.sectionName ? sectionLabel(r.className, r.sectionName) : r.className, modeLabel(r.mode)].filter(Boolean).join(" · ") };
      }),
    ...(attendance.day?.marked ?? []).flatMap((s) => {
      if (!s.markedBy) return [];
      const absent = countsList(s.counts)[2] ?? 0;
      return [{ id: s.sectionId, at: s.markedBy.at, color: absent ? "var(--absent)" : "var(--present)", href: `/attendance/register?section=${s.sectionId}`, text: t.marked(sectionLabel(s.className, s.sectionName)), sub: t.markedSub(s.present, s.marked, absent) }];
    }),
    ...(school.data?.admitted ?? []).map((s) => {
      const [a, name, b] = t.admitted(s.name, s.sectionName ? sectionLabel(s.className, s.sectionName) : s.className);
      return { id: s.studentId, at: s.at, color: "var(--area-staff)", href: `/students/${s.studentId}`, text: <>{a}<b>{name}</b>{b}</>, sub: "" };
    }),
  ]
    .sort((x, y) => Date.parse(y.at) - Date.parse(x.at))
    .slice(0, SHOWN);
  const failed = receipts.isError || attendance.failed || school.isError;
  const loading = receipts.isLoading || attendance.loading || school.isLoading;

  return (
    <Card className="flex h-full flex-col">
      <Head title={t.title} />
      {loading ? (
        <div className="flex flex-col gap-3.5 p-[18px]">{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-4 w-full" />)}</div>
      ) : items.length === 0 && failed ? (
        <div className="grid flex-1 place-items-center"><Failed retry={() => { attendance.retry(); void Promise.all([receipts, school].map((q) => (q.isError ? q.refetch() : null))); }} /></div>
      ) : items.length === 0 ? (
        <div className="grid flex-1 place-items-center"><Blank title={t.none} body={t.noneBody} /></div>
      ) : (
        <ol className="relative px-2.5 pt-2.5 pb-3.5 before:absolute before:top-7 before:bottom-8 before:left-[27.5px] before:w-px before:bg-line-strong">
          {items.map((i) => {
            const day = IST_DATE.format(new Date(i.at));
            return (
              <li key={i.id}>
                <Link href={i.href} className="grid grid-cols-[20px_1fr_auto] gap-2.5 rounded-[10px] px-2 py-[7px] text-[13px] leading-[1.4] hover:bg-sunk">
                  <span className="relative z-[1] mx-auto mt-[5px] size-[9px] rounded-full shadow-[0_0_0_3px_var(--card)]" style={{ background: i.color }} aria-hidden />
                  <span className="min-w-0 [&_b]:font-semibold">
                    {i.text}
                    {i.sub ? <span className="text-muted-foreground"> · {i.sub}</span> : null}
                  </span>
                  <time dateTime={i.at} className="text-xs leading-[18px] whitespace-nowrap text-muted-foreground tabular-nums">{day === today ? timeOf(i.at) : dayShort(day)}</time>
                </Link>
              </li>
            );
          })}
        </ol>
      )}
    </Card>
  );
}
