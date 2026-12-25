"use client";

import { cn } from "@/lib/utils";

import { fixBtn, plusMinus, type Fix } from "./changed-list";
import { payrollCopy as c } from "./copy";
import { payable, rupees, rupeesOf, shortDate, usePayrollScope, type DraftPerson, type PayMonth, type PayPayment } from "./data";
import { runCopy as t } from "./run-copy";
import { DaysCell } from "./run-dialogs";
import { addedOf, cutsOf, dayCount, figuresOf, type Before, type RunRow, type RunStatus } from "./run-logic";
import { useFinalisePerson } from "./run-panel";
import { LinkButton, PaidCell, Reasons, Small, TickBox, Who, num, td } from "./run-table";
import { SlipStatus, Tag, btn, rowOpens } from "./ui";

const r = c.run;

/** Where one person stands, for the panel about them. */
export function StatusTag({ status, slip }: { status: RunStatus; slip: RunRow["slip"] }) {
  const s = r.status;
  switch (status.kind) {
    case "held":
      return <Tag tone="neu">{c.status.held}</Tag>;
    case "slip":
      return slip ? <SlipStatus slip={slip} /> : null;
    case "no_salary":
      return <Tag tone="cri">{s.noSalary}</Tag>;
    case "needs_days":
      return <Tag tone="cau">{s.needsDays}</Tag>;
    case "suspended":
      return <Tag tone="neu">{s.suspended}</Tag>;
    case "short":
      return <Tag tone="cri">{s.short}</Tag>;
    case "mismatch":
      return <Tag tone="cri">{s.mismatch}</Tag>;
    case "unmarked":
      return <Tag tone="cau">{s.unmarked(status.days)}</Tag>;
    case "notFinal":
      return <Tag tone="cau">{s.notFinal}</Tag>;
    default:
      return <Tag tone="pos">{s.ready}</Tag>;
  }
}

const URGENT: readonly DraftPerson["problem"][] = ["mismatch", "short", "no_salary", "needs_days", "suspended", null];
export const byUrgency = (a: RunRow, b: RunRow) => URGENT.indexOf(a.draft?.problem ?? null) - URGENT.indexOf(b.draft?.problem ?? null);

export type FixDialog = "salary" | "days" | "suspended" | "hold";

/** Somebody whose pay can't be worked out, as a row that says why and has the button that settles it. */
export function useProblemRow({ data, typed, onAsk, onPick }: { data: PayMonth; typed: boolean; onAsk: (kind: FixDialog, row: RunRow) => void; onPick: (id: string) => void }) {
  const { can, isLocked } = usePayrollScope();
  const f = r.fix;
  const s = r.status;
  return (x: RunRow, draft: DraftPerson, problem: NonNullable<DraftPerson["problem"]>): Fix => {
    const who = x.person.name;
    const open = () => onPick(x.staffId);
    const sums = x.slip ? figuresOf(x.slip) : null;
    const looks: Record<NonNullable<DraftPerson["problem"]>, Pick<Fix, "tag" | "sub"> & { button: string; run: () => void }> = {
      no_salary: { tag: { tone: "cri", text: t.tag.noPay }, sub: t.notInTotals, button: f.setSalary, run: () => onAsk("salary", x) },
      needs_days: { tag: { tone: "cau", text: s.needsDays }, sub: f.needsDaysSub(rupees(draft.rate)), button: f.typeDays, run: () => onAsk("days", x) },
      suspended: { tag: { tone: "cau", text: t.tag.suspended }, sub: f.suspendedSub, button: f.decide, run: () => onAsk("suspended", x) },
      short: { tag: { tone: "cri", text: s.short }, sub: [t.moreCut(rupees(draft.short)), sums ? t.payAndCuts(rupeesOf(sums.gross), rupeesOf(sums.cuts)) : null, f.shortSub].filter(Boolean).join(" "), button: f.open, run: open },
      // A final month has no hold for somebody it left out, so there it only opens them.
      mismatch: { tag: { tone: "cri", text: s.mismatch }, sub: f.mismatchSub(rupees(x.slip?.net), rupees(draft.second)), ...(data.added ? { button: f.open, run: open } : { button: f.hold, run: () => onAsk("hold", x) }) },
    };
    const { button, run, ...look } = looks[problem];
    const mine = can.manage && !isLocked(x.person);
    return {
      ...look,
      key: x.staffId,
      person: x.person,
      onOpen: open,
      days: typed && problem !== "no_salary" ? <DaysCell key={`${data.month}|${draft.typedDays}`} person={draft} name={who} month={data.month} locked={!mine} /> : null,
      actions: mine ? (
        <>
          {!data.added && problem !== "mismatch" ? (
            <button type="button" className={btn.secSm} aria-label={`${f.hold}: ${who}`} onClick={() => onAsk("hold", x)}>
              {f.hold}
            </button>
          ) : null}
          <button type="button" className={fixBtn} aria-label={`${button}: ${who}`} onClick={run}>
            {button}
          </button>
        </>
      ) : null,
    };
  };
}

