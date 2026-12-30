import type { DataScope } from "@repo/authz";
import type {
  PayrollEntryKind,
  PayrollLine,
  PayrollPerson,
  PayrollWay,
  SalaryDue,
  SalaryHistoryRow,
  SalarySlipRow,
  StaffAdvanceRow,
} from "@repo/contracts";
import { db } from "@repo/db";
import {
  payrollLedgerEntries,
  payrollLines,
  payrollMonths,
  payrollSettings,
  payrollWays,
  salaryOpeningDues,
  salarySlips,
  staff,
  staffAdvanceReturns,
  staffAdvances,
  staffBreaks,
  staffLeaveTypes,
  staffSalaries,
  user,
} from "@repo/db/schema";
import { and, asc, desc, eq, inArray, isNull, or, sql, type AnyColumn, type SQL } from "drizzle-orm";

import { todayInIst } from "./enrollment-status";
import { fromCents, toCents } from "./fees-maths";
import { lengthOf, monthEnd, payFor, rs, shiftMonth, takeBack, type PayFigures, type PayMonth, type PayResult, type SalaryRow } from "./payroll-maths";
import { assertBooks } from "./payroll-books-check";
import { refuse } from "./service-error";
import { asPaidHere, breaksOf, type Breaks } from "./staff-breaks";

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
    const done = await work(tx);
    await assertBooks(tx, branch);
    return done;
  });
}

export const inBranch = (table: { organizationId: AnyColumn; schoolId: AnyColumn }, b: Branch): SQL =>
  and(eq(table.organizationId, b.organizationId), eq(table.schoolId, b.schoolId))!;

export { rs };

/** Said when a pay came out differently the second time (ADR-112). */
export const twoSums = (name: string, month: string) =>
  `${name}'s pay for ${month} was worked out twice and the two amounts differ, so nothing was saved for them. Contact mskool support.`;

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

export type PersonFact = PayrollPerson & { schoolId: string } & Breaks;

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
  breaks: Breaks,
): PersonFact {
  return {
    ...breaks,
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
  const breaks = await breaksOf(tx, b.organizationId, rows);
  return rows.map((r) => toPerson(r, userId, breaks.get(r.staffId)!));
}

/** One person this branch may act on: on its staff, moved from it, or already in its payroll. */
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
          inArray(staff.id, tx.select({ id: staffBreaks.staffId }).from(staffBreaks).where(and(inBranch(staffBreaks, b), eq(staffBreaks.kind, "moved")))),
        ),
      ),
    );
  if (!row) throw refuse("NOT_FOUND", "Staff member not found.");
  return toPerson(row, userId, (await breaksOf(tx, b.organizationId, [row])).get(row.staffId)!);
}

/** Rule W4: nobody changes their own pay, except the org admin. */
export function assertNotOwn(person: { isMe: boolean }, actor: PayActor) {
  if (person.isMe && !actor.isOrgAdmin) {
    throw refuse("CONFLICT", "You can't change your own pay. Ask the org admin.");
  }
}

export async function settingsOf(tx: Reader, b: Branch) {
  const [row] = await tx.select().from(payrollSettings).where(inBranch(payrollSettings, b));
  return row ?? null;
}
export type Settings = NonNullable<Awaited<ReturnType<typeof settingsOf>>>;

export async function requireSettings(tx: Reader, b: Branch) {
  const settings = await settingsOf(tx, b);
  if (!settings) throw refuse("CONFLICT", "Payroll isn't set up in this branch yet.");
  return settings;
}

/** Months in the books, oldest first. A reopened one is out of them until it is finalised again. */
export async function addedMonths(tx: Reader, b: Branch) {
  return tx
    .select({ month: payrollMonths.month, addedAt: payrollMonths.addedAt, addedBy: payrollMonths.addedBy, way: payrollMonths.way, by: user.name })
    .from(payrollMonths)
    .leftJoin(user, eq(user.id, payrollMonths.addedBy))
    .where(and(inBranch(payrollMonths, b), isNull(payrollMonths.reopenedAt)))
    .orderBy(asc(payrollMonths.month));
}

