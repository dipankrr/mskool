"use client";

import { CalendarClockIcon } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";

import { trpc } from "@/lib/trpc/client";

import { payrollCopy as c } from "./copy";
import { byId, monthLong, rupees, rupeesOf, usePayrollScope, useSave, type ChangedPay, type PayMonth, type PayPerson } from "./data";
import { ChangeSlipDialog } from "./dialogs";
import { signed } from "./logic";
import { LineDialog } from "./run-dialogs";
import { Card, btn } from "./ui";

export const plusMinus = (n: bigint) => (n === 0n ? c.nothing : n > 0n ? `+${rupeesOf(n)}` : `−${rupeesOf(-n)}`);

/** Corrections this month made that the next one will pay. */
export function NextLines({ next, people }: { next: NonNullable<PayMonth["next"]>; people: ReadonlyMap<string, PayPerson> }) {
  const { scope, can, isLocked } = usePayrollScope();
  const remove = trpc.payroll.draft.removeLine.useMutation();
  const { pending, save } = useSave(() => undefined);
  return (
    <Card className="mb-4 overflow-hidden">
      <h2 className="px-[18px] py-3 text-sm font-semibold">{c.run.waitingFor(monthLong(next.month))}</h2>
      <ul>
        {next.lines.map((l) => {
          const person = people.get(l.staffId);
          if (!person) return null;
          return (
            <li key={l.id} className="flex items-center gap-3 border-t px-[18px] py-2 text-[13.5px]">
              <b className="font-semibold">{person.name}</b>
              <span className="min-w-0 flex-1 truncate text-muted-foreground">{l.label}</span>
              <b className="font-semibold tabular-nums">{plusMinus(signed(l.amount))}</b>
              {can.manage && !isLocked(person) ? (
                <button type="button" className={btn.ghostSm} disabled={pending} onClick={() => void save(() => remove.mutateAsync({ ...scope, lineId: l.id }), c.line.removed)}>
                  {c.run.remove}
                </button>
              ) : null}
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

/**
 * Days that changed after a month's pay was fixed: a last day typed late, a
 * joining date put right, a holiday declared afterwards. Nothing moves by
 * itself. Each row says what the pay was, what it comes to now, and has the one
 * button that puts it right.
 */
export function ChangedList({ data }: { data: PayMonth }) {
  const { scope, can, isLocked } = usePayrollScope();
  const people = useMemo(() => byId(data.people), [data.people]);
  const again = trpc.payroll.draft.finalisePerson.useMutation();
  const { pending, save } = useSave(() => undefined);
  const [open, setOpen] = useState<ChangedPay | null>(null);
  const w = c.changed;
  // A final month takes its corrections on the one after it.
  const lineMonth = data.added ? data.next?.month : data.month;
  const rows = data.changed.filter((x) => people.has(x.staffId));
  if (!rows.length) return null;
  const name = (x: ChangedPay) => people.get(x.staffId)!.name;
  const gap = (x: ChangedPay) => (signed(x.amount) < 0n ? -signed(x.amount) : signed(x.amount));
  const slip = open?.fix === "slip" ? data.slips.find((s) => s.id === open.slipId) : undefined;
  const reason = open ? w.reason(monthLong(open.month)) : "";

  const action = (x: ChangedPay) => {
    if (x.fix === "settle") return <span className="text-[12.5px] text-muted-foreground">{w.settle(rupeesOf(gap(x)))}</span>;
    // The month's own page adds them, asking for their days if it needs to.
    if (x.fix === "missed") return <Link href={`/payroll/month?month=${x.month}`} className={btn.secSm}>{w.open(monthLong(x.month))}</Link>;
    if (x.fix === "line" && !lineMonth) return null;
    if (isLocked(people.get(x.staffId)) || !(x.fix === "again" ? can.pay : can.manage)) return null;
    const run = () => (x.fix === "again" ? void save(() => again.mutateAsync({ ...scope, staffId: x.staffId, month: x.month, again: true }), w.done(name(x), monthLong(x.month))) : setOpen(x));
    return (
      <button type="button" className={btn.secSm} disabled={pending} onClick={run}>
        {x.fix === "line" ? (signed(x.amount) < 0n ? w.cut(rupeesOf(gap(x))) : w.add(rupeesOf(gap(x)))) : x.fix === "again" ? w.again : w.makeIt(rupees(x.now))}
      </button>
    );
  };

  return (
    <Card className="mb-4 overflow-hidden">
      <h2 className="flex min-h-[50px] items-center gap-2 px-[18px] text-sm font-semibold">
        {w.title}
        <span className="grid h-5 min-w-5 place-items-center rounded-full bg-foreground px-1.5 text-[11.5px] text-white tabular-nums">{rows.length}</span>
      </h2>
      <ul>
        {rows.map((x) => (
          <li key={`${x.staffId} ${x.month}`} className="flex items-center gap-3 border-t px-[18px] py-2.5">
            <span className="grid size-8 shrink-0 place-items-center rounded-[9px] bg-caution-tint text-caution [&_svg]:size-[17px]">
              <CalendarClockIcon />
            </span>
            <span className="min-w-0 flex-1">
              <b className="block truncate text-[13.5px] font-semibold">{w.line(name(x), monthLong(x.month))}</b>
              <span className="block truncate text-[12.5px] text-muted-foreground tabular-nums">{x.fix === "missed" ? w.missed(rupees(x.now)) : w.was(rupees(x.was), rupees(x.now))}</span>
            </span>
            {action(x)}
          </li>
        ))}
      </ul>
      {open?.fix === "line" && lineMonth ? (
        <LineDialog
          staffId={open.staffId}
          name={name(open)}
          month={lineMonth}
          fixes={open.month}
          start={{ label: reason, direction: signed(open.amount) < 0n ? "cut" : "add", amount: gap(open) }}
          onClose={() => setOpen(null)}
        />
      ) : null}
      {open && slip ? <ChangeSlipDialog slip={slip} name={name(open)} start={{ amount: signed(slip.net) + signed(open.amount), reason }} onClose={() => setOpen(null)} /> : null}
    </Card>
  );
}
