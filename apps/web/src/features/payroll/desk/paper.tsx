"use client";

import { PrinterIcon } from "lucide-react";
import { useState, type ReactNode } from "react";

import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { trpc } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";

import { payrollCopy as c } from "./copy";
import { dueTarget, lineMoney, longDate, monthLong, monthLongYear, paise, payable, rupees, rupeesOf, slipTarget, usePayrollPrint, usePayrollScope, type PayPerson, type Settlement, type SlipLike } from "./data";
import { PayDialog } from "./dialogs";
import { signed } from "./logic";
import { grossOf, takenOf, type SlipDetail } from "./slip-lines";
import { Skeleton, btn } from "./ui";

const p = c.paper;

/** What a slip and a settlement share: the heading, the facts, and DRAFT across it until it is final. */
function Sheet({ title, right, person, facts, draft, children }: { title: string; right: string; person: PayPerson; facts: readonly (readonly [string, ReactNode])[]; draft: boolean; children: ReactNode }) {
  const { branch } = usePayrollScope();
  return (
    <div className="relative isolate max-h-[62vh] overflow-y-auto rounded-xl border px-6 py-5 text-[13px]">
      {draft ? (
        <span className="pointer-events-none absolute inset-x-0 top-40 -z-10 -rotate-[24deg] text-center font-heading text-[96px] leading-none font-bold text-sunk select-none" aria-hidden>
          {p.draft}
        </span>
      ) : null}
      <b className="block font-heading text-[17px] font-semibold">{branch}</b>
      <div className="mt-3 flex justify-between gap-4 border-y border-line-strong py-1.5 font-semibold">
        <span>{title}</span>
        <span>{right}</span>
      </div>
      <dl className="mt-3 grid grid-cols-2 gap-x-6 gap-y-1">
        {([[p.name, person.name], [p.code, person.employeeCode], ...(person.designation ? [[p.job, person.designation] as const] : []), ...facts] as const).map(([k, v]) => (
          <div key={k} className="flex gap-2">
            <dt className="w-24 shrink-0 text-muted-foreground">{k}</dt>
            <dd className="min-w-0 font-medium">{v}</dd>
          </div>
        ))}
      </dl>
      {children}
    </div>
  );
}

const PaperRow = ({ label, note, value, strong }: { label: string; note?: string | null; value: string; strong?: boolean }) => (
  <div className={cn("flex items-baseline justify-between gap-3 py-1", strong && "mt-1 border-t border-line-strong pt-1.5 font-semibold")}>
    <span className="min-w-0">
      {label}
      {note ? <span className="block text-[11.5px] text-muted-foreground">{note}</span> : null}
    </span>
    <span className="shrink-0 tabular-nums">{value}</span>
  </div>
);

const Head = ({ children }: { children: ReactNode }) => <h4 className="mb-1 border-b pb-1 text-xs font-semibold text-muted-foreground">{children}</h4>;

function BigRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="mt-4 flex items-center justify-between gap-4 rounded-lg border border-line-strong px-4 py-2.5">
      <span className="font-semibold">{label}</span>
      <b className="font-heading text-2xl font-medium tabular-nums">{value}</b>
    </div>
  );
}

function PaperDialog({ title, body, children, actions, onClose }: { title: string; body?: string; children: ReactNode; actions?: ReactNode; onClose: () => void }) {
  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent className="sm:max-w-[680px]">
        <DialogHeader>
          <DialogTitle className="font-heading text-xl font-semibold">{title}</DialogTitle>
          <DialogDescription className={body ? undefined : "sr-only"}>{body ?? title}</DialogDescription>
        </DialogHeader>
        {children}
        {actions ? <div className="flex justify-end gap-2">{actions}</div> : null}
      </DialogContent>
    </Dialog>
  );
}

/** One slip as it will be printed, a draft included. */
export function SlipPaperDialog({ slip, person, onClose }: { slip: SlipLike & { detail: SlipDetail }; person: PayPerson; onClose: () => void }) {
  const { busy, printSlips } = usePayrollPrint();
  const { detail, id } = slip;
  const final = Boolean(id) && !slip.held;
  const month = monthLongYear(slip.month);
  return (
    <PaperDialog
      title={p.slip(person.name, monthLong(slip.month))}
      body={final ? undefined : p.draftNote}
      onClose={onClose}
      actions={
        id ? (
          <button type="button" className={btn.pri} disabled={busy} onClick={() => void printSlips([id])}>
            <PrinterIcon />
            {p.print}
          </button>
        ) : null
      }
    >
      <Sheet
        title={p.salarySlip}
        right={month}
        person={person}
        draft={!final}
        facts={[
          ...(person.joinedOn ? [[p.joined, longDate(person.joinedOn)] as const] : []),
          [p.daysIn, slip.daysInMonth],
          [p.unpaid, [detail.unpaid, detail.notEmployed ? p.notEmployed(detail.notEmployed) : null].filter((x) => x !== null).join(" ")],
        ]}
      >
        <div className="mt-4 grid gap-6 sm:grid-cols-2">
          <div className="flex flex-col">
            <Head>{p.earnings}</Head>
            {detail.earnings.map((l, i) => (
              <PaperRow key={i} label={l.label} note={l.note} value={lineMoney(l.amount)} />
            ))}
            <div className="mt-auto">
              <PaperRow strong label={p.earned} value={rupeesOf(grossOf(detail))} />
            </div>
          </div>
          <div className="flex flex-col">
            <Head>{p.deductions}</Head>
            {detail.deductions.length ? detail.deductions.map((l, i) => <PaperRow key={i} label={l.label} note={l.note} value={lineMoney(l.amount)} />) : <p className="py-1 text-muted-foreground">{p.none}</p>}
            <div className="mt-auto">
              <PaperRow strong label={p.deducted} value={rupeesOf(takenOf(detail))} />
            </div>
          </div>
        </div>
        <BigRow label={p.net} value={rupees(slip.net)} />
        <p className="mt-3 text-muted-foreground">{!final ? p.isDraft : paise(slip.paid) > 0n ? (paise(slip.left) > 0n ? c.status.part(rupees(slip.left)) : c.status.paid) : p.notPaid}</p>
      </Sheet>
    </PaperDialog>
  );
}

