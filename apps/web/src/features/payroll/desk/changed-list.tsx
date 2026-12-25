"use client";

import { ChevronDownIcon } from "lucide-react";
import Link from "next/link";
import { useMemo, useState, type ReactNode } from "react";

import type { Tone } from "@/features/fees/desk/ui";
import { trpc } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";

import { payrollCopy as c } from "./copy";
import { byId, monthLong, rupees, rupeesOf, usePayrollScope, useSave, type ChangedPay, type PayMonth, type PayPerson } from "./data";
import { ChangeSlipDialog } from "./dialogs";
import { signed } from "./logic";
import { runCopy as t } from "./run-copy";
import { LineDialog } from "./run-dialogs";
import { btn } from "./ui";

/** What a month needs somebody for, however it is run, and what waits for the next one. */

export const plusMinus = (n: bigint) => (n === 0n ? c.nothing : n > 0n ? `+${rupeesOf(n)}` : `−${rupeesOf(-n)}`);

/** A row of "Fix first": who, what is wrong, and the button that settles it. */
export type Fix = {
  key: string;
  person: PayPerson;
  tag: { tone: Tone; text: string };
  sub: string;
  actions: ReactNode;
  /** A box to type their days in, where the school types them. */
  days?: ReactNode;
  /** Set when the row opens this person's month. */
  onOpen?: () => void;
};
/** The button that settles a row. */
export const fixBtn = cn(btn.pri, "h-[30px] rounded-lg px-2.5 text-[12.5px]");

const FEW = 3;

/** Corrections this month made that the next one will pay. A few are listed; more open on a click. */
export function NextLines({ next, people }: { next: NonNullable<PayMonth["next"]>; people: ReadonlyMap<string, PayPerson> }) {
  const { scope, can, isLocked } = usePayrollScope();
  const remove = trpc.payroll.draft.removeLine.useMutation();
  const { pending, save } = useSave(() => undefined);
  const lines = next.lines.flatMap((l) => {
    const person = people.get(l.staffId);
    return person ? [{ ...l, person }] : [];
  });
  const [asked, setAsked] = useState<boolean | null>(null);
  const open = asked ?? lines.length <= FEW;
  if (!lines.length) return null;
  return (
    <div>
      <button type="button" aria-expanded={open} onClick={() => setAsked(!open)} className="flex w-full items-baseline gap-3 rounded-md py-1 text-left outline-none focus-visible:ring-[3px] focus-visible:ring-ring/25">
        <span className="flex min-w-0 flex-1 items-center text-muted-foreground">
          {c.run.waitingFor(lines.length, monthLong(next.month))}
          <ChevronDownIcon className={cn("ml-1 size-3.5 shrink-0 text-faint transition-transform", open && "rotate-180")} aria-hidden />
        </span>
        <b className="font-semibold tabular-nums">{plusMinus(lines.reduce((n, l) => n + signed(l.amount), 0n))}</b>
      </button>
      {open ? (
        <ul>
          {lines.map((l) => (
            <li key={l.id} className="flex items-baseline gap-3 py-1">
              <span className="min-w-0 flex-1">
                {l.label}, {l.person.name}
                {can.manage && !isLocked(l.person) ? (
                  <button type="button" className={cn(btn.link, "ml-2 text-xs disabled:opacity-50")} aria-label={`${c.run.remove}: ${l.person.name}, ${l.label}`} disabled={pending} onClick={() => void save(() => remove.mutateAsync({ ...scope, lineId: l.id }), c.line.removed)}>
                    {c.run.remove}
                  </button>
                ) : null}
              </span>
              <span className="tabular-nums">{plusMinus(signed(l.amount))}</span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

/**
 * Days that changed after a month's pay was fixed: a last day typed late, a
 * joining date put right, a holiday declared afterwards. Nothing moves by
 * itself. Each row says what the pay was, what it comes to now, and has the one
 * button that puts it right.
 */
export function useChanged(data: PayMonth | undefined): { rows: Fix[]; dialog: ReactNode } {
  const { scope, can, isLocked } = usePayrollScope();
  const people = useMemo(() => byId(data?.people ?? []), [data]);
  const again = trpc.payroll.draft.finalisePerson.useMutation();
  const { pending, save } = useSave(() => undefined);
  const [open, setOpen] = useState<ChangedPay | null>(null);
  if (!data) return { rows: [], dialog: null };
  const w = c.changed;
  // A final month takes its corrections on the one after it.
  const lineMonth = data.added ? data.next?.month : data.month;
  const name = (x: ChangedPay) => people.get(x.staffId)?.name ?? "";
  const gap = (x: ChangedPay) => (signed(x.amount) < 0n ? -signed(x.amount) : signed(x.amount));
  const slip = open?.fix === "slip" ? data.slips.find((s) => s.id === open.slipId) : undefined;
  const reason = open ? w.reason(monthLong(open.month)) : "";

  const action = (x: ChangedPay) => {
    if (x.fix === "settle") return null;
    // The month's own page adds them, asking for their days if it needs to.
    if (x.fix === "missed") return <Link href={`/payroll/month?month=${x.month}`} className={fixBtn} aria-label={`${w.open(monthLong(x.month))}: ${name(x)}`}>{w.open(monthLong(x.month))}</Link>;
    if (x.fix === "line" && !lineMonth) return null;
    if (isLocked(people.get(x.staffId)) || !(x.fix === "again" ? can.pay : can.manage)) return null;
    const run = () => (x.fix === "again" ? void save(() => again.mutateAsync({ ...scope, staffId: x.staffId, month: x.month, again: true }), w.done(name(x), monthLong(x.month))) : setOpen(x));
    const label = x.fix === "line" ? (signed(x.amount) < 0n ? w.cut(rupeesOf(gap(x))) : w.add(rupeesOf(gap(x)))) : x.fix === "again" ? w.again : w.makeIt(rupees(x.now));
    return (
      <button type="button" className={fixBtn} disabled={pending} aria-label={`${label}: ${name(x)}`} onClick={run}>
        {label}
      </button>
    );
  };

  const rows = data.changed.flatMap((x): Fix[] => {
    const person = people.get(x.staffId);
    if (!person) return [];
    const missed = x.fix === "missed";
    const was = w.was(rupees(x.was), rupees(x.now));
    return [
      {
        key: `changed ${x.staffId} ${x.month}`,
        person,
        tag: { tone: "cau", text: (missed ? t.tag.missed : t.tag.changed)(monthLong(x.month)) },
        sub: missed ? w.missed(rupees(x.now)) : x.fix === "settle" ? `${was} ${w.settle(rupeesOf(gap(x)))}` : was,
        actions: action(x),
      },
    ];
  });

  const dialog =
    open?.fix === "line" && lineMonth ? (
      <LineDialog
        staffId={open.staffId}
        name={name(open)}
        month={lineMonth}
        fixes={open.month}
        start={{ label: reason, direction: signed(open.amount) < 0n ? "cut" : "add", amount: gap(open) }}
        onClose={() => setOpen(null)}
      />
    ) : open && slip ? (
      <ChangeSlipDialog slip={slip} name={name(open)} start={{ amount: signed(slip.net) + signed(open.amount), reason }} onClose={() => setOpen(null)} />
    ) : null;
  return { rows, dialog };
}
