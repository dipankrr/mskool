"use client";

import { CalendarClockIcon, CheckIcon, ChevronDownIcon, ChevronRightIcon, UserPlusIcon } from "lucide-react";
import Link from "next/link";
import { Children, useMemo, useState, type ReactNode } from "react";

import { trpc } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";

import { payrollCopy as c } from "./copy";
import { byId, monthLong, rupees, rupeesOf, usePayrollScope, useSave, type ChangedPay, type PayMonth, type PayPerson } from "./data";
import { ChangeSlipDialog } from "./dialogs";
import { signed } from "./logic";
import { LineDialog } from "./run-dialogs";
import { Card, btn } from "./ui";

/** What a month opens with, however it is run: where it stands, what needs a hand, and what waits for the next one. */

export const plusMinus = (n: bigint) => (n === 0n ? c.nothing : n > 0n ? `+${rupeesOf(n)}` : `−${rupeesOf(-n)}`);

/** How far the month has got, in one line, on top of its figures. `at` is the step it is in now. */
export function MonthSummary({ steps, at, children }: { steps: readonly string[]; at: number; children: ReactNode }) {
  const figures = Children.toArray(children);
  return (
    <Card className="mb-4 overflow-hidden">
      <ol className="flex flex-wrap items-center gap-1.5 border-b px-[18px] py-2 text-[12.5px]">
        {steps.map((step, i) => (
          <li key={step} aria-current={i === at ? "step" : undefined} className="flex items-center gap-1.5">
            {i ? <ChevronRightIcon className="size-3.5 text-faint" aria-hidden /> : null}
            <span className={cn("inline-flex items-center gap-1 leading-[22px] text-muted-foreground", i === at && "rounded-full bg-primary-tint px-2.5 font-semibold text-primary-strong")}>
              {i < at || (i === at && i === steps.length - 1) ? <CheckIcon className="size-3.5 text-primary" strokeWidth={2.6} aria-hidden /> : null}
              {step}
            </span>
          </li>
        ))}
      </ol>
      <div className={cn("grid grid-cols-2 gap-px bg-border [&>*]:bg-card", figures.length === 3 ? "max-lg:[&>*:first-child]:col-span-2 lg:grid-cols-[1.35fr_1fr_1fr]" : "lg:grid-cols-[1.35fr_1fr_1fr_1fr]")}>{figures}</div>
    </Card>
  );
}

/** Paid out of the month's total. The one place either amount is said. */
export function PaidBar({ paid, net }: { paid: bigint; net: bigint }) {
  return (
    <>
      <span className="mt-2 block h-1 overflow-hidden rounded-full bg-neutral-tint" aria-hidden>
        <i className="block h-full rounded-full bg-primary transition-[width] duration-300" style={{ width: `${net > 0n ? Number((paid * 100n) / net) : 0}%` }} />
      </span>
      <span className="mt-1.5 block tabular-nums">{c.month.stats.paidOf(rupeesOf(paid), rupeesOf(net))}</span>
    </>
  );
}

const TINT = { red: "bg-danger-tint text-danger", amber: "bg-caution-tint text-caution", grey: "bg-neutral-tint text-neutral", green: "bg-primary-tint text-primary-strong" };
export type Concern = { key: string; tone: keyof typeof TINT; icon: ReactNode; title: string; sub: string; action?: ReactNode };
const SHOWN = 4;

