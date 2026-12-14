"use client";

import { BookTextIcon, PencilIcon, PrinterIcon } from "lucide-react";
import Link from "next/link";
import { useState, type ReactNode } from "react";

import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { trpc } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";

import { payrollCopy as c } from "./copy";
import { longDate, monthLong, monthLongYear, paise, payable, rupees, rupeesOf, slipTarget, usePayrollPrint, usePayrollScope, type PayPayment, type PayPerson, type PaySlip } from "./data";
import { CancelPaymentDialog, ChangeSlipDialog, HoldDialog, PayDialog, changeOf, useReleaseHold } from "./dialogs";
import { DayStrip, SlipLines, daysLine } from "./slip-lines";
import { Face, RowMenu, Skeleton, SlipStatus, btn } from "./ui";

/**
 * One person's month, beside the list it was opened from: how the pay is made
 * up, what was paid, and everything that can be done about it.
 */
export function SlipSheet({ staffId, slipId, known, today, onClose }: { staffId: string; slipId: string; /** What the list already has, so the panel opens filled in. */ known?: { slip: PaySlip; person: PayPerson | undefined }; today: string; onClose: () => void }) {
  const { scope, enabled } = usePayrollScope();
  const page = trpc.payroll.person.useQuery({ ...scope, staffId }, { enabled });
  const slip = page.data ? page.data.slips.find((s) => s.id === slipId) : known?.slip;
  const person = page.data?.person ?? known?.person;
  return (
    <Sheet open onOpenChange={(open) => (open ? undefined : onClose())}>
      <SheetContent className="w-full data-[side=right]:sm:max-w-[460px]">
        {slip && person ? (
          <SlipBody slip={slip} person={person} payments={page.data?.payments.filter((p) => p.slipId === slip.id)} today={today} />
        ) : (
          <div className="grid gap-4 p-6">
            <SheetTitle className="sr-only">{c.slip.net}</SheetTitle>
            <Skeleton className="h-10 w-56" />
            <Skeleton className="h-24 w-full rounded-xl" />
            <Skeleton className="h-40 w-full rounded-xl" />
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}

function Line({ label, value, strong, className }: { label: ReactNode; value: string; strong?: boolean; className?: string }) {
  return (
    <div className={cn("flex items-baseline justify-between gap-4 border-b py-2 last:border-b-0", strong && "border-t border-b-0 border-line-strong pt-2.5 text-[15px]", className)}>
      <span className={strong ? "font-semibold" : "text-muted-foreground"}>{label}</span>
      <b className="font-semibold tabular-nums">{value}</b>
    </div>
  );
}

function SlipBody({ slip, person, payments, today }: { slip: PaySlip; person: PayPerson; payments: PayPayment[] | undefined; today: string }) {
  const { can, isLocked } = usePayrollScope();
  const { busy, printSlips } = usePayrollPrint();
  const { pending, release } = useReleaseHold();
  const [dialog, setDialog] = useState<"pay" | "change" | "hold" | PayPayment | null>(null);
  const close = () => setDialog(null);
  const change = changeOf(slip);
  const minus = (amount: string) => `−${rupees(amount)}`;
  const part = slip.payKind === "monthly" && slip.days < slip.daysInMonth;
  const days = slip.detail ? daysLine(slip.detail) : null;
  const mine = can.manage && !isLocked(person);
  // A finalised slip is never edited. What was wrong goes into the next month, from that month's page.
  const canChange = mine && !slip.detail;

  return (
    <>
      <div className="flex items-start gap-3 border-b p-6 pr-14">
        <Face name={person.name} seed={person.staffId} size={42} />
        <div className="min-w-0">
          <SheetTitle className="truncate font-heading text-xl leading-tight font-semibold">{person.name}</SheetTitle>
          <SheetDescription className="text-[13px] text-muted-foreground">
            {[person.designation, c.slip.title(monthLongYear(slip.month))].filter(Boolean).join(" · ")}
          </SheetDescription>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-6 py-5">
        <div className="flex items-end justify-between gap-4">
          <div>
            <span className="text-[12.5px] font-medium text-muted-foreground">{c.slip.net}</span>
            <div className="font-heading text-[34px] leading-[1.15] font-medium tabular-nums">{rupees(slip.net)}</div>
          </div>
          <SlipStatus slip={slip} />
        </div>
        {slip.held ? <p className="mt-3 rounded-[10px] bg-neutral-tint px-3.5 py-2.5 text-[13px]">{c.slip.held(slip.heldReason ?? "")}</p> : null}

        {slip.detail ? (
          <div className="mt-3">
            {slip.detail.strip ? <DayStrip strip={slip.detail.strip} /> : null}
            {days ? <p className="mt-2 mb-1 text-[12.5px] text-muted-foreground">{days}.</p> : null}
            <SlipLines slip={{ ...slip, detail: slip.detail }} net={c.slip.net} />
          </div>
        ) : (
        <div className="mt-4 text-[13.5px]">
          <Line
            label={
              <>
                {slip.payKind === "daily" ? c.slip.daily(slip.days, rupees(slip.salary)) : c.slip.salary}
                {part ? <span className="ml-1.5 text-xs text-faint">{c.slip.partDays(slip.days, slip.daysInMonth)}</span> : null}
              </>
            }
            value={rupees(slip.earned)}
          />
          {(["pf", "esi", "professionalTax", "tds", "advance"] as const).map((k) => (paise(slip[k]) > 0n ? <Line key={k} label={c.slip[k]} value={minus(slip[k])} /> : null))}
          {change !== 0n ? <Line label={slip.changeReason ?? (change > 0n ? c.slip.added : c.slip.cut)} value={change > 0n ? `+${rupeesOf(change)}` : rupeesOf(change)} /> : null}
          <Line strong label={c.slip.net} value={rupees(slip.net)} />
        </div>
        )}

        <h3 className="mt-6 text-sm font-semibold">{c.slip.payments}</h3>
        {!payments ? (
          <Skeleton className="mt-2.5 h-9 w-full" />
        ) : payments.length ? (
          <ul className="mt-1">
            {payments.map((p) => (
              <li key={p.id} className="flex items-center gap-3 border-b py-2.5 last:border-b-0">
                <span className={cn("min-w-0 flex-1", p.cancelled && "text-faint")}>
                  <b className={cn("font-semibold tabular-nums", p.cancelled && "line-through")}>{rupees(p.amount)}</b>
                  <span className="block truncate text-xs text-muted-foreground">
                    {[longDate(p.paidOn), c.mode[p.mode], p.reference, p.by ? c.slip.by(p.by) : null].filter(Boolean).join(" · ")}
                  </span>
                  {p.cancelled ? <span className="block text-xs">{[c.slip.cancelled, p.cancelReason].filter(Boolean).join(": ")}</span> : null}
                </span>
                {can.pay && !p.cancelled ? <RowMenu items={[{ label: c.slip.cancelPayment, onClick: () => setDialog(p), danger: true }]} /> : null}
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-1.5 text-[13px] text-muted-foreground">{c.slip.noPayments}</p>
        )}
        {paise(slip.left) > 0n && paise(slip.paid) > 0n ? <Line strong label={c.slip.left} value={rupees(slip.left)} className="mt-1 text-caution" /> : null}
      </div>

      <div className="flex items-center gap-2 border-t px-6 py-4">
        <button type="button" className={btn.iconSm} aria-label={c.slip.print} title={c.slip.print} disabled={busy} onClick={() => void printSlips([slip.id])}>
          <PrinterIcon />
        </button>
        <Link href={`/payroll/ledger/${person.staffId}`} className={btn.iconSm} aria-label={c.slip.ledger} title={c.slip.ledger}>
          <BookTextIcon />
        </Link>
        {canChange ? (
          <RowMenu
            items={[
              slip.held ? { label: c.slip.release, onClick: () => release(slip.id) } : payable(slip) && { label: c.slip.hold, onClick: () => setDialog("hold") },
            ]}
          />
        ) : null}
        <span className="flex-1" />
        {slip.detail ? (
          <Link href={`/payroll/month?month=${slip.month}`} className={btn.sec}>
            {c.home.openMonth(monthLong(slip.month))}
          </Link>
        ) : null}
        {canChange ? (
          <button type="button" className={btn.sec} onClick={() => setDialog("change")}>
            <PencilIcon />
            {c.slip.change}
          </button>
        ) : null}
        {slip.detail && slip.held ? null : can.pay && slip.held && canChange ? (
          <button type="button" className={btn.pri} disabled={pending} onClick={() => release(slip.id)}>
            {c.slip.release}
          </button>
        ) : can.pay && payable(slip) ? (
          <button type="button" className={btn.pri} onClick={() => setDialog("pay")}>
            {c.slip.pay}
          </button>
        ) : null}
      </div>

      {dialog === "pay" ? <PayDialog targets={[slipTarget(slip, person.name)]} today={today} onClose={close} /> : null}
      {dialog === "change" ? <ChangeSlipDialog slip={slip} name={person.name} onClose={close} /> : null}
      {dialog === "hold" ? <HoldDialog slip={slip} name={person.name} onClose={close} /> : null}
      {dialog && typeof dialog === "object" ? <CancelPaymentDialog payment={dialog} onClose={close} /> : null}
    </>
  );
}
