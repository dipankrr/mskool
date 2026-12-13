import type { DataScope } from "@repo/authz";
import type {
  PayrollEntryKind,
  PayrollPerson,
  SalaryDue,
  SalaryHistoryRow,
  SalarySlipRow,
  StaffAdvanceRow,
} from "@repo/contracts";
import { db } from "@repo/db";
import {
  payrollLedgerEntries,
  payrollMonths,
  payrollSettings,
  salaryOpeningDues,
  salarySlips,
  staff,
  staffAdvanceReturns,
  staffAdvances,
  staffSalaries,
  user,
} from "@repo/db/schema";
import { and, asc, desc, eq, inArray, isNull, or, sql, type AnyColumn, type SQL } from "drizzle-orm";

import { todayInIst } from "./enrollment-status";
import { fromCents, toCents } from "./fees-maths";
import { monthEnd, payFor, takeBack, type PayFigures, type PayMonth, type PayResult, type SalaryRow } from "./payroll-maths";
import { refuse } from "./service-error";

/**
 * What the payroll services share (ADR-088): the branch a call is about, the
 * one write lock, the facts pay is worked out from, and the ledger writer.
 */

export type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
export type Reader = typeof db | Tx;

/** Who is pressing the button. Only the org admin may change their own pay (rule W4). */
export type PayActor = { userId: string; isOrgAdmin: boolean };
export type Branch = { organizationId: string; schoolId: string };

/**
 * Payroll is about a whole branch. A class or section scope passes the gate for
 * someone whose role only covers that class, so it must not open the branch's
 * salaries: it is refused here rather than widened like the staff list is.
 */
export function branchOf(scope: DataScope): Branch {
  if (!scope.schoolId || scope.classId || scope.sectionId) {
    throw refuse("NOT_FOUND", "Pick a branch to see its payroll.");
  }
  return { organizationId: scope.organizationId, schoolId: scope.schoolId };
}

/**
 * Every payroll write in a branch runs one at a time. Payroll is written by a
 * couple of people a few days a month, so a queue costs nothing, and it rules
 * out paying a slip while somebody else is changing its amount.
 */
