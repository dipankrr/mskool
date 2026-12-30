"use client";

import { BookTextIcon, ChevronLeftIcon, ChevronRightIcon, CoinsIcon, LockIcon, PauseIcon, PlusIcon, ReceiptIcon, UsersIcon, XIcon } from "lucide-react";
import Link from "@/components/link";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { trpc } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";

import { payrollCopy as c } from "./copy";
import { longDate, monthLong, paise, payable, rupees, slipTarget, usePayrollScope, useSave, type PayLine, type PayMonth, type PayPayment } from "./data";
import { CancelPaymentDialog, PayDialog, SalaryDialog } from "./dialogs";
import { signed } from "./logic";
import { SettlementDialog, SlipPaperDialog } from "./paper";
import { runCopy as t } from "./run-copy";
import { AdvanceNowDialog, DaysDialog, HoldDraftDialog, LineDialog, SuspendedPayDialog, useAnswer } from "./run-dialogs";
import type { RunRow } from "./run-logic";
import { DayStrip, SlipLines, daysLine } from "./slip-lines";
import { Card, Face, RowMenu, btn } from "./ui";

type Open = "salary" | "days" | "suspended" | "hold" | "line" | "fix" | "advance" | "pay" | "slip" | "settle" | PayPayment | null;

/** Finalise one person a month left out, or had on hold. */
export function useFinalisePerson() {
  const { scope } = usePayrollScope();
  const finalise = trpc.payroll.draft.finalisePerson.useMutation();
  const { pending, save } = useSave(() => undefined);
  return { pending, finalise: (staffId: string, month: string, name: string) => void save(() => finalise.mutateAsync({ ...scope, staffId, month }), c.finalise.one(name)) };
}

const Note = ({ children }: { children: ReactNode }) => <p className="mt-3 rounded-[10px] bg-caution-tint px-3.5 py-2.5 text-[13px]">{children}</p>;

/**
 * One person's month, where the sums were beside the list: how the pay is made up, line by line,
 * and everything that can still be done about it. It stays open while you go
 * down the list, so a whole draft can be checked without closing anything.
 */
