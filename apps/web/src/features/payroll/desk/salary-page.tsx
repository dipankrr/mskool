"use client";

import { BookTextIcon, PencilIcon } from "lucide-react";
import Link from "@/components/link";
import { useState } from "react";

import { trpc } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";

import { payrollCopy as c } from "./copy";
import { longDate, monthLongYear, paise, rupees, rupeesOf, shortDate, usePayrollScope, type PaySlip } from "./data";
import { GiveAdvanceDialog, SalaryDialog } from "./dialogs";
import { slipFigure, sum } from "./logic";
import { PayrollReady, type ReadyInfo } from "./ready";
import { SlipSheet } from "./slip-sheet";
import { Card, CardHead, Failed, PageHead, PageSkeleton, SlipStatus, Tag, btn, rowOpens, td, th } from "./ui";

const t = c.salary;

export function SalaryPage({ staffId }: { staffId: string }) {
  return <PayrollReady>{(info) => <SalaryBody key={staffId} info={info} staffId={staffId} />}</PayrollReady>;
}

function SalaryBody({ info, staffId }: { info: ReadyInfo; staffId: string }) {
  const { scope, can, isLocked } = usePayrollScope();
  const page = trpc.payroll.person.useQuery({ ...scope, staffId });
  const [dialog, setDialog] = useState<"salary" | "advance" | null>(null);
  const [slip, setSlip] = useState<PaySlip | null>(null);
  if (page.error && !page.data) return <Failed onRetry={() => void page.refetch()} />;
  if (!page.data) return <PageSkeleton />;

  const { person, salaries, usual, slips, advances } = page.data;
  const now = salaries.find((s) => s.effectiveFrom <= info.today) ?? null;
  const owes = sum(advances.map((a) => a.owed));
  const cuts = now ? (["pf", "esi", "professionalTax", "tds"] as const).filter((k) => paise(now[k]) > 0n) : [];
  const canEdit = can.manage && !isLocked(person);

  return (
    <div className="pb-12">
      <Link href="/payroll/salaries" className={cn(btn.link, "mt-1 inline-block text-[13.5px]")}>
        {t.back}
      </Link>
      <PageHead
        title={person.name}
        sub={[person.designation, person.employeeCode, person.leftOn ? c.left(shortDate(person.leftOn)) : null].filter(Boolean).join(" · ")}
        right={
          <>
            <Link href={`/payroll/ledger/${staffId}`} className={btn.sec}>
              <BookTextIcon />
              {t.ledger}
            </Link>
            {canEdit ? (
              <button type="button" className={btn.pri} onClick={() => setDialog("salary")}>
                <PencilIcon />
                {salaries.length ? t.change : t.set}
              </button>
            ) : null}
          </>
        }
      />
      {isLocked(person) && can.manage ? <p className="-mt-2 mb-4 text-[13px] text-muted-foreground">{t.own}</p> : null}

      <div className="mb-4 grid items-start gap-4 lg:grid-cols-2">
        <Card className="px-[18px] py-4">
          <h2 className="text-sm font-semibold">{t.now}</h2>
          {!now ? (
            <p className="mt-2 mb-1 text-[15px] text-muted-foreground">{t.notSet}</p>
          ) : now.payKind === "none" ? (
            <p className="mt-2 mb-1 text-[15px] text-muted-foreground">{t.notPaid}</p>
          ) : (
            <>
              <div className="mt-1 font-heading text-[44px] leading-[1.15] font-medium tracking-[-0.02em] tabular-nums">
                {rupees(now.amount)} <span className="text-[21px] tracking-[-0.01em] text-muted-foreground">{now.payKind === "daily" ? t.day : t.month}</span>
              </div>
              {cuts.length ? (
                <>
                  <dl className="mt-3 text-[13.5px]">
                    {cuts.map((k) => (
                      <div key={k} className="flex justify-between border-b py-2">
                        <dt className="text-muted-foreground">{c.slip[k]}</dt>
                        <dd className="font-semibold tabular-nums">{rupees(now[k])}</dd>
                      </div>
                    ))}
                    {usual !== null ? (
                      <div className="flex items-baseline justify-between pt-2.5">
                        <dt>
                          <b className="font-semibold">{t.usual}</b>
                          <span className="block text-xs text-muted-foreground">{t.usualSub}</span>
                        </dt>
                        <dd className="text-[15px] font-semibold tabular-nums">{rupees(usual)}</dd>
                      </div>
                    ) : null}
                  </dl>
                  <p className="mt-3 text-[12.5px] text-muted-foreground">{t.typed}</p>
                </>
              ) : (
                <p className="mt-2 text-[13px] text-muted-foreground">{t.noCuts}</p>
              )}
            </>
          )}
        </Card>

        <div className="grid gap-4">
          {salaries.length ? (
            <Card className="px-[18px] py-4">
              <h2 className="text-sm font-semibold">{t.history}</h2>
              <ul className="mt-1.5">
                {salaries.map((s, i) => {
                  const before = salaries[i + 1];
                  const diff = before && before.payKind === s.payKind ? paise(s.amount) - paise(before.amount) : 0n;
                  return (
                    <li key={s.id} className="flex items-baseline gap-4 border-b py-2.5 text-[13.5px] last:border-b-0">
                      <span className="w-28 shrink-0 text-muted-foreground">{longDate(s.effectiveFrom)}</span>
                      <span className="min-w-0 flex-1">
                        <b className="font-semibold tabular-nums">{s.payKind === "none" ? c.salaries.notPaid : rupees(s.amount)}</b>
                        {s.payKind === "daily" ? <span className="text-muted-foreground"> {t.day}</span> : null}
                        {diff !== 0n ? <span className={cn("ml-1.5 text-[12.5px] font-semibold tabular-nums", diff > 0n ? "text-primary-strong" : "text-danger")}>{diff > 0n ? `+${rupeesOf(diff)}` : rupeesOf(diff)}</span> : null}
                        {s.effectiveFrom > info.today ? <Tag tone="info" className="ml-2">{t.starts}</Tag> : null}
                        {s.note ? <span className="block truncate text-xs text-muted-foreground">{s.note}</span> : null}
                      </span>
                      {s.by ? <span className="truncate text-[12.5px] text-faint">{t.by(s.by)}</span> : null}
                    </li>
                  );
                })}
              </ul>
              <p className="mt-2 text-[12.5px] text-muted-foreground">{t.historyNote}</p>
            </Card>
          ) : null}
          <Card className="flex items-center gap-3 px-[18px] py-3.5 text-[13.5px]">
            <span className="text-muted-foreground">{t.owes}</span>
            <b className={cn("font-semibold tabular-nums", owes === 0n && "text-faint")}>{rupeesOf(owes)}</b>
            {canEdit && !person.leftOn ? (
              <button type="button" className={cn(btn.secSm, "ml-auto")} onClick={() => setDialog("advance")}>
                {t.giveAdvance}
              </button>
            ) : null}
          </Card>
        </div>
      </div>

      <Card className="overflow-hidden">
        <CardHead title={t.paySoFar} className="pb-1" />
        {slips.length ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[620px] border-separate border-spacing-0 text-[13.5px]">
              <thead>
                <tr>
                  <th className={cn(th, "pl-[18px]")}>{t.cols.month}</th>
                  <th className={cn(th, "text-right")}>{t.cols.earned}</th>
                  <th className={cn(th, "text-right")}>{t.cols.cuts}</th>
                  <th className={cn(th, "text-right")}>{t.cols.net}</th>
                  <th className={cn(th, "w-[200px] pl-8")}>{t.cols.status}</th>
                </tr>
              </thead>
              <tbody>
                {slips.map((s) => (
                  <tr key={s.id} {...rowOpens(() => setSlip(s))}>
                    <td className={cn(td, "pl-[18px] font-semibold")}>{monthLongYear(s.month)}</td>
                    <td className={cn(td, "text-right tabular-nums")}>{rupeesOf(slipFigure(s, "earned"))}</td>
                    <td className={cn(td, "text-right tabular-nums")}>{rupeesOf(slipFigure(s, "cuts"))}</td>
                    <td className={cn(td, "text-right font-semibold tabular-nums")}>{rupees(s.net)}</td>
                    <td className={cn(td, "pl-8")}>
                      <SlipStatus slip={s} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="px-[18px] pt-1 pb-5 text-[13.5px] text-muted-foreground">{t.payEmpty}</p>
        )}
      </Card>

      {dialog === "salary" ? <SalaryDialog person={person} current={now ?? salaries[0] ?? null} latestMonth={info.latestMonth} today={info.today} onClose={() => setDialog(null)} /> : null}
      {dialog === "advance" ? <GiveAdvanceDialog people={[person]} staffId={staffId} nextMonth={info.nextMonth.month} today={info.today} onClose={() => setDialog(null)} /> : null}
      {slip ? <SlipSheet staffId={staffId} slipId={slip.id} known={{ slip, person }} today={info.today} onClose={() => setSlip(null)} /> : null}
    </div>
  );
}
