import type { PayrollDraft, PayrollDraftPerson, PayrollLine, SalaryHistoryRow, SalarySlipRow } from "@repo/contracts";
import { payrollAnswers, salarySlips, type SlipDetail } from "@repo/db/schema";
import { and, eq, inArray } from "drizzle-orm";

import { datesBetween, dayShift } from "./calendar-tools";
import { todayInIst } from "./enrollment-status";
import { fromCents, toCents } from "./fees-maths";
import { checkPay } from "./payroll-check";
import { fullPay, payDay, unusedLeave, type FullPay, type FullResult, type Line, type PayDay } from "./payroll-full-maths";
import { dateIn, daysHere, inForce, monthEnd, monthStart, rs, spreadAcross, takeBack, type PayMonth } from "./payroll-maths";
import type { NewSlip } from "./payroll-slips";
import { asMaths, linesOf, liveSlip, openAdvances, peopleOf, salariesOf, type AdvanceFact, type Branch, type PersonFact, type Reader, type Settings, type Standing } from "./payroll-store";
import { leaveYearOf, type DayState } from "./staff-attendance-maths";
import { asPaidHere, stillPaidHere, suspendedOn } from "./staff-breaks";
import { attendanceSettings, openBook, type Book } from "./staff-attendance-store";

/**
 * A MONTH BEFORE IT IS FINAL (ADR-091). Nothing here is stored or written: the
 * draft is worked out from salaries, attendance, leave, advances and what the
 * office typed, so it follows all of them by itself (P2). Finalising saves
 * exactly what this returns.
 */

type Answer = typeof payrollAnswers.$inferSelect;
export type Draft = { people: DraftPerson[]; fromAttendance: boolean };
export type DraftPerson = {
  person: PersonFact;
  result: FullResult;
  answer: Answer | null;
  lines: PayrollLine[];
  /** Working days nobody marked, counted as worked for now (P3). */
  unmarked: string[];
  advanceOwed: bigint;
  /** What the days are on record as, and leave paid out, for the second sum. */
  attendance: ReadonlyMap<string, DayState> | null;
  payOutDays: number;
  /** The second sum came to something else, so nobody can finalise this yet (ADR-112). */
  mismatch: { net: string | null } | null;
  /** Set when the pay can be worked out, even when deductions are more than it. */
  pay: { figures: FullPay; advances: { advance: AdvanceFact; amount: bigint }[]; advance: bigint; net: bigint; detail: SlipDetail } | null;
};

const money = ({ label, note, amount }: Line) => ({ label, note, amount: fromCents(amount) });
/** Staff attendance for the month, or null when this branch types its unpaid days (P12). */
export async function attendanceFor(tx: Reader, b: Branch, settings: Settings, month: PayMonth, staffIds: readonly string[]): Promise<Book | null> {
  if (settings.unpaidFrom === "typed" || !staffIds.length) return null;
  const attendance = await attendanceSettings(tx, b);
  if (!attendance || attendance.startsOn > monthEnd(month)) return null;
  return openBook(tx, b, "", { from: monthStart(month), to: monthEnd(month), staffIds, movedToo: true });
}

/** People who could be paid by this branch for a month and have no slip for it anywhere (P11). */
export async function withoutSlip(tx: Reader, b: Branch, month: PayMonth, userId: string): Promise<PersonFact[]> {
  const moved = await stillPaidHere(tx, b, month);
  const people = await peopleOf(tx, b, userId, moved);
  if (!people.length) return [];
  const has = await tx
    .select({ staffId: salarySlips.staffId })
    .from(salarySlips)
    .where(and(eq(salarySlips.organizationId, b.organizationId), liveSlip, eq(salarySlips.month, month), inArray(salarySlips.staffId, people.map((p) => p.staffId))));
  const done = new Set(has.map((r) => r.staffId));
  return people.filter((p) => !done.has(p.staffId));
}

