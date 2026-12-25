"use client";

import { CalendarClockIcon } from "lucide-react";
import { useMemo, useState } from "react";

import { trpc } from "@/lib/trpc/client";

import { payrollCopy as c } from "./copy";
import { byId, monthLong, rupees, rupeesOf, usePayrollScope, useSave, type ChangedPay, type PayMonth } from "./data";
import { ChangeSlipDialog } from "./dialogs";
import { signed } from "./logic";
import { LineDialog } from "./run-dialogs";
import { Card, btn } from "./ui";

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
          <li key={x.slipId} className="flex items-center gap-3 border-t px-[18px] py-2.5">
            <span className="grid size-8 shrink-0 place-items-center rounded-[9px] bg-caution-tint text-caution [&_svg]:size-[17px]">
              <CalendarClockIcon />
            </span>
            <span className="min-w-0 flex-1">
              <b className="block truncate text-[13.5px] font-semibold">{w.line(name(x), monthLong(x.month))}</b>
              <span className="block truncate text-[12.5px] text-muted-foreground tabular-nums">{w.was(rupees(x.was), rupees(x.now))}</span>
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