export function RunPanel({ row, status, data, today, earlier, onBefore, onNext, onClose }: { row: RunRow; status: ReactNode; data: PayMonth; today: string; /** Owed to them from earlier months, in words. */ earlier: string | null; /** The people above and below in the list. Not set at its ends. */ onBefore?: () => void; onNext?: () => void; onClose: () => void }) {
  const { scope, can, isLocked } = usePayrollScope();
  const removeLine = trpc.payroll.draft.removeLine.useMutation();
  const { pending: removing, save } = useSave(() => undefined);
  const { pending: answering, answer } = useAnswer(() => undefined);
  const { pending: finalising, finalise } = useFinalisePerson();
  const [open, setOpen] = useState<Open>(null);
  const box = useRef<HTMLElement>(null);
  const p = c.run.panel;
  const { person, slip, draft, held } = row;
  const month = data.month;
  const mine = can.manage && !isLocked(person);
  const payments = data.payments.filter((x) => slip?.id && x.slipId === slip.id);
  const close = () => setOpen(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !document.querySelector("[role=dialog]")) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  useEffect(() => {
    box.current?.scrollTo(0, 0);
  }, [row.staffId]);

  // Draft lines carry ids, slip lines don't: the same words and amount are the same line.
  const lineFor = (label: string, amount: string): PayLine | undefined => draft?.lines.find((l) => l.label === label && paise(l.amount.replace("-", "")) === paise(amount.replace("-", "")));
  const after = (l: { label: string; amount: string }, side: "earn" | "cut") => {
    if (!mine || !draft) return null;
    const line = lineFor(l.label, l.amount);
    const small = cn(btn.link, "ml-2 text-xs");
    if (line && signed(line.amount) > 0n === (side === "earn")) {
      return (
        <button type="button" className={small} disabled={removing} onClick={() => void save(() => removeLine.mutateAsync({ ...scope, lineId: line.id }), c.line.removed)}>
          {p.remove}
        </button>
      );
    }
    if (side === "cut" && l.label === c.slip.advance) {
      return (
        <button type="button" className={small} onClick={() => setOpen("advance")}>
          {p.change}
        </button>
      );
    }
    return null;
  };

  const stop = draft?.problem === "no_salary" ? p.noSalary : draft?.problem === "needs_days" ? p.needsDays : draft?.problem === "suspended" ? p.suspended : null;
  const days = slip?.detail ? daysLine(slip.detail) : null;
  const wrong = draft?.problem === "short" || draft?.problem === "mismatch";
  const holdable = Boolean(draft) && mine && !data.added && held === null;

  // What this person needs next comes first and is the one full button. The rest wait below.
  const main: { label: string; icon?: ReactNode; busy?: boolean; run: () => void }[] = [];
  if (draft && mine) {
    if (draft.problem === "no_salary") main.push({ label: p.setSalary, run: () => setOpen("salary") });
    if (draft.problem === "needs_days") main.push({ label: c.run.fix.typeDays, run: () => setOpen("days") });
    if (draft.problem === "suspended") main.push({ label: c.run.fix.decide, run: () => setOpen("suspended") });
    if (draft.problem === "mismatch" && holdable) main.push({ label: p.hold, icon: <PauseIcon aria-hidden />, run: () => setOpen("hold") });
    if (!data.added && held !== null) main.push({ label: p.release, busy: answering, run: () => answer(row.staffId, month, { heldReason: null }, c.slip.released) });
  }
  if (data.added && (draft || held !== null) && can.pay && !isLocked(person) && !stop && !wrong) main.push({ label: p.finalise, icon: <LockIcon aria-hidden />, busy: finalising, run: () => finalise(row.staffId, month, person.name) });
  if (slip?.id && payable(slip) && can.pay) main.push({ label: p.record, icon: <CoinsIcon aria-hidden />, run: () => setOpen("pay") });

  return (
    <Card className="h-fit max-h-[calc(100dvh-88px)] overflow-hidden max-xl:fixed max-xl:inset-y-0 max-xl:right-0 max-xl:z-40 max-xl:h-dvh max-xl:max-h-none max-xl:w-[min(400px,100vw)] max-xl:rounded-none max-xl:shadow-pop xl:sticky xl:top-[72px]">
      <aside ref={box} aria-label={person.name} className="max-h-[inherit] overflow-y-auto overscroll-contain px-4 pt-2.5 pb-4 max-xl:h-full">
        <div className="-mx-1.5 mb-1.5 flex items-center gap-0.5">
          <button type="button" className={btn.iconSm} aria-label={t.person.before} title={t.person.before} disabled={!onBefore} onClick={onBefore}>
            <ChevronLeftIcon aria-hidden />
          </button>
          <button type="button" className={btn.iconSm} aria-label={t.person.next} title={t.person.next} disabled={!onNext} onClick={onNext}>
            <ChevronRightIcon aria-hidden />
          </button>
          <button type="button" className={cn(btn.iconSm, "ml-auto")} aria-label={p.close} title={p.close} onClick={onClose}>
            <XIcon aria-hidden />
          </button>
        </div>
        <div className="flex items-start gap-3">
          <Face name={person.name} seed={person.staffId} size={36} />
          <div className="min-w-0 flex-1">
            <b className="block text-[15px] leading-tight font-semibold [overflow-wrap:anywhere]">{person.name}</b>
            <span className="block truncate text-xs text-muted-foreground">{[person.designation, person.employeeCode].filter(Boolean).join(" · ")}</span>
          </div>
        </div>

        <div className="mt-3.5 flex flex-wrap items-end justify-between gap-x-3 gap-y-1">
          <div>
            <span className="text-[12.5px] font-medium text-muted-foreground">{draft ? c.run.stats.toPay : c.slip.net}</span>
            <div className={cn("font-heading text-[30px] leading-[1.15] font-medium tabular-nums", draft?.problem === "short" && "text-danger")}>
              {draft?.problem === "short" ? `−${rupees(draft.short)}` : slip ? rupees(slip.net) : c.nothing}
            </div>
          </div>
          {status}
        </div>
        {stop ? <p className="mt-2 text-[13.5px]">{stop}</p> : null}
        {draft?.problem === "short" ? <Note>{c.run.fix.short(person.name, rupees(draft.short))}</Note> : null}
        {draft?.problem === "mismatch" ? <Note>{c.run.fix.mismatchSub(rupees(slip?.net), rupees(draft.second))}</Note> : null}
        {draft?.unmarked.length ? <Note>{p.unmarked(draft.unmarked.length)}</Note> : null}
        {held ? (
          <Note>
            <b className="font-semibold">{p.held}</b> {held}
          </Note>
        ) : null}
        {main.length ? (
          <div className="mt-3 grid gap-2">
            {main.map((m, i) => (
              <button key={m.label} type="button" className={i ? btn.sec : btn.pri} disabled={m.busy} onClick={m.run}>
                {m.icon}
                {m.label}
              </button>
            ))}
          </div>
        ) : null}

        {slip?.detail?.strip ? (
          <div className="mt-4">
            <DayStrip strip={slip.detail.strip} />
          </div>
        ) : null}
        {days ? (
          <p className="mt-2 text-[12.5px] text-muted-foreground">
            {days}.{" "}
            {slip?.detail?.strip ? (
              <Link href={`/staff/attendance/register?month=${month}`} className={btn.link}>
                {p.register}
              </Link>
            ) : null}
          </p>
        ) : null}

        {slip?.detail ? (
          <div className="mt-2">
            <SlipLines slip={{ detail: slip.detail }} after={after} />
          </div>
        ) : null}

        <div className="mt-4 flex flex-wrap gap-2">
          {draft && mine && person.suspended && draft.problem !== "no_salary" && draft.problem !== "suspended" ? (
            <button type="button" className={btn.secSm} onClick={() => setOpen("suspended")}>
              {p.suspendedPay}
            </button>
          ) : null}
          {draft && mine && slip ? (
            <button type="button" className={btn.secSm} onClick={() => setOpen("line")}>
              <PlusIcon aria-hidden />
              {p.addLine}
            </button>
          ) : null}
          {holdable && draft?.problem !== "mismatch" ? (
            <button type="button" className={btn.secSm} onClick={() => setOpen("hold")}>
              <PauseIcon aria-hidden />
              {p.hold}
            </button>
          ) : null}
          {slip?.id && held === null && mine && data.next ? (
            <button type="button" className={btn.secSm} onClick={() => setOpen("fix")}>
              <PlusIcon aria-hidden />
              {p.fixIn(monthLong(data.next.month))}
            </button>
          ) : null}
          {slip?.detail ? (
            <button type="button" className={btn.secSm} onClick={() => setOpen("slip")}>
              <ReceiptIcon aria-hidden />
              {p.seeSlip}
            </button>
          ) : null}
          <Link href={`/payroll/ledger/${row.staffId}`} className={btn.secSm}>
            <BookTextIcon aria-hidden />
            {c.slip.ledger}
          </Link>
          {person.leftOn ? (
            <button type="button" className={btn.secSm} onClick={() => setOpen("settle")}>
              <UsersIcon aria-hidden />
              {p.settle}
            </button>
          ) : null}
        </div>
        {earlier ? (
          <Note>
            {p.earlier(earlier)}{" "}
            <Link href="/payroll/due" className={btn.link}>
              {c.due.title}
            </Link>
          </Note>
        ) : null}

        {payments.length ? (
          <>
            <h3 className="mt-5 text-[13px] font-semibold">{c.slip.payments}</h3>
            <ul className="text-[13.5px]">
              {payments.map((x) => (
                <li key={x.id} className="flex items-center gap-2 border-b py-2 last:border-b-0">
                  <span className={cn("min-w-0 flex-1", x.cancelled && "text-faint")}>
                    <b className={cn("font-semibold tabular-nums", x.cancelled && "line-through")}>{rupees(x.amount)}</b>
                    <span className="block text-xs text-muted-foreground [overflow-wrap:anywhere]">{[longDate(x.paidOn), c.mode[x.mode], x.reference, x.by ? c.slip.by(x.by) : null].filter(Boolean).join(" · ")}</span>
                    {x.cancelled ? <span className="block text-xs">{[c.slip.cancelled, x.cancelReason].filter(Boolean).join(": ")}</span> : null}
                  </span>
                  {can.pay && !x.cancelled ? <RowMenu items={[{ label: c.slip.cancelPayment, onClick: () => setOpen(x), danger: true }]} /> : null}
                </li>
              ))}
            </ul>
          </>
        ) : null}
      </aside>

      {open === "salary" ? <SalaryDialog person={person} current={null} latestMonth={null} startMonth={month} today={today} onClose={close} /> : null}
      {open === "days" && draft ? <DaysDialog person={draft} name={person.name} month={month} onClose={close} /> : null}
      {open === "suspended" && draft ? <SuspendedPayDialog person={draft} name={person.name} month={month} onClose={close} /> : null}
      {open === "hold" ? <HoldDraftDialog staffId={row.staffId} name={person.name} month={month} onClose={close} /> : null}
      {open === "line" ? <LineDialog staffId={row.staffId} name={person.name} month={month} onClose={close} /> : null}
      {open === "fix" && data.next ? <LineDialog staffId={row.staffId} name={person.name} month={data.next.month} fixes={month} onClose={close} /> : null}
      {open === "advance" && draft ? <AdvanceNowDialog person={draft} name={person.name} month={month} onClose={close} /> : null}
      {open === "pay" && slip?.id ? <PayDialog targets={[slipTarget({ ...slip, id: slip.id }, person.name)]} today={today} onClose={close} /> : null}
      {open === "slip" && slip?.detail ? <SlipPaperDialog slip={{ ...slip, detail: slip.detail }} person={person} onClose={close} /> : null}
      {open === "settle" ? <SettlementDialog staffId={row.staffId} today={today} onClose={close} /> : null}
      {open && typeof open === "object" ? <CancelPaymentDialog payment={open} onClose={close} /> : null}
    </Card>
  );
}