/** Work out a month for these people. Anyone the school doesn't pay, or who wasn't here then, is left out. */
export async function draftFor(
  tx: Reader,
  b: Branch,
  settings: Settings,
  month: PayMonth,
  staffed: readonly PersonFact[],
  /** Salaries to pretend with, for showing a raise before it is saved. */
  pretend?: ReadonlyMap<string, SalaryHistoryRow[]>,
): Promise<Draft> {
  const people = staffed.map((p) => asPaidHere(p, b, month));
  const ids = people.map((p) => p.staffId);
  if (!ids.length) return { people: [], fromAttendance: false };
  const [salaries, advances, answers, lines, book] = await Promise.all([
    salariesOf(tx, b, ids),
    openAdvances(tx, b, ids),
    tx
      .select()
      .from(payrollAnswers)
      .where(and(eq(payrollAnswers.organizationId, b.organizationId), eq(payrollAnswers.month, month), inArray(payrollAnswers.staffId, ids))),
    linesOf(tx, b, month, ids),
    attendanceFor(tx, b, settings, month, ids),
  ]);
  const rows = people.flatMap((person): DraftPerson[] => {
    const answer = answers.find((a) => a.staffId === person.staffId) ?? null;
    const mine = lines.filter((l) => l.staffId === person.staffId);
    const saved = (salaries.get(person.staffId) ?? []).map(asMaths);
    const salary = pretend?.get(person.staffId)?.map(asMaths) ?? saved;
    const kindIn = (rows: typeof saved) => inForce(rows, month).at(-1)?.payKind;
    const days = daysOf(book, person, month, kindIn(salary) === "daily");
    // Saving a different kind of pay forgets the days typed for the old one (forgetDays), so the preview does too.
    const typed = kindIn(salary) === kindIn(saved) ? answer?.typedDays : null;
    const payOut = leavePaidOut(book, settings, person, month);
    const result = fullPay({
      month,
      joinedOn: person.joinedOn,
      leftOn: person.leftOn,
      away: person.away,
      salaries: salary,
      basis: settings.dayBasis,
      days,
      typedDays: days === null && typed != null ? Number(typed) : null,
      suspended: person.suspensions,
      suspendedPay: answer?.suspendedPay ?? null,
      lines: mine.map((l) => ({ kind: l.kind, label: l.label, note: l.note, amount: toCents(l.amount) })),
      payOut,
    });
    if (result.state === "not_employed" || result.state === "not_paid") return [];
    const unmarked = (days ?? []).filter((d) => d.unmarked).map((d) => d.date);
    const owing = advances.get(person.staffId) ?? [];
    const pay = result.state === "ready" ? withAdvance(result.pay, owing, person, month, answer) : null;
    const record = days === null ? undefined : book?.of(person.staffId);
    const attendance = record ? new Map(datesBetween(monthStart(month), monthEnd(month)).map((d) => [d, record.state(d)])) : null;
    return [{ person, result, answer, lines: mine, unmarked, advanceOwed: owing.reduce((n, a) => n + toCents(a.owed), 0n), attendance, payOutDays: payOut?.days ?? 0, mismatch: null, pay }];
  });
  return { people: rows, fromAttendance: book !== null };
}

/** The same draft with every pay worked out a second time. Whatever is about to become a slip goes through here. */
export async function checked(tx: Reader, b: Branch, settings: Settings, month: PayMonth, draft: Draft): Promise<Draft> {
  const found = await checkPay(
    tx,
    b,
    month,
    settings.dayBasis,
    draft.people.flatMap((d) =>
      d.pay && d.pay.figures.short === 0n
        ? [{ staffId: d.person.staffId, ...d.pay.figures, advance: d.pay.advance, net: d.pay.net, detail: d.pay.detail, attendance: d.attendance, payOutDays: d.payOutDays }]
        : [],
    ),
  );
  if (!found.size) return draft;
  return { ...draft, people: draft.people.map((d) => ({ ...d, mismatch: found.get(d.person.staffId) ?? null })) };
}

function daysOf(book: Book | null, person: PersonFact, month: PayMonth, daily: boolean): PayDay[] | null {
  const days = book?.of(person.staffId);
  if (!book || !days) return null;
  const here = new Set(daysHere({ ...person, month }).map((d) => dateIn(month, d)));
  const [first] = here;
  // Somebody paid by the day needs every day on record. Others are only cut for days that are.
  if (daily && first && first < book.settings.startsOn) return null;
  return datesBetween(monthStart(month), monthEnd(month)).map((date) => {
    const day = payDay(date, days.state(date));
    if (day.code === "-" && here.has(date)) return { ...day, code: "N" };
    // A suspended person isn't on the marking list (A14).
    return suspendedOn(person, date) ? { ...day, unmarked: false } : day;
  });
}

