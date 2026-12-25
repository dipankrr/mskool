"use client";

import { CoinsIcon, LockIcon, PauseIcon, PlusIcon, ReceiptIcon, UsersIcon, XIcon } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { trpc } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";

import { payrollCopy as c } from "./copy";
import { longDate, monthLong, paise, payable, rupees, slipTarget, usePayrollScope, useSave, type PayLine, type PayMonth, type PayPayment } from "./data";
import { CancelPaymentDialog, PayDialog, SalaryDialog } from "./dialogs";
import { signed } from "./logic";
import { SettlementDialog, SlipPaperDialog } from "./paper";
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
 * One person's month beside the list: how the pay is made up, line by line,
 * and everything that can still be done about it. It stays open while you go
 * down the list, so a whole draft can be checked without closing anything.
 */
export function RunPanel({ row, data, today, earlier, onClose }: { row: RunRow; data: PayMonth; today: string; /** Owed to them from earlier months, in words. */ earlier: string | null; onClose: () => void }) {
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

  return (
    <Card className="h-fit max-h-[calc(100dvh-88px)] overflow-hidden max-xl:fixed max-xl:inset-y-0 max-xl:right-0 max-xl:z-40 max-xl:h-dvh max-xl:max-h-none max-xl:w-[min(420px,100vw)] max-xl:rounded-none max-xl:shadow-pop xl:sticky xl:top-[72px]">
      <aside ref={box} aria-label={person.name} className="max-h-[inherit] overflow-y-auto overscroll-contain px-[18px] py-4 max-xl:h-full">
        <div className="flex items-start gap-3">
          <Face name={person.name} seed={person.staffId} size={38} />
          <div className="min-w-0 flex-1">
            <b className="block truncate text-[15px] font-semibold">{person.name}</b>
            <span className="block truncate text-xs text-muted-foreground">{[person.designation, person.employeeCode].filter(Boolean).join(" · ")}</span>
          </div>
          <button type="button" className={btn.iconSm} aria-label={p.close} title={p.close} onClick={onClose}>
            <XIcon />
          </button>
        </div>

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

        {stop ? <p className="mt-4 text-[13.5px]">{stop}</p> : null}
        {slip?.detail ? (
          <div className="mt-2">
            <SlipLines slip={{ ...slip, detail: slip.detail }} net={draft ? c.run.stats.toPay : c.slip.net} after={after} />
          </div>
        ) : null}

        {draft?.problem === "short" ? <Note>{c.run.fix.short(person.name, rupees(draft.short))}</Note> : null}
        {draft?.problem === "mismatch" ? <Note>{c.run.fix.mismatchSub(rupees(slip?.net), rupees(draft.second))}</Note> : null}
        {draft?.unmarked.length ? <Note>{p.unmarked(draft.unmarked.length)}</Note> : null}
        {held !== null ? (
          <Note>
            <b className="font-semibold">{p.held}</b> {held}
          </Note>
        ) : null}

        <div className="mt-4 flex flex-wrap gap-2">
          {draft && mine ? (
            <>
              {draft.problem === "no_salary" ? (
                <button type="button" className={btn.secSm} onClick={() => setOpen("salary")}>
                  {p.setSalary}
                </button>
              ) : null}
              {draft.problem === "needs_days" ? (
                <button type="button" className={btn.secSm} onClick={() => setOpen("days")}>
                  {c.run.fix.typeDays}
                </button>
              ) : null}
              {person.suspended && draft.problem !== "no_salary" ? (
                <button type="button" className={btn.secSm} onClick={() => setOpen("suspended")}>
                  {p.suspendedPay}
                </button>
              ) : null}
              {slip ? (
                <button type="button" className={btn.secSm} onClick={() => setOpen("line")}>
                  <PlusIcon />
                  {p.addLine}
                </button>
              ) : null}
              {data.added ? null : held !== null ? (
                <button type="button" className={btn.secSm} disabled={answering} onClick={() => answer(row.staffId, month, { heldReason: null }, c.slip.released)}>
                  {p.release}
                </button>
              ) : (
                <button type="button" className={btn.secSm} onClick={() => setOpen("hold")}>
                  <PauseIcon />
                  {p.hold}
                </button>
              )}
            </>
          ) : null}
          {data.added && (draft || held !== null) && can.pay && !isLocked(person) && !stop && draft?.problem !== "short" && draft?.problem !== "mismatch" ? (
            <button type="button" className={cn(btn.pri, "h-[30px] px-2.5 text-[12.5px]")} disabled={finalising} onClick={() => finalise(row.staffId, month, person.name)}>
              <LockIcon />
              {p.finalise}
            </button>
          ) : null}
          {slip?.id && payable(slip) && can.pay ? (
            <button type="button" className={cn(btn.pri, "h-[30px] px-2.5 text-[12.5px]")} onClick={() => setOpen("pay")}>
              <CoinsIcon />
              {p.record}
            </button>
          ) : null}
          {slip?.id && held === null && mine && data.next ? (
            <button type="button" className={btn.secSm} onClick={() => setOpen("fix")}>
              <PlusIcon />
              {p.addTo(monthLong(data.next.month))}
            </button>
          ) : null}
          {slip?.detail ? (
            <button type="button" className={btn.secSm} onClick={() => setOpen("slip")}>
              <ReceiptIcon />
              {p.seeSlip}
            </button>
          ) : null}
          {person.leftOn ? (
            <button type="button" className={btn.secSm} onClick={() => setOpen("settle")}>
              <UsersIcon />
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
                    <span className="block truncate text-xs text-muted-foreground">{[longDate(x.paidOn), c.mode[x.mode], x.reference].filter(Boolean).join(" · ")}</span>
                    {x.cancelled ? <span className="block text-xs">{[c.slip.cancelled, x.cancelReason].filter(Boolean).join(": ")}</span> : null}
                  </span>
                  {can.pay && !x.cancelled ? <RowMenu items={[{ label: c.slip.cancelPayment, onClick: () => setOpen(x), danger: true }]} /> : null}
                </li>
              ))}
            </ul>
          </>
        ) : null}
        {slip?.id && paise(slip.paid) > 0n && paise(slip.left) > 0n ? (
          <div className="flex justify-between border-t border-line-strong pt-2 text-[13.5px] font-semibold text-caution">
            <span>{c.slip.left}</span>
            <span className="tabular-nums">{rupees(slip.left)}</span>
          </div>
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
