import type { SalaryHistoryRow } from "@repo/contracts";
import { payrollLines, salarySlips, staffSalaries } from "@repo/db/schema";
import { and, asc, eq, gt, gte, inArray, isNotNull, isNull } from "drizzle-orm";

import { fromCents, toCents } from "./fees-maths";
import { draftFor } from "./payroll-draft";
import { arrearsFor } from "./payroll-full-maths";
import { inForce, payFor, type PayMonth } from "./payroll-maths";
import { asMaths, inBranch, liveSlip, peopleOf, salariesOf, type Branch, type PersonFact, type Reader, type Settings, type Standing, type Tx } from "./payroll-store";

/**
 * ARREARS (rule S3): what a month that is already final would have paid more,
 * or less, at a salary typed after it. The slip stays as it is; the difference
 * is a line in the open month.
 */

type Slip = typeof salarySlips.$inferSelect;
type Rows = readonly SalaryHistoryRow[];
export type Arrears = { month: PayMonth; amount: bigint };

/**
 * The month is worked out both ways from its own attendance, which is locked,
 * so each absent day costs what it did at that day's salary. That only holds
 * while the month still comes to what its slip says. When a setting has moved
 * since, the difference is cut by the same share as the pay was.
 */
async function difference(tx: Reader, b: Branch, settings: Settings, person: PersonFact, slip: Slip, then: Rows, before: Rows, after: Rows): Promise<bigint> {
  const earned = toCents(slip.earned);
  if (slip.detail && slip.schoolId === b.schoolId && slip.payKind === "monthly") {
    const at = async (rows: Rows) => {
      const [draft] = (await draftFor(tx, b, settings, slip.month, [person], new Map([[person.staffId, [...rows]]]))).people;
      return draft?.pay?.figures.earned ?? null;
    };
    if ((await at(then)) === earned) {
      const [was, now] = [await at(before), await at(after)];
      if (was !== null && now !== null) return now - was;
    }
  }
  const [was, now] = [before, after].map((rows) =>
    payFor({ month: slip.month, joinedOn: person.joinedOn, leftOn: person.leftOn, away: person.away, salaries: rows.map(asMaths), daysWorked: Number(slip.days) }),
  );
  if (was?.state !== "ready" || now?.state !== "ready" || was.figures.payKind !== now.figures.payKind) return 0n;
  return arrearsFor({ earned, employed: slip.detail ? toCents(slip.detail.employed) : earned }, was.figures.earned, now.figures.earned);
}

/** Each person's salaries as they stood when a slip was made, newest start first. Rows are only ever replaced, so this is on record. */
async function salariesAt(tx: Reader, b: Branch, staffIds: readonly string[]) {
  const rows = await tx
    .select()
    .from(staffSalaries)
    .where(and(eq(staffSalaries.organizationId, b.organizationId), inArray(staffSalaries.staffId, [...staffIds])))
    .orderBy(asc(staffSalaries.createdAt), asc(staffSalaries.id));
  return (slip: Slip): SalaryHistoryRow[] => {
    const byStart = new Map<string, SalaryHistoryRow>();
    for (const r of rows) if (r.staffId === slip.staffId && r.createdAt <= slip.createdAt) byStart.set(r.effectiveFrom, { ...r, by: null });
    return [...byStart.values()].sort((x, y) => y.effectiveFrom.localeCompare(x.effectiveFrom));
  };
}

/** Held in the newest month: letting go of the hold works the whole slip out again, so it has no arrears yet. */
const reworked = (slip: Slip, at: Standing) => slip.heldAt !== null && slip.detail !== null && slip.month === at.latest?.month;

/**
 * What a new salary does to the months already final. `stuck` is a month that
 * can't be put right with a line, because the pay itself is of another kind.
 */