/** Everything in the month that needs somebody, most urgent first. No box when there is nothing. */
export function Attention({ rows, right }: { rows: readonly Concern[]; right?: ReactNode }) {
  const [all, setAll] = useState(false);
  const a = c.month.attention;
  if (!rows.length) return null;
  return (
    <Card className="mb-4 overflow-hidden">
      <h2 className="flex min-h-[46px] items-center gap-2 px-[18px] text-sm font-semibold">
        {a.title}
        <span className="grid h-5 min-w-5 place-items-center rounded-full bg-foreground px-1.5 text-[11.5px] text-white tabular-nums">{rows.length}</span>
        {right ? <span className="ml-auto">{right}</span> : null}
      </h2>
      <ul>
        {(all ? rows : rows.slice(0, SHOWN)).map((x) => (
          <li key={x.key} className="flex items-center gap-3 border-t px-[18px] py-2.5">
            <span className={cn("grid size-8 shrink-0 place-items-center rounded-[9px] [&_svg]:size-[17px]", TINT[x.tone])} aria-hidden>
              {x.icon}
            </span>
            <span className="min-w-0 flex-1">
              <b className="block text-[13.5px] font-semibold">{x.title}</b>
              <span className="block text-[12.5px] text-muted-foreground tabular-nums">{x.sub}</span>
            </span>
            {x.action}
          </li>
        ))}
      </ul>
      {rows.length > SHOWN ? (
        <div className="border-t px-2 py-1.5">
          <button type="button" className={btn.ghostSm} aria-expanded={all} onClick={() => setAll(!all)}>
            {all ? a.fewer : a.all(rows.length)}
            <ChevronDownIcon className={cn("transition-transform", all && "rotate-180")} aria-hidden />
          </button>
        </div>
      ) : null}
    </Card>
  );
}

/** Corrections this month made that the next one will pay: one line, with the amounts inside. */
export function NextLines({ next, people }: { next: NonNullable<PayMonth["next"]>; people: ReadonlyMap<string, PayPerson> }) {
  const { scope, can, isLocked } = usePayrollScope();
  const remove = trpc.payroll.draft.removeLine.useMutation();
  const { pending, save } = useSave(() => undefined);
  const [open, setOpen] = useState(false);
  const lines = next.lines.flatMap((l) => {
    const person = people.get(l.staffId);
    return person ? [{ ...l, person }] : [];
  });
  if (!lines.length) return null;
  return (
    <Card className="mb-4 overflow-hidden">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex w-full items-center gap-2 px-[18px] py-2.5 text-left text-[13.5px] outline-none hover:bg-sunk focus-visible:bg-sunk">
        <span className="min-w-0 flex-1">
          {c.run.waitingFor(lines.length, monthLong(next.month))}, <b className="font-semibold tabular-nums">{plusMinus(lines.reduce((n, l) => n + signed(l.amount), 0n))}</b>
        </span>
        <ChevronDownIcon className={cn("size-4 shrink-0 text-faint transition-transform", open && "rotate-180")} aria-hidden />
      </button>
      {open ? (
        <ul>
          {lines.map((l) => (
            <li key={l.id} className="flex items-center gap-3 border-t px-[18px] py-2 text-[13.5px]">
              <b className="font-semibold">{l.person.name}</b>
              <span className="min-w-0 flex-1 truncate text-muted-foreground">{l.label}</span>
              <b className="font-semibold tabular-nums">{plusMinus(signed(l.amount))}</b>
              {can.manage && !isLocked(l.person) ? (
                <button type="button" className={btn.ghostSm} aria-label={`${c.run.remove}: ${l.person.name}, ${l.label}`} disabled={pending} onClick={() => void save(() => remove.mutateAsync({ ...scope, lineId: l.id }), c.line.removed)}>
                  {c.run.remove}
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
    </Card>
  );
}

/**
 * Days that changed after a month's pay was fixed: a last day typed late, a
 * joining date put right, a holiday declared afterwards. Nothing moves by
 * itself. Each row says what the pay was, what it comes to now, and has the one
 * button that puts it right.
 */
export function useChanged(data: PayMonth | undefined): { rows: Concern[]; dialog: ReactNode } {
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

  const rows = data.changed
    .filter((x) => people.has(x.staffId))
    .map((x): Concern => {
      const missed = x.fix === "missed";
      const was = w.was(rupees(x.was), rupees(x.now));
      return {
        key: `changed ${x.staffId} ${x.month}`,
        tone: "amber",
        icon: missed ? <UserPlusIcon /> : <CalendarClockIcon />,
        title: (missed ? w.missedLine : w.line)(name(x), monthLong(x.month)),
        sub: missed ? w.missed(rupees(x.now)) : x.fix === "settle" ? `${was} ${w.settle(rupeesOf(gap(x)))}` : was,
        action: action(x),
      };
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
