"use client";

import Link from "@/components/link";
import type { ReactNode } from "react";

import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { useActiveContext } from "@/features/session/active-context";
import { errorMessage } from "@/lib/errors";
import { trpc } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";

import { modeLabel, monthLong, paise, rupees, rupeesOf } from "../format";
import { Skeleton, btn } from "../ui";

import { reportCopy as t } from "./copy";
import { dayLong, dayTaken, wayColor, type ReportClass, type ReportDay } from "./report-page";

/** The two lists behind the report: one day's receipts, and one class's unpaid students. */

const PAGE = 100;
/** Receipts whose money never arrived, or hasn't yet: listed, but in no total. */
const NOT_IN = new Set(["pending", "bounced", "cancelled"]);

function Frame({ open, title, sub, children, link, onClose }: { open: boolean; title: string; sub: string; children: ReactNode; link: { href: string; label: string }; onClose: () => void }) {
  return (
    <Sheet open={open} onOpenChange={(next) => (next ? undefined : onClose())}>
      <SheetContent className="w-full data-[side=right]:sm:max-w-[420px]">
        <div className="border-b px-6 pt-5 pb-4 pr-14">
          <SheetTitle className="font-heading text-2xl leading-tight font-semibold">{title}</SheetTitle>
          <SheetDescription className="mt-1 text-sm text-muted-foreground">{sub}</SheetDescription>
        </div>
        <div className="flex-1 overflow-y-auto px-6 py-1">{children}</div>
        <div className="border-t px-6 py-3.5">
          <Link href={link.href} className={btn.sec}>
            {link.label}
          </Link>
        </div>
      </SheetContent>
    </Sheet>
  );
}

function Row({ href, name, meta, amount, note, off }: { href: string; name: string; meta: ReactNode; amount: string; note?: ReactNode; off?: boolean }) {
  return (
    <div className="flex justify-between gap-4 border-t py-2.5 first:border-t-0">
      <span className="min-w-0">
        <Link href={href} className="block truncate font-semibold hover:underline">
          {name}
        </Link>
        <span className="text-[12.5px] text-muted-foreground">{meta}</span>
      </span>
      <span className="shrink-0 text-right">
        <b className={cn("block font-semibold tabular-nums", off && "font-normal text-muted-foreground")}>{amount}</b>
        <span className="text-[12.5px] text-muted-foreground">{note}</span>
      </span>
    </div>
  );
}

function ListState({ error, loading }: { error: unknown; loading: boolean }) {
  if (loading)
    return (
      <div className="grid gap-3 py-3" aria-busy>
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-10" />
        ))}
      </div>
    );
  return error ? <p className="py-3 text-danger">{errorMessage(error)}</p> : null;
}

export function DaySheet({ day, onClose }: { day: ReportDay | null; onClose: () => void }) {
  const { scopeArgs, activeSession } = useActiveContext();
  const date = day?.date ?? "";
  const list = trpc.fees.dashboard.receipts.useQuery(
    { ...scopeArgs(), academicYearId: activeSession?.id ?? "", from: date, to: date, pageSize: PAGE },
    { enabled: Boolean(day && activeSession), staleTime: 30 * 1000 },
  );
  if (!day) return null;
  const more = (list.data?.total ?? 0) - (list.data?.rows.length ?? 0);
  return (
    <Frame
      open
      onClose={onClose}
      title={dayLong(date)}
      sub={t.dayTotal(rupeesOf(dayTaken(day)), day.receipts)}
      link={{ href: `/fees/receipts?range=custom&from=${date}&to=${date}`, label: more > 0 ? t.moreReceipts(more) : t.openReceipts }}
    >
      <ListState loading={list.isPending} error={list.error} />
      {list.data?.rows.map((x) => (
        <Row
          key={x.id}
          href={`/fees/students/${x.studentId}`}
          name={x.studentName}
          meta={[[x.className, x.sectionName].filter(Boolean).join(" "), x.receiptNumber].filter(Boolean).join(", ")}
          amount={rupees(x.totalAmount)}
          off={NOT_IN.has(x.status)}
          note={
            <>
              <span aria-hidden className="mr-1.5 inline-block size-2 rounded-[3px]" style={{ background: wayColor(x.mode) }} />
              {[modeLabel(x.mode), t.status[x.status]].filter(Boolean).join(" · ")}
            </>
          }
        />
      ))}
    </Frame>
  );
}

export function ClassSheet({ cls, month, onClose }: { cls: ReportClass | null; month: string; onClose: () => void }) {
  const { scopeArgs, activeSession } = useActiveContext();
  const list = trpc.fees.dashboard.monthReportClass.useQuery(
    { ...scopeArgs(), academicYearId: activeSession?.id ?? "", month, classId: cls?.classId ?? "" },
    { enabled: Boolean(cls?.classId && activeSession), staleTime: 30 * 1000 },
  );
  if (!cls) return null;
  return (
    <Frame
      open
      onClose={onClose}
      title={cls.className ?? t.noClass}
      sub={cls.unpaid ? t.classTotal(cls.unpaid, cls.students, rupees(cls.left), monthLong(month)) : t.classAllPaid}
      link={{ href: `/fees/dues?class=${cls.classId}`, label: t.openDues }}
    >
      <ListState loading={list.isPending} error={list.error} />
      {list.data?.students.some((s) => s.held) ? <p className="border-b py-3 text-[13px] text-caution">{t.held}</p> : null}
      {list.data?.students.map((s) => {
        const now = paise(s.leftNow);
        const left = paise(s.left);
        return (
          <Row
            key={s.studentId}
            href={`/fees/students/${s.studentId}`}
            name={s.studentName}
            meta={[
              s.sectionName,
              s.rollNumber ? t.roll(s.rollNumber) : null,
              left < paise(s.fees) ? t.part : null,
              s.leftSchool ? t.leftSchool : null,
            ]
              .filter(Boolean)
              .join(" · ")}
            amount={rupees(s.left)}
            off={now === 0n}
            note={now === 0n ? <span className="font-semibold text-primary-strong">{t.paidSince}</span> : now < left ? t.leftNow(rupees(s.leftNow)) : null}
          />
        );
      })}
    </Frame>
  );
}