/** What a full month's list knows about everyone in it. */
export type RowInfo = {
  data: PayMonth;
  typed: boolean;
  countUnmarked: boolean;
  raisedOn: (staffId: string) => string | null;
  /** Their slip the month before. */
  before: (staffId: string) => Before | undefined;
  payments: ReadonlyMap<string, readonly PayPayment[]>;
};

/** One person: the salary, what changed it, what came out, and what they get. */
export function PersonRow({ row, info, twin, on, tick, indent, onPick, onPay, onSlip }: { row: RunRow; info: RowInfo; twin: boolean; on: boolean; tick?: { on: boolean; toggle: () => void } | null; /** Others in the list have a tick box, so this name lines up with theirs. */ indent: boolean; onPick: () => void; onPay: () => void; onSlip: () => void }) {
  const { can, isLocked } = usePayrollScope();
  const { pending, finalise } = useFinalisePerson();
  const { slip, draft, person, held } = row;
  const { data, typed } = info;
  const f = slip ? figuresOf(slip) : null;
  const opens = rowOpens(onPick);
  const short = draft?.problem === "short";
  const mine = can.manage && !isLocked(person);
  const joined = person.joinedOn?.startsWith(data.month) ? c.month.notes.joined(shortDate(person.joinedOn)) : null;
  const why = held && !slip?.id ? `${r.panel.held} ${held}` : null;

  return (
    <tr {...opens} id={`pay-${row.staffId}`} aria-label={person.name} aria-expanded={on} className={cn(opens.className, "scroll-mt-28 scroll-mb-4", on && "[&>td]:!bg-primary-tint/60")}>
      <td className={td}>
        <span className="flex items-center gap-2.5">
          {tick ? <TickBox on={tick.on} label={t.tick(person.name)} onClick={tick.toggle} /> : indent ? <span className="w-[18px] shrink-0" /> : null}
          <Who person={person} note={[joined, why].filter(Boolean).join(" · ") || null} twin={twin} />
        </span>
      </td>
      <td className={num}>
        {f && slip ? rupeesOf(f.full) : <span className="text-faint">{draft?.rate ? `${rupees(draft.rate)} ${c.salary.day}` : draft?.problem === "no_salary" ? r.notSet : c.nothing}</span>}
        <SalaryNote row={row} info={info} />
      </td>
      <td className={cn(td, "text-center")}>
        {data.added ? (
          draft ? (
            <>
              <Tag tone={held === null ? "cau" : "neu"}>{held === null ? r.status.notFinal : c.status.held}</Tag>
              {held === null && can.pay && !isLocked(person) ? (
                <span className="mt-0.5 block">
                  <LinkButton label={r.panel.finalise} name={person.name} disabled={pending} onClick={() => finalise(row.staffId, data.month, person.name)} />
                </span>
              ) : null}
            </>
          ) : slip ? (
            <>
              <PaidCell slip={slip} payments={info.payments.get(slip.id ?? "") ?? []} canPay={can.pay && payable(slip)} />
              {can.pay && payable(slip) ? (
                <span className="mt-0.5 block">
                  <LinkButton label={c.month.markPaid} name={person.name} onClick={onPay} />
                </span>
              ) : null}
            </>
          ) : null
        ) : (
          <>
            {typed && draft && draft.problem !== "no_salary" ? <DaysCell key={`${data.month}|${draft.typedDays}`} person={draft} name={person.name} month={data.month} locked={!mine} /> : <DaysNumber row={row} />}
            <DaysNote row={row} info={info} />
          </>
        )}
      </td>
      <td className={cn(num, !f?.change && "text-faint", f && f.change < 0n && "text-danger", f && f.change > 0n && "text-positive")}>
        {plusMinus(f?.change ?? 0n)}
        {slip ? <Reasons parts={addedOf(slip)} unpaid={slip.detail?.unpaid} /> : null}
      </td>
      <td className={cn(num, !f?.cuts && "text-faint")}>
        {plusMinus(-(f?.cuts ?? 0n))}
        {slip ? <Reasons parts={cutsOf(slip)} amounts /> : null}
      </td>
      <td className={cn(num, "text-[14px] font-semibold", short && "text-danger", held !== null && "text-muted-foreground", !f && "text-faint")}>
        {short ? `−${rupees(draft.short)}` : f ? rupeesOf(f.net) : c.nothing}
        {slip?.id && slip.detail ? (
          <span className="block">
            <LinkButton label={r.panel.seeSlip} name={person.name} onClick={onSlip} />
          </span>
        ) : null}
      </td>
    </tr>
  );
}