export async function locked<T>(branch: Branch, work: (tx: Tx) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('payroll'), hashtext(${branch.schoolId}))`);
    return work(tx);
  });
}

export const inBranch = (table: { organizationId: AnyColumn; schoolId: AnyColumn }, b: Branch): SQL =>
  and(eq(table.organizationId, b.organizationId), eq(table.schoolId, b.schoolId))!;

/** "27000.00" → "₹27,000". Only for the sentences the server writes. */
export function rs(amount: string | bigint): string {
  const cents = typeof amount === "bigint" ? amount : toCents(amount);
  const digits = ((cents < 0n ? -cents : cents) / 100n).toString();
  const rest = digits.slice(0, -3);
  return `${cents < 0n ? "-" : ""}₹${rest ? `${rest.replace(/\B(?=(\d{2})+(?!\d))/g, ",")},` : ""}${digits.slice(-3)}`;
}

const PERSON = {
  staffId: staff.id,
  schoolId: staff.schoolId,
  userId: staff.userId,
  firstName: staff.firstName,
  middleName: staff.middleName,
  lastName: staff.lastName,
  employeeCode: staff.employeeCode,
  designation: staff.designation,
  teaching: staff.teachesClasses,
  joinedOn: staff.dateOfJoining,
  leftOn: staff.dateOfLeaving,
  status: staff.status,
} as const;

export type PersonFact = PayrollPerson & { schoolId: string };

function toPerson(
  row: {
    staffId: string;
    schoolId: string;
    userId: string | null;
    firstName: string;
    middleName: string | null;
    lastName: string;
    employeeCode: string;
    designation: string | null;
    teaching: boolean;
    joinedOn: string | null;
    leftOn: string | null;
    status: string;
  },
  userId: string,
): PersonFact {
  return {
    staffId: row.staffId,
    schoolId: row.schoolId,
    name: [row.firstName, row.middleName, row.lastName].filter(Boolean).join(" "),
    employeeCode: row.employeeCode,
    designation: row.designation,
    teaching: row.teaching,
    joinedOn: row.joinedOn,
    leftOn: row.leftOn,
    suspended: row.status === "suspended",
    isMe: row.userId !== null && row.userId === userId,
  };
}

/** The branch's own staff, plus anyone else named in `also` (someone who moved branch). */
export async function peopleOf(tx: Reader, b: Branch, userId: string, also: readonly string[] = []): Promise<PersonFact[]> {
  const here = eq(staff.schoolId, b.schoolId);
  const rows = await tx
    .select(PERSON)
    .from(staff)
    .where(and(eq(staff.organizationId, b.organizationId), also.length ? or(here, inArray(staff.id, [...new Set(also)])) : here))
    .orderBy(asc(staff.firstName), asc(staff.lastName), asc(staff.id));
  return rows.map((r) => toPerson(r, userId));
}

/** One person this branch may act on: on its staff, or already in its payroll. */
export async function personIn(tx: Reader, b: Branch, staffId: string, userId: string): Promise<PersonFact> {
  const [row] = await tx
    .select(PERSON)
    .from(staff)
    .where(
      and(
        eq(staff.id, staffId),
        eq(staff.organizationId, b.organizationId),
        or(
          eq(staff.schoolId, b.schoolId),
          inArray(
            staff.id,
            tx.select({ id: payrollLedgerEntries.staffId }).from(payrollLedgerEntries).where(inBranch(payrollLedgerEntries, b)),
          ),
        ),
      ),
    );
  if (!row) throw refuse("NOT_FOUND", "Staff member not found.");
  return toPerson(row, userId);
}

/** Rule W4: nobody changes their own pay, except the org admin. */
export function assertNotOwn(person: { isMe: boolean }, actor: PayActor) {
  if (person.isMe && !actor.isOrgAdmin) {
    throw refuse("CONFLICT", "You can't change your own pay. Ask the org admin.");
  }
}

export async function settingsOf(tx: Reader, b: Branch) {
  const [row] = await tx
    .select({ firstMonth: payrollSettings.firstMonth, dueDay: payrollSettings.dueDay })
    .from(payrollSettings)
    .where(inBranch(payrollSettings, b));
  return row ?? null;
}

export async function requireSettings(tx: Reader, b: Branch) {
  const settings = await settingsOf(tx, b);
  if (!settings) throw refuse("CONFLICT", "Payroll isn't set up in this branch yet.");
  return settings;
}

export async function addedMonths(tx: Reader, b: Branch) {
  return tx
    .select({ month: payrollMonths.month, addedAt: payrollMonths.addedAt, addedBy: payrollMonths.addedBy })
    .from(payrollMonths)
    .where(inBranch(payrollMonths, b))
    .orderBy(asc(payrollMonths.month));
}

// ---------------------------------------------------------------------------
// Salaries
// ---------------------------------------------------------------------------

/** Live salary rows, newest start first. By person, not by branch: a salary moves with its owner. */
export async function salariesOf(tx: Reader, b: Branch, staffIds: readonly string[]): Promise<Map<string, SalaryHistoryRow[]>> {
  const out = new Map<string, SalaryHistoryRow[]>();
  if (!staffIds.length) return out;
  const rows = await tx
    .select({
      id: staffSalaries.id,
      staffId: staffSalaries.staffId,
      payKind: staffSalaries.payKind,
      amount: staffSalaries.amount,
      pf: staffSalaries.pf,
      esi: staffSalaries.esi,
      professionalTax: staffSalaries.professionalTax,
      tds: staffSalaries.tds,
      effectiveFrom: staffSalaries.effectiveFrom,
      note: staffSalaries.note,
      by: user.name,
    })
    .from(staffSalaries)
    .leftJoin(user, eq(user.id, staffSalaries.createdBy))
    .where(
      and(
        eq(staffSalaries.organizationId, b.organizationId),
        inArray(staffSalaries.staffId, [...staffIds]),
        isNull(staffSalaries.replacedAt),
      ),
    )
    .orderBy(desc(staffSalaries.effectiveFrom));
  for (const r of rows) {
    const mine = out.get(r.staffId);
    if (mine) mine.push(r);
    else out.set(r.staffId, [r]);
  }
  return out;
}

export const asMaths = (r: SalaryHistoryRow): SalaryRow => ({
  payKind: r.payKind,
  amount: toCents(r.amount),
  pf: toCents(r.pf),
  esi: toCents(r.esi),
  professionalTax: toCents(r.professionalTax),
  tds: toCents(r.tds),
  effectiveFrom: r.effectiveFrom,
});

/** The salary in force on a date, from rows newest first. */
export const salaryOn = (rows: readonly SalaryHistoryRow[] | undefined, date: string): SalaryHistoryRow | null =>
  rows?.find((r) => r.effectiveFrom <= date) ?? null;

// ---------------------------------------------------------------------------
// Advances
// ---------------------------------------------------------------------------

export type AdvanceFact = StaffAdvanceRow & { schoolId: string };

/** Advances with what came back so far, oldest first. `owed` is zero once closed. */
export async function advancesWhere(tx: Reader, b: Branch, where: SQL): Promise<AdvanceFact[]> {
  const rows = await tx
    .select()
    .from(staffAdvances)
    .where(and(eq(staffAdvances.organizationId, b.organizationId), where))
    .orderBy(asc(staffAdvances.givenOn), asc(staffAdvances.id));
  if (!rows.length) return [];
  const returns = await tx
    .select({
      id: staffAdvanceReturns.id,
      advanceId: staffAdvanceReturns.advanceId,
      amount: staffAdvanceReturns.amount,
      returnedOn: staffAdvanceReturns.returnedOn,
      note: staffAdvanceReturns.note,
      month: salarySlips.month,
    })
    .from(staffAdvanceReturns)
    .leftJoin(salarySlips, eq(salarySlips.id, staffAdvanceReturns.slipId))
    .where(inArray(staffAdvanceReturns.advanceId, rows.map((r) => r.id)))
    .orderBy(asc(staffAdvanceReturns.returnedOn), asc(staffAdvanceReturns.id));
  return rows.map((r) => {
    const mine = returns.filter((x) => x.advanceId === r.id && toCents(x.amount) > 0n);
    const back = mine.reduce((n, x) => n + toCents(x.amount), 0n);
    return {
      id: r.id,
      schoolId: r.schoolId,
      staffId: r.staffId,
      amount: r.amount,
      givenOn: r.givenOn,
      monthly: r.monthly,
      takeBackFrom: r.takeBackFrom,
      reason: r.reason,
      beforeMskool: r.beforeMskool,
      owed: r.closedAt ? "0.00" : fromCents(toCents(r.amount) - back),
      returns: mine.map(({ id, amount, month, returnedOn, note }) => ({ id, amount, month, returnedOn, note })),
      closedReason: r.closedAt ? (r.closedReason ?? "") : null,
    };
  });
}

/** Advances still out, for working out pay. They follow the person across branches. */
export async function openAdvances(tx: Reader, b: Branch, staffIds: readonly string[]): Promise<Map<string, AdvanceFact[]>> {
  const out = new Map<string, AdvanceFact[]>();
  if (!staffIds.length) return out;
  const rows = await advancesWhere(tx, b, and(inArray(staffAdvances.staffId, [...staffIds]), isNull(staffAdvances.closedAt))!);
  for (const r of rows) if (toCents(r.owed) > 0n) out.set(r.staffId, [...(out.get(r.staffId) ?? []), r]);
  return out;
}

// ---------------------------------------------------------------------------
// Working out one person's month
// ---------------------------------------------------------------------------

export type Quote = {
  person: PersonFact;
  result: PayResult;
  /** Set when the pay can be worked out. */
  pay: { figures: PayFigures; advances: { advance: AdvanceFact; amount: bigint }[]; advance: bigint; net: bigint } | null;
};

export async function quotesFor(tx: Reader, b: Branch, month: PayMonth, people: readonly PersonFact[], daysWorked?: number): Promise<Quote[]> {
  const ids = people.map((p) => p.staffId);
  const salaries = await salariesOf(tx, b, ids);
  const advances = await openAdvances(tx, b, ids);
  return people.map((person) => {
    const result = payFor({
      month,
      joinedOn: person.joinedOn,
      leftOn: person.leftOn,
      salaries: (salaries.get(person.staffId) ?? []).map(asMaths),
      daysWorked,
    });
    if (result.state !== "ready") return { person, result, pay: null };
    const mine = advances.get(person.staffId) ?? [];
    const parts = takeBack(
      mine.map((a) => ({ id: a.id, owed: toCents(a.owed), monthly: toCents(a.monthly), takeBackFrom: a.takeBackFrom })),
      month,
      result.figures.beforeAdvance,
      person.leftOn !== null && person.leftOn.slice(0, 7) <= month,
    ).map((x) => ({ advance: mine.find((a) => a.id === x.id)!, amount: x.amount }));
    const advance = parts.reduce((n, x) => n + x.amount, 0n);
    return { person, result, pay: { figures: result.figures, advances: parts, advance, net: result.figures.beforeAdvance - advance } };
  });
}

// ---------------------------------------------------------------------------
// Slips and dues
// ---------------------------------------------------------------------------

export function toSlip(r: typeof salarySlips.$inferSelect): SalarySlipRow {
  return {
    id: r.id,
    staffId: r.staffId,
    month: r.month,
    payKind: r.payKind,
    salary: r.salary,
    days: Number(r.days),
    daysInMonth: r.daysInMonth,
    earned: r.earned,
    pf: r.pf,
    esi: r.esi,
    professionalTax: r.professionalTax,
    tds: r.tds,
    advance: r.advance,
    change: r.change,
    changeReason: r.changeReason,
    net: r.net,
    paid: r.paid,
    left: fromCents(toCents(r.net) - toCents(r.paid)),
    held: r.heldAt !== null,
    heldReason: r.heldReason,
  };
}

/** Everything unpaid from months before `latest`, and from before mskool. Oldest first. */
export async function duesOf(tx: Reader, b: Branch, latest: string | null, staffId?: string): Promise<SalaryDue[]> {
  const opening = await tx
    .select()
    .from(salaryOpeningDues)
    .where(
      and(
        inBranch(salaryOpeningDues, b),
        isNull(salaryOpeningDues.closedAt),
        sql`${salaryOpeningDues.paid} < ${salaryOpeningDues.amount}`,
        staffId ? eq(salaryOpeningDues.staffId, staffId) : undefined,
      ),
    )
    .orderBy(asc(salaryOpeningDues.id));
  const slips = latest
    ? await tx
        .select()
        .from(salarySlips)
        .where(
          and(
            inBranch(salarySlips, b),
            sql`${salarySlips.month} < ${latest}`,
            sql`${salarySlips.paid} < ${salarySlips.net}`,
            staffId ? eq(salarySlips.staffId, staffId) : undefined,
          ),
        )
        .orderBy(asc(salarySlips.month), asc(salarySlips.id))
    : [];
  return [
    ...opening.map((o) => ({
      kind: "opening" as const,
      id: o.id,
      staffId: o.staffId,
      month: null,
      amount: o.amount,
      paid: o.paid,
      left: fromCents(toCents(o.amount) - toCents(o.paid)),
      held: false,
      note: o.note,
    })),
    ...slips.map((s) => ({
      kind: "month" as const,
      id: s.id,
      staffId: s.staffId,
      month: s.month,
      amount: s.net,
      paid: s.paid,
      left: fromCents(toCents(s.net) - toCents(s.paid)),
      held: s.heldAt !== null,
      note: s.heldReason,
    })),
  ];
}

// ---------------------------------------------------------------------------
// The ledger
// ---------------------------------------------------------------------------

export type LedgerLine = {
  staffId: string;
  kind: PayrollEntryKind;
  due?: bigint;
  advance?: bigint;
  month?: string | null;
  date?: string;
  note?: string | null;
  slipId?: string;
  paymentId?: string;
  advanceId?: string;
  openingDueId?: string;
  /** The branch the line belongs to, when it isn't the one being written. */
  schoolId?: string;
};

/** The only writer of `payroll_ledger_entries`. A line that moves nothing is skipped. */
export async function writeLedger(tx: Tx, b: Branch, userId: string | null, lines: readonly LedgerLine[]) {
  const rows = lines.filter((l) => l.due || l.advance);
  if (!rows.length) return;
  await tx.insert(payrollLedgerEntries).values(
    rows.map((l) => ({
      organizationId: b.organizationId,
      schoolId: l.schoolId ?? b.schoolId,
      staffId: l.staffId,
      kind: l.kind,
      dueChange: fromCents(l.due ?? 0n),
      advanceChange: fromCents(l.advance ?? 0n),
      month: l.month ?? null,
      entryDate: l.date ?? todayInIst(),
      note: l.note || null,
      slipId: l.slipId ?? null,
      paymentId: l.paymentId ?? null,
      advanceId: l.advanceId ?? null,
      openingDueId: l.openingDueId ?? null,
      createdBy: userId,
    })),
  );
}

/**
 * A month's pay is dated the last day of that month, so March's pay is in the
 * year it was earned in even though it is added on 1 April. A month added
 * early is dated the day it was added.
 */
export function payDate(month: PayMonth): string {
  const today = todayInIst();
  return monthEnd(month) < today ? monthEnd(month) : today;
}

/**
 * An advance taken out of pay moves with the month's own line. When the advance
 * was given in another branch it gets a line there instead, so that branch's
 * advances still come down to zero.
 */
export function advanceEffects(
  b: Branch,
  changes: readonly { advance: { id: string; schoolId: string; staffId: string }; amount: bigint }[],
  month: string,
  slipId: string,
  date?: string,
): { here: bigint; elsewhere: LedgerLine[] } {
  return {
    here: changes.filter((c) => c.advance.schoolId === b.schoolId).reduce((n, c) => n + c.amount, 0n),
    elsewhere: changes
      .filter((c) => c.advance.schoolId !== b.schoolId)
      .map((c) => ({
        staffId: c.advance.staffId,
        kind: "advance_taken_back" as const,
        advance: -c.amount,
        month,
        date,
        note: "Taken back by another branch",
        slipId,
        advanceId: c.advance.id,
        schoolId: c.advance.schoolId,
      })),
  };
}
