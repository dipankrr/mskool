import type { ChangedPay } from "@repo/contracts";
import { payrollLines, salarySlips } from "@repo/db/schema";
import { and, asc, eq, inArray, isNotNull, isNull } from "drizzle-orm";

import { fromCents, toCents } from "./fees-maths";
import { draftFor } from "./payroll-draft";
import { lengthOf, monthStart, payFor, type PayMonth } from "./payroll-maths";
import { asMaths, inBranch, liveSlip, peopleOf, salariesOf, type Branch, type Reader, type Settings, type Standing } from "./payroll-store";

/**
 * DAYS THAT CHANGED AFTER THE PAY WAS FIXED (rules C10, P7, T5). Offices record
 * things late: a teacher left on the 20th and it is typed after the month was
 * finalised, a joining date was wrong, a holiday was declared afterwards. The
 * slip stays as it is. This says who it is now wrong for and by how much, and
 * the office decides. Raises are not here: those add their own arrears (S3).
 */

/** How many finished months are looked at. Older ones are settled by hand. */
const LOOK_BACK = 3;

const row = (slip: typeof salarySlips.$inferSelect, now: bigint, done: bigint, fixOf: (amount: bigint) => ChangedPay["fix"]): ChangedPay[] => {
  const amount = now - toCents(slip.earned) - done;
  return amount === 0n ? [] : [{ staffId: slip.staffId, month: slip.month, slipId: slip.id, was: slip.earned, now: fromCents(now), amount: fromCents(amount), fix: fixOf(amount) }];
};

/**
 * Full payroll: the last few final months, for the open month to put right.
 * With `only`, that month alone, so its own page says so before it is paid.
 */
export async function changedBefore(tx: Reader, b: Branch, settings: Settings, at: Standing, only?: PayMonth): Promise<ChangedPay[]> {
  const months = at.months.filter((m) => m.way === "full").slice(-LOOK_BACK).filter((m) => !only || m.month === only);
  const lists = await Promise.all(months.map((m) => changedIn(tx, b, settings, at.open, m.month, m.month === at.latest?.month)));
  return lists.flat();
}

async function changedIn(tx: Reader, b: Branch, settings: Settings, open: PayMonth, month: PayMonth, newest: boolean): Promise<ChangedPay[]> {
  const slips = (
    await tx.select().from(salarySlips).where(and(inBranch(salarySlips, b), liveSlip, eq(salarySlips.month, month), isNotNull(salarySlips.detail))).orderBy(asc(salarySlips.id))
  )
    // Letting go of a hold in the newest month works the slip out again by itself.
    .filter((s) => !(newest && s.heldAt) && s.detail!.notEmployed < lengthOf(month) && !s.detail!.earnings.some((l) => l.label.startsWith("Suspended")));
  if (!slips.length) return [];
  const ids = slips.map((s) => s.staffId);
  // Someone who moved branch has their days there now, so this branch can't say.
  const people = (await peopleOf(tx, b, "", ids)).filter((p) => ids.includes(p.staffId) && p.schoolId === b.schoolId && !p.suspended);
  const [draft, lines] = await Promise.all([
    draftFor(tx, b, settings, month, people),
    tx
      .select({ staffId: payrollLines.staffId, amount: payrollLines.amount })
      .from(payrollLines)
      .where(and(eq(payrollLines.organizationId, b.organizationId), inArray(payrollLines.staffId, ids), eq(payrollLines.forMonth, month), isNull(payrollLines.removedAt))),
  ]);
  return slips.flatMap((s) => {
    const person = people.find((p) => p.staffId === s.staffId);
    if (!person) return [];
    const now = draft.people.find((d) => d.person.staffId === s.staffId);
    if (now && !now.pay) return [];
    const [was, is] = [s.detail!, now?.pay?.detail];
    // Only days count. A setting changed since doesn't reach back into a final month.
    const moved = !is || is.notEmployed !== was.notEmployed || (is.strip !== null && was.strip !== null && is.strip !== was.strip);
    if (!moved) return [];
    return row(s, now?.pay?.figures.earned ?? 0n, lines.filter((l) => l.staffId === s.staffId).reduce((n, l) => n + toCents(l.amount), 0n), (amount) => {
      // Someone who has left has no next pay to cut it from. Unpaid, the slip itself is put right.
      if (amount > 0n || !person.leftOn || person.leftOn >= monthStart(open)) return "line";
      return newest && toCents(s.paid) === 0n ? "again" : "settle";
    });
  });
}

/** A tracked month: a monthly salary paid for more, or fewer, days than they were employed. */
export async function changedInTracked(tx: Reader, b: Branch, slips: readonly (typeof salarySlips.$inferSelect)[]): Promise<ChangedPay[]> {
  const monthly = slips.filter((s) => s.payKind === "monthly" && !s.detail);
  if (!monthly.length) return [];
  const ids = monthly.map((s) => s.staffId);
  const [people, salaries] = [await peopleOf(tx, b, "", ids), await salariesOf(tx, b, ids)];
  return monthly.flatMap((s) => {
    const person = people.find((p) => p.staffId === s.staffId);
    if (!person) return [];
    const now = payFor({ month: s.month, joinedOn: person.joinedOn, leftOn: person.leftOn, salaries: (salaries.get(s.staffId) ?? []).map(asMaths) });
    if (now.state !== "ready" && now.state !== "not_employed") return [];
    if ((now.state === "ready" ? now.figures.days : 0) === Number(s.days)) return [];
    return row(s, now.state === "ready" ? now.figures.earned : 0n, toCents(s.change), (amount) => (toCents(s.net) + amount >= toCents(s.paid) ? "slip" : "settle"));
  });
}