/** Under a salary: what one day pays, what it was last month, and the day a new one began. */
function SalaryNote({ row: { slip, staffId }, info }: { row: RunRow; info: RowInfo }) {
  if (!slip) return null;
  const rate = (s: Before) => (s.payKind === "daily" ? `${rupees(s.salary)} ${c.salary.day}` : rupees(s.salary));
  const was = info.before(staffId);
  const raisedOn = info.raisedOn(staffId);
  const notes = [
    slip.payKind === "daily" ? (info.data.added ? c.slip.daily(slip.days, rupees(slip.salary)) : rate(slip)) : null,
    was && rate(was) !== rate(slip) ? t.was(rate(was)) : null,
    raisedOn ? r.newSalary(shortDate(raisedOn)) : null,
  ].filter(Boolean);
  return notes.length ? <Small>{notes.join(", ")}</Small> : null;
}

/** Unpaid days as attendance has them, or days worked for somebody paid by the day. */
function DaysNumber({ row: { slip, draft } }: { row: RunRow }) {
  if (!slip?.detail) return <span className="text-faint">{c.nothing}</span>;
  const daily = slip.payKind === "daily";
  const days = daily ? (slip.detail.worked ?? slip.days) : slip.detail.unpaid;
  return (
    <span className={cn("tabular-nums", days || daily ? "font-semibold" : "text-faint", draft?.unmarked.length && "text-foreground")}>
      {dayCount(days)}
      {daily ? <Small className="text-[11px]">{r.worked}</Small> : null}
    </span>
  );
}

function DaysNote({ row: { slip, draft, staffId }, info }: { row: RunRow; info: RowInfo }) {
  const was = info.before(staffId);
  const other = slip?.payKind === "daily" && was?.payKind === "daily" && was.days !== slip.days ? t.was(dayCount(was.days)) : null;
  return (
    <>
      {other ? <Small className="text-[11px]">{other}</Small> : null}
      {draft?.unmarked.length && !info.countUnmarked ? <Small className="text-[11px] text-caution">{r.status.unmarked(draft.unmarked.length)}</Small> : null}
    </>
  );
}