export async function arrearsOf(tx: Reader, b: Branch, settings: Settings, at: Standing, person: PersonFact, from: string, before: Rows, after: Rows): Promise<{ lines: Arrears[]; stuck: PayMonth | null }> {
  const slips = (
    await tx
      .select()
      .from(salarySlips)
      .where(and(eq(salarySlips.organizationId, b.organizationId), eq(salarySlips.staffId, person.staffId), liveSlip, gte(salarySlips.month, from.slice(0, 7))))
      .orderBy(asc(salarySlips.month))
  ).filter((s) => !reworked(s, at));
  if (!slips.length) return { lines: [], stuck: null };
  const kindIn = (rows: Rows, month: PayMonth) => inForce(rows.map(asMaths), month).at(-1)?.payKind;
  const stuck = slips.find((s) => kindIn(after, s.month) !== kindIn(before, s.month))?.month ?? null;
  const then = await salariesAt(tx, b, [person.staffId]);
  const lines: Arrears[] = [];
  for (const s of slips) {
    const amount = await difference(tx, b, settings, person, s, then(s), before, after);
    if (amount) lines.push({ month: s.month, amount });
  }
  return { lines, stuck };
}

export async function addArrears(tx: Tx, b: Branch, userId: string, staffId: string, open: PayMonth, lines: readonly (Arrears & { note: string })[]) {
  if (!lines.length) return;
  await tx.insert(payrollLines).values(
    lines.map((l) => ({
      ...b,
      staffId,
      month: open,
      kind: "arrears" as const,
      forMonth: l.month,
      label: l.amount > 0n ? "Arrears" : "Salary correction",
      note: l.note,
      amount: fromCents(l.amount),
      createdBy: userId,
    })),
  );
}

/**
 * When the next month is finalised, somebody still on hold can't have their
 * old month worked out again any more. A raise typed while they were held goes
 * into the open month now, less whatever is already there for it.
 */
export async function arrearsOfHeld(tx: Tx, b: Branch, settings: Settings, userId: string, month: PayMonth, open: PayMonth, noteFor: (month: PayMonth) => string) {
  const slips = await tx.select().from(salarySlips).where(and(inBranch(salarySlips, b), liveSlip, eq(salarySlips.month, month), isNotNull(salarySlips.heldAt), isNotNull(salarySlips.detail)));
  if (!slips.length) return;
  const ids = slips.map((s) => s.staffId);
  const [people, salaries, then, lines] = [
    await peopleOf(tx, b, userId, ids),
    await salariesOf(tx, b, ids),
    await salariesAt(tx, b, ids),
    await tx
      .select({ staffId: payrollLines.staffId, amount: payrollLines.amount })
      .from(payrollLines)
      .where(and(eq(payrollLines.organizationId, b.organizationId), inArray(payrollLines.staffId, ids), eq(payrollLines.kind, "arrears"), eq(payrollLines.forMonth, month), isNull(payrollLines.removedAt))),
  ];
  for (const slip of slips) {
    const person = people.find((p) => p.staffId === slip.staffId)!;
    const was = then(slip);
    const all = await difference(tx, b, settings, person, slip, was, was, salaries.get(slip.staffId) ?? []);
    const amount = all - lines.filter((l) => l.staffId === slip.staffId).reduce((n, l) => n + toCents(l.amount), 0n);
    if (amount) await addArrears(tx, b, userId, slip.staffId, open, [{ month, amount, note: noteFor(month) }]);
  }
}

/** A month worked out again already has the new salary and the right days in it, so what was added for those comes off the months after it. */
export async function dropArrears(tx: Tx, b: Branch, userId: string, month: PayMonth, staffId?: string) {
  await tx
    .update(payrollLines)
    .set({ removedAt: new Date(), removedBy: userId })
    .where(
      and(
        inBranch(payrollLines, b),
        inArray(payrollLines.kind, ["arrears", "days"]),
        eq(payrollLines.forMonth, month),
        gt(payrollLines.month, month),
        staffId ? eq(payrollLines.staffId, staffId) : undefined,
        isNull(payrollLines.removedAt),
      ),
    );
}