type WayRow = { fromMonth: string; way: PayrollWay };
/** The changes of way, oldest first. */
export async function waysOf(tx: Reader, b: Branch): Promise<WayRow[]> {
  return tx
    .select({ fromMonth: payrollWays.fromMonth, way: payrollWays.way })
    .from(payrollWays)
    .where(inBranch(payrollWays, b))
    .orderBy(asc(payrollWays.fromMonth));
}
export const wayOn = (ways: readonly WayRow[], month: PayMonth): PayrollWay => ways.filter((w) => w.fromMonth <= month).at(-1)?.way ?? "track";

/**
 * Where the books stand. The open month is the one after the newest added. A
 * full month becomes the current one on its last day, when it can be
 * finalised, and what is unpaid from before it is then salary due (D1).
 */
export async function standing(tx: Reader, b: Branch, settings: Settings) {
  const [months, ways] = await Promise.all([addedMonths(tx, b), waysOf(tx, b)]);
  const latest = months.at(-1) ?? null;
  const open = latest ? shiftMonth(latest.month, 1) : settings.firstMonth;
  const way = wayOn(ways, open);
  const today = todayInIst();
  const canFinalise = way === "full" && monthEnd(open) <= today;
  return {
    months,
    ways,
    latest,
    open,
    way,
    canFinalise,
    current: canFinalise ? open : (latest?.month ?? (way === "full" ? open : null)),
  };
}
export type Standing = Awaited<ReturnType<typeof standing>>;

/** T11: a new way counts from a month that hasn't started, or from the first one while nothing is added yet. */
export function wayChangesFrom(settings: Settings, at: Standing): PayMonth {
  if (!at.latest) return settings.firstMonth;
  const next = shiftMonth(todayInIst().slice(0, 7), 1);
  return at.open > next ? at.open : next;
}

/** Leave with a number of days a year, which is what can be paid out (S11). */
export async function payOutTypes(tx: Reader, b: Branch) {
  return tx
    .select({ id: staffLeaveTypes.id, name: staffLeaveTypes.name })
    .from(staffLeaveTypes)
    .where(and(inBranch(staffLeaveTypes, b), eq(staffLeaveTypes.kind, "normal"), eq(staffLeaveTypes.everyDay, false), sql`${staffLeaveTypes.daysPerYear} is not null`, isNull(staffLeaveTypes.archivedAt)))
    .orderBy(asc(staffLeaveTypes.position), asc(staffLeaveTypes.id));
}

/**
 * Is this a press that was already saved? The reply can be lost after the save
 * went through, and then the same press comes again with the same id. A
 * different figure under that id is not the same press: they are told what is
 * on record instead of being left to think the new one went in.
 */
export function savedBefore(row: { schoolId: string; amount: string } | undefined, b: Branch, amount: bigint): boolean {
  if (!row) return false;
  if (row.schoolId !== b.schoolId) throw refuse("CONFLICT", "This belongs to another branch.");
  if (toCents(row.amount) !== amount) {
    const was = toCents(row.amount);
    throw refuse("CONFLICT", `This was already saved as ${rs(was < 0n ? -was : was)}. Close it and look at the page before adding more.`);
  }
  return true;
}

/** Slips that count. Reopening a month voids its slips and keeps them. */
export const liveSlip = isNull(salarySlips.voidedAt);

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
    .orderBy(asc(staffAdvances.givenOn), asc(staffAdvances.createdAt), asc(staffAdvances.id));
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
    .orderBy(asc(staffAdvanceReturns.returnedOn), asc(staffAdvanceReturns.createdAt), asc(staffAdvanceReturns.id));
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
  pay: { figures: PayFigures; advances: { advance: AdvanceFact; amount: bigint }[]; advance: bigint; change: bigint; changeReason: string | null; net: bigint; over: bigint } | null;
};

export const toLine = (r: typeof payrollLines.$inferSelect): PayrollLine => ({ id: r.id, staffId: r.staffId, month: r.month, kind: r.kind, forMonth: r.forMonth, label: r.label, note: r.note, amount: r.amount });