function leavePaidOut(book: Book | null, settings: Settings, person: PersonFact, month: PayMonth) {
  const typeId = settings.unusedLeaveTypeId;
  const type = book?.allTypes.find((t) => t.id === typeId);
  const days = book?.of(person.staffId);
  if (!type || !days || !person.leftOn?.startsWith(month)) return null;
  const year = leaveYearOf(person.leftOn);
  const own = days.person.balances.find((x) => x.typeId === type.id && x.year === year)?.allowance;
  const perYear = own ?? type.daysPerYear;
  if (perYear === null) return null;
  // Their own figure is already for the part of the year they were here.
  if (own != null) return { name: type.name, days: unusedLeave(perYear, days.balance(type.id, year).used, null, person.leftOn) };
  // Somebody who left before was paid out then, so this time counts from the day they came back.
  const back = person.away.map((s) => dayShift(s.to!, 1)).filter((d) => leaveYearOf(d) === year).at(-1);
  if (!back) return { name: type.name, days: unusedLeave(perYear, days.balance(type.id, year).used, person.joinedOn, person.leftOn) };
  const taken = datesBetween(back, person.leftOn).reduce((n, date) => {
    const s = days.state(date);
    return s.typeId === type.id ? n + (s.paid ?? 0) : n;
  }, 0);
  return { name: type.name, days: unusedLeave(perYear, taken, back, person.leftOn) };
}

function withAdvance(figures: FullPay, advances: readonly AdvanceFact[], person: PersonFact, month: PayMonth, answer: Answer | null) {
  const owed = advances.reduce((n, a) => n + toCents(a.owed), 0n);
  const lastMonth = person.leftOn !== null && person.leftOn.slice(0, 7) <= month;
  const least = (a: bigint, c: bigint) => (a < c ? a : c);
  const plans = advances.map((a) => ({ id: a.id, owed: toCents(a.owed), monthly: toCents(a.monthly), takeBackFrom: a.takeBackFrom }));
  const parts =
    answer?.advance != null
      ? (spreadAcross(plans, least(least(toCents(answer.advance), owed), figures.beforeAdvance)) ?? [])
      : takeBack(plans, month, figures.beforeAdvance, lastMonth);
  const taken = parts.map((p) => ({ advance: advances.find((a) => a.id === p.id)!, amount: p.amount }));
  const advance = taken.reduce((n, p) => n + p.amount, 0n);
  const wanted = answer?.advance != null ? least(toCents(answer.advance), owed) : takeBack(plans, month, owed, lastMonth).reduce((n, p) => n + p.amount, 0n);
  const left = owed - advance;
  const deductions = [...figures.deductions];
  if (advance > 0n || wanted > 0n || answer?.advance != null) {
    const note = left > 0n ? `${rs(left)} still owed after this${advance < wanted ? ", pay ran out" : ""}` : "All of it is back now";
    if (owed > 0n) deductions.push({ label: "Advance taken back", note, amount: advance });
  }
  const detail: SlipDetail = {
    full: fromCents(figures.full),
    employed: fromCents(figures.employed),
    earnings: figures.earnings.map(money),
    deductions: deductions.map(money),
    worked: figures.worked,
    paidLeave: figures.paidLeave,
    late: figures.late,
    unpaid: figures.unpaid,
    notEmployed: figures.notEmployed,
    strip: figures.strip,
  };
  return { figures, advances: taken, advance, net: figures.beforeAdvance - advance, detail };
}