/** The lines of a tracked month, which has no detail of its own. */
const plainLines = (slip: NonNullable<Settlement["slip"]>) => [
  { label: slip.payKind === "daily" ? c.slip.daily(slip.days, rupees(slip.salary)) : c.slip.salary, note: slip.payKind === "monthly" && slip.days < slip.daysInMonth ? c.slip.partDays(slip.days, slip.daysInMonth) : null, amount: slip.earned },
  ...(["pf", "esi", "professionalTax", "tds", "advance"] as const).flatMap((k) => (paise(slip[k]) > 0n ? [{ label: c.slip[k], note: null, amount: `-${slip[k]}` }] : [])),
  ...(signed(slip.change) ? [{ label: slip.changeReason ?? c.slip.added, note: null, amount: slip.change }] : []),
];

/**
 * Everything between the school and someone who left, on one page to check
 * with them, pay and sign (D7).
 */
export function SettlementDialog({ staffId, today, onClose }: { staffId: string; today: string; onClose: () => void }) {
  const { scope, can, isLocked } = usePayrollScope();
  const page = trpc.payroll.settlement.useQuery({ ...scope, staffId });
  const { busy, printSettlement } = usePayrollPrint();
  const [paying, setPaying] = useState(false);
  const s = page.data;
  if (!s) {
    return (
      <PaperDialog title={p.settlement} onClose={onClose}>
        {page.error ? <p className="text-sm text-danger">{page.error.message}</p> : <Skeleton className="h-[420px] w-full rounded-xl" />}
      </PaperDialog>
    );
  }
  const { person, slip } = s;
  const total = signed(s.total);
  const lines = !slip ? [] : slip.detail ? [...slip.detail.earnings, ...slip.detail.deductions.map((l) => ({ ...l, amount: `-${l.amount}` }))] : plainLines(slip);
  const targets = [...s.dues.filter(payable).map((d) => dueTarget(d, person.name)), ...(s.slipId && slip && payable(slip) ? [slipTarget({ ...slip, id: s.slipId }, person.name)] : [])];
  return (
    <>
      <PaperDialog
        title={p.settlementOf(person.name)}
        body={s.finalised || !slip ? undefined : p.canChange(monthLong(s.month))}
        onClose={onClose}
        actions={
          <>
            {can.pay && !isLocked(person) && targets.length ? (
              <button type="button" className={btn.sec} onClick={() => setPaying(true)}>
                {p.record}
              </button>
            ) : null}
            <button type="button" className={btn.pri} disabled={busy} onClick={() => void printSettlement(staffId)}>
              <PrinterIcon />
              {p.print}
            </button>
          </>
        }
      >
        <Sheet title={p.settlement} right={p.leftOn(longDate(person.leftOn))} person={person} draft={!s.finalised && Boolean(slip)} facts={person.joinedOn ? [[p.joined, longDate(person.joinedOn)]] : []}>
          <div className="mt-4">
            <Head>{p.lastMonth(monthLongYear(s.month))}</Head>
            {lines.length ? lines.map((l, i) => <PaperRow key={i} label={l.label} note={l.note} value={lineMoney(l.amount)} />) : <p className="py-1 text-muted-foreground">{p.noLastPay}</p>}
            {slip ? <PaperRow strong label={p.lastPay} value={rupees(slip.net)} /> : null}
            {slip && paise(slip.paid) > 0n ? <PaperRow label={p.alreadyPaid} value={rupeesOf(-paise(slip.paid))} /> : null}
          </div>
          <div className="mt-4">
            <Head>{p.stillDue}</Head>
            {s.waiting.map((l) => (
              <PaperRow key={l.id} label={l.label} note={l.note} value={rupeesOf(paise(l.amount))} />
            ))}
            {s.dues.length || s.waiting.length ? (
              s.dues.map((d) => <PaperRow key={d.id} label={d.month ? monthLongYear(d.month) : c.pay.old} note={paise(d.paid) > 0n ? p.lessPaid(rupees(d.amount), rupees(d.paid)) : d.held ? c.status.held : d.note} value={rupees(d.left)} />)
            ) : (
              <p className="py-1 text-muted-foreground">{p.nothing}</p>
            )}
          </div>
          {paise(s.advanceOwed) > 0n ? (
            <div className="mt-4">
              <Head>{p.owedToSchool}</Head>
              <PaperRow label={p.advanceLeft} value={rupeesOf(-paise(s.advanceOwed))} />
            </div>
          ) : null}
          <BigRow label={total < 0n ? p.payToSchool : p.payInFull} value={rupeesOf(total < 0n ? -total : total)} />
          {s.changed.map((x) => (
            <p key={x.month} className="mt-3 text-caution">
              {p.changed(monthLong(x.month), rupeesOf(signed(x.amount) < 0n ? -signed(x.amount) : signed(x.amount)), signed(x.amount) < 0n)}
            </p>
          ))}
          {s.paysUnusedLeave || !slip?.detail ? null : <p className="mt-3 text-muted-foreground">{p.noLeave}</p>}
        </Sheet>
      </PaperDialog>
      {paying ? <PayDialog targets={targets} today={today} onClose={() => setPaying(false)} /> : null}
    </>
  );
}