export async function linesOf(tx: Reader, b: Branch, month: PayMonth, staffIds: readonly string[]): Promise<PayrollLine[]> {
  if (!staffIds.length) return [];
  const rows = await tx
    .select()
    .from(payrollLines)
    .where(and(eq(payrollLines.organizationId, b.organizationId), eq(payrollLines.month, month), inArray(payrollLines.staffId, [...staffIds]), isNull(payrollLines.removedAt)))
    .orderBy(asc(payrollLines.createdAt), asc(payrollLines.id));
  return rows.map(toLine);
}

/** A month with no pay of its own, for an amount that is still to be paid in it. */
const NOTHING = (month: PayMonth): PayFigures => ({ payKind: "monthly", salary: 0n, days: 0, daysInMonth: lengthOf(month), earned: 0n, pf: 0n, esi: 0n, professionalTax: 0n, tds: 0n, beforeAdvance: 0n });

/**
 * A tracked month's pay. An amount can be waiting for it from full payroll: the
 * person moved here from a branch that runs it, or this branch stopped. It is
 * added to the pay; `over` is the part of a cut that is more than the pay.
 */

export async function quotesFor(tx: Reader, b: Branch, month: PayMonth, staffed: readonly PersonFact[], daysWorked?: number): Promise<Quote[]> {
  const people = staffed.map((p) => asPaidHere(p, b, month));
  const ids = people.map((p) => p.staffId);
  const salaries = await salariesOf(tx, b, ids);
  const advances = await openAdvances(tx, b, ids);
  const lines = await linesOf(tx, b, month, ids);
  return people.map((person) => {
    const result = payFor({
      month,
      joinedOn: person.joinedOn,
      leftOn: person.leftOn,
      away: person.away,
      salaries: (salaries.get(person.staffId) ?? []).map(asMaths),
      daysWorked,
    });
    const waiting = lines.filter((l) => l.staffId === person.staffId);
    const sum = waiting.reduce((n, l) => n + toCents(l.amount), 0n);
    const only = sum > 0n && (result.state === "not_employed" || result.state === "not_paid");
    if (result.state !== "ready" && !only) return { person, result, pay: null };
    const figures = result.state === "ready" ? result.figures : NOTHING(month);
    const change = -sum > figures.beforeAdvance ? -figures.beforeAdvance : sum;
    const changeReason = change ? waiting.map((l) => l.label).join(", ").slice(0, 255) : null;
    const mine = advances.get(person.staffId) ?? [];
    const parts = takeBack(
      mine.map((a) => ({ id: a.id, owed: toCents(a.owed), monthly: toCents(a.monthly), takeBackFrom: a.takeBackFrom })),
      month,
      figures.beforeAdvance + change,
      person.leftOn !== null && person.leftOn.slice(0, 7) <= month,
    ).map((x) => ({ advance: mine.find((a) => a.id === x.id)!, amount: x.amount }));
    const advance = parts.reduce((n, x) => n + x.amount, 0n);
    return { person, result: { state: "ready", figures }, pay: { figures, advances: parts, advance, change, changeReason, net: figures.beforeAdvance + change - advance, over: change - sum } };
  });
}

// ---------------------------------------------------------------------------
// Slips and dues
// ---------------------------------------------------------------------------

export function toSlip(r: SlipColumns): SalarySlipRow {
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
    detail: r.detail,
  };
}

type SlipColumns = Omit<typeof salarySlips.$inferSelect, "organizationId" | "schoolId" | "createdBy" | "createdAt" | "updatedAt" | "voidedAt">;

/** Everything unpaid from months before `latest`, and from before mskool. Oldest first. */
export async function duesOf(tx: Reader, b: Branch, latest: string | null, staffId?: string): Promise<SalaryDue[]> {
  const openingRows = tx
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
  const slipRows = latest
    ? tx
        .select()
        .from(salarySlips)
        .where(
          and(
            inBranch(salarySlips, b),
            liveSlip,
            sql`${salarySlips.month} < ${latest}`,
            sql`${salarySlips.paid} < ${salarySlips.net}`,
            staffId ? eq(salarySlips.staffId, staffId) : undefined,
          ),
        )
        .orderBy(asc(salarySlips.month), asc(salarySlips.id))
    : [];
  const [opening, slips] = await Promise.all([openingRows, slipRows]);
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