/** A draft as a slip, so every screen shows a draft and a finalised month the same way. */
export function draftSlip(d: DraftPerson, month: PayMonth): Omit<SalarySlipRow, "id"> | null {
  if (!d.pay) return null;
  const { figures: f, advance, net, detail } = d.pay;
  return {
    staffId: d.person.staffId,
    month,
    payKind: f.payKind,
    salary: fromCents(f.salary),
    days: f.days,
    daysInMonth: f.daysInMonth,
    earned: fromCents(f.earned),
    pf: fromCents(f.pf),
    esi: fromCents(f.esi),
    professionalTax: fromCents(f.professionalTax),
    tds: fromCents(f.tds),
    advance: fromCents(advance),
    change: fromCents(f.change),
    changeReason: f.changeReason,
    net: fromCents(net),
    paid: "0.00",
    left: fromCents(net),
    held: Boolean(d.answer?.heldReason),
    heldReason: d.answer?.heldReason ?? null,
    detail,
  };
}

const problemOf = (d: DraftPerson): PayrollDraftPerson["problem"] => {
  const { state } = d.result;
  if (state === "no_salary" || state === "needs_days" || state === "suspended") return state;
  if (d.mismatch) return "mismatch";
  return d.pay && d.pay.figures.short > 0n ? "short" : null;
};

/** Slips can be made for these: worked out, twice the same, and the deductions fit in the pay. */
export const readyOf = (people: readonly DraftPerson[]) => people.flatMap((d) => (d.pay && d.pay.figures.short === 0n && !d.mismatch ? [{ ...d, pay: d.pay }] : []));

export function toNewSlip(d: DraftPerson & { pay: NonNullable<DraftPerson["pay"]> }, held: string | null): NewSlip {
  const { figures, advances, net, detail } = d.pay;
  return { person: d.person, figures, advances, change: figures.change, changeReason: figures.changeReason, net, held, detail };
}

export function draftView(settings: Settings, at: Standing, month: PayMonth, { people, fromAttendance }: Draft): PayrollDraft {
  const days = new Map<string, string[]>();
  for (const d of people) for (const date of d.unmarked) days.set(date, [...(days.get(date) ?? []), d.person.staffId]);
  const unmarked = [...days].sort(([x], [y]) => x.localeCompare(y)).map(([date, staffIds]) => ({ date, staffIds }));
  const countUnmarked = settings.countUnmarkedIn === month;
  const going = readyOf(people).filter((d) => !d.answer?.heldReason);
  return {
    month,
    opensOn: monthEnd(month),
    open: month === at.open ? at.canFinalise : monthEnd(month) <= todayInIst(),
    // Attendance not started here reads as typed, whatever the setting says.
    unpaidFrom: fromAttendance ? "attendance" : "typed",
    countUnmarked,
    unmarked,
    people: people.map((d): PayrollDraftPerson => {
      const waitingDays = d.result.state === "needs_days" ? d.result : null;
      return {
        staffId: d.person.staffId,
        problem: problemOf(d),
        slip: draftSlip(d, month),
        short: d.pay && d.pay.figures.short > 0n ? fromCents(d.pay.figures.short) : null,
        second: d.mismatch?.net ?? null,
        rate: waitingDays ? fromCents(waitingDays.rate) : d.pay?.figures.payKind === "daily" ? fromCents(d.pay.figures.salary) : null,
        maxDays: waitingDays?.maxDays ?? (d.pay ? d.pay.figures.daysInMonth - d.pay.figures.notEmployed : null),
        unmarked: d.unmarked,
        heldReason: d.answer?.heldReason ?? null,
        typedDays: d.answer?.typedDays == null ? null : Number(d.answer.typedDays),
        suspendedPay: d.answer?.suspendedPay ?? null,
        advanceTyped: d.answer?.advance ?? null,
        advanceOwed: fromCents(d.advanceOwed),
        lines: d.lines,
      };
    }),
    toFix: (countUnmarked ? 0 : unmarked.length) + people.filter((d) => !d.answer?.heldReason && problemOf(d)).length,
    ready: going.length,
    net: fromCents(going.reduce((n, d) => n + d.pay.net, 0n)),
  };
}

/** The open month's draft, for everyone still without a slip in it. */
export async function openDraft(tx: Reader, b: Branch, settings: Settings, at: Standing, userId: string) {
  const draft = await checked(tx, b, settings, at.open, await draftFor(tx, b, settings, at.open, await withoutSlip(tx, b, at.open, userId)));
  return { people: draft.people, view: draftView(settings, at, at.open, draft) };
}
