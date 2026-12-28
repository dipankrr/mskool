"use client";

import { CheckIcon, ContrastIcon, MinusIcon, PauseIcon } from "lucide-react";
import Link from "@/components/link";
import type { ReactNode } from "react";

import { formatMoneyPlain, fromPaise } from "@/lib/money";
import { cn } from "@/lib/utils";

import { payrollCopy as c } from "./copy";
import { monthLongYear, paise, rupees, type DraftPerson, type PayPerson, type PaySlip } from "./data";
import { homeCopy } from "./home-copy";
import { slipFigure, type YearView } from "./logic";

const t = homeCopy.year;
/** The year table's ways to look: who is paid, or one of the figures. */
export type GridView = "state" | YearView;
/** The figure behind a view. "Paid or not" still adds up net pay. */
export const figureOf = (view: GridView): YearView => (view === "state" ? "net" : view);

/** "30,050": the grid says "in rupees" once instead of on every cell. */
export const bare = (amount: bigint) => formatMoneyPlain(fromPaise(amount)).replace(/\.00$/, "");
/** A figure in the grid: rupees, or days when unpaid days are shown. */
export const shownAs = (view: YearView, n: bigint) => (view === "unpaid" ? (n ? String(Number(n) / 2) : c.nothing) : bare(n));

export const WAIT = { no_salary: c.year.noSalary, needs_days: c.year.needsDays, suspended: c.year.suspended, ready: c.year.ready, short: c.year.short, mismatch: c.year.mismatch };

export type SlipState = "paid" | "part" | "left" | "held" | "none";
export function slipState(slip: Pick<PaySlip, "held" | "net" | "paid" | "left">): SlipState {
  if (slip.held) return "held";
  if (paise(slip.left) > 0n) return paise(slip.paid) > 0n ? "part" : "left";
  return paise(slip.net) === 0n ? "none" : "paid";
}

const LOOK: Record<SlipState, string> = {
  paid: "bg-primary-tint text-primary-strong",
  part: "bg-caution-tint text-caution shadow-[inset_0_0_0_1.5px_#E2A54C]",
  left: "bg-[#E2A54C] text-[#3A2503]",
  held: "bg-neutral-tint text-neutral",
  none: "bg-neutral-tint text-faint",
};
const MARK: Record<SlipState, ReactNode> = {
  paid: <CheckIcon className="size-[13px]" strokeWidth={2.8} />,
  part: <ContrastIcon className="size-[13px]" strokeWidth={2.4} />,
  left: <i className="size-1.5 rounded-full bg-current" />,
  held: <PauseIcon className="size-[13px]" strokeWidth={2.6} />,
  none: <MinusIcon className="size-[13px]" strokeWidth={2.4} />,
};
export const STATE_WORD: Record<SlipState, string> = { paid: c.status.paid, part: t.part, left: t.toPay, held: c.status.held, none: c.status.none };

export const Square = ({ state }: { state: SlipState }) => (
  <span className={cn("inline-grid h-6 w-7 place-items-center rounded-[7px]", LOOK[state])} aria-hidden>
    {MARK[state]}
  </span>
);

/** The mark for "not paid yet", so the colour is never the only sign. The words are in the legend and the cell's label. */
export const UnpaidDot = () => <i className="inline-block size-1.5 rounded-full bg-[#E2A54C]" aria-hidden />;

const focus = "outline-none hover:bg-foreground/5 focus-visible:ring-[3px] focus-visible:ring-ring/25";

/** The open month in the year grid. It opens the month, where it can still change. */
export function DraftCell({ month, person, draft, view }: { month: string; person: PayPerson; draft: DraftPerson | undefined; view: GridView }) {
  if (!draft) return <span className="px-1.5 text-faint">{c.nothing}</span>;
  const stuck = draft.problem !== null && !draft.heldReason;
  const word = draft.heldReason ? c.status.held : draft.problem ? WAIT[draft.problem] : null;
  const figure = draft.slip ? (view === "state" ? rupees(draft.slip.net) : shownAs(view, slipFigure(draft.slip, view))) : null;
  const says = [figure, c.year.draft, draft.heldReason ? t.held(draft.heldReason) : word].filter(Boolean).join(", ");
  return (
    <Link
      href={`/payroll/month?month=${month}`}
      title={says}
      aria-label={`${person.name}, ${monthLongYear(month)}, ${says}`}
      className={cn("block rounded-[7px] px-1.5 py-1", focus, stuck ? "text-xs font-semibold text-danger" : "text-muted-foreground", view === "state" && "text-center text-xs")}
    >
      {word ?? (view === "state" ? c.year.draft : (figure ?? c.nothing))}
    </Link>
  );
}

/** One person's month. Opens the slip, or the month when they aren't in it yet. */
export function YearCell({ person, slip, month, waiting, view, onSlip }: { person: PayPerson; slip: PaySlip | undefined; month: string; waiting?: keyof typeof WAIT; view: GridView; onSlip: (slip: PaySlip) => void }) {
  const center = view === "state" && "text-center";
  if (!slip) {
    return waiting ? (
      <Link href={`/payroll/month?month=${month}`} aria-label={`${person.name}, ${monthLongYear(month)}, ${WAIT[waiting]}`} className={cn("block px-1.5 text-xs font-semibold text-danger hover:underline", center)}>
        {WAIT[waiting]}
      </Link>
    ) : (
      <span className={cn("block px-1.5 text-faint", center)}>{c.nothing}</span>
    );
  }
  const state = slipState(slip);
  const unpaid = state === "part" || state === "left";
  const note = state === "held" ? c.status.held : state === "part" ? c.year.cellDue(bare(paise(slip.left))) : null;
  const figure = view === "state" ? rupees(slip.net) : shownAs(view, slipFigure(slip, view));
  const word = state === "held" && slip.heldReason ? t.held(slip.heldReason) : (note ?? STATE_WORD[state]);
  const says = `${figure}, ${word}`;
  if (view === "state") {
    return (
      <button type="button" onClick={() => onSlip(slip)} title={says} aria-label={`${person.name}, ${monthLongYear(month)}, ${says}`} className={cn("mx-auto grid rounded-[10px] p-1", focus)}>
        <Square state={state} />
      </button>
    );
  }
  return (
    <button
      type="button"
      onClick={() => onSlip(slip)}
      title={says}
      aria-label={`${person.name}, ${monthLongYear(month)}, ${says}`}
      className={cn("block w-full rounded-[7px] px-1.5 py-1 text-right", focus, state === "held" ? "bg-neutral-tint text-muted-foreground" : unpaid && "font-semibold text-caution")}
    >
      <span className="inline-flex items-center gap-1.5">
        {unpaid ? <UnpaidDot /> : null}
        {figure}
      </span>
      {note ? <span className="block text-[11px] whitespace-nowrap leading-[14px] font-semibold">{note}</span> : null}
    </button>
  );
}
