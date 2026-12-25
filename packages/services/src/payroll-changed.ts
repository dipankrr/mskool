import type { ChangedPay } from "@repo/contracts";
import { payrollLines, salarySlips, staffAdvanceReturns, staffAdvances } from "@repo/db/schema";
import { and, asc, eq, gt, inArray, isNotNull, isNull } from "drizzle-orm";

import { fromCents, toCents } from "./fees-maths";
import { draftFor, withoutSlip } from "./payroll-draft";
import { lengthOf, monthStart, payFor, suspendedIn, type PayMonth } from "./payroll-maths";
import { asMaths, inBranch, liveSlip, peopleOf, quotesFor, salariesOf, type Branch, type Reader, type Settings, type Standing } from "./payroll-store";

/**
 * DAYS THAT CHANGED AFTER THE PAY WAS FIXED (rules C10, P7, T5). Offices record
 * things late: a teacher left on the 20th and it is typed after the month was
 * finalised, a joining date was wrong, a holiday was declared afterwards. The
 * slip stays as it is. This says who it is now wrong for and by how much, and
 * the office decides. Raises are not here: those add their own arrears (S3).
 */

/** How many finished months are looked at. Older ones are settled by hand. */
export const LOOK_BACK = 3;

type Slip = typeof salarySlips.$inferSelect;

/**
 * `done` was added for exactly this. `byHand` is an amount the office typed
 * itself: the same way as the change, it was most likely for this too, so it
 * counts up to the change. The other way it is something else, like a bonus.
 */
const row = (slip: Slip, now: bigint, done: bigint, byHand: bigint, fixOf: (amount: bigint) => ChangedPay["fix"]): ChangedPay[] => {
  const left = now - toCents(slip.earned) - done;
  const size = (n: bigint) => (n < 0n ? -n : n);
  const same = left > 0n === byHand > 0n && byHand !== 0n;
  const amount = !same ? left : size(byHand) >= size(left) ? 0n : left - byHand;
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
  const people = (await peopleOf(tx, b, "", ids)).filter((p) => ids.includes(p.staffId) && p.schoolId === b.schoolId);
  const [draft, lines, closed] = await Promise.all([
    draftFor(tx, b, settings, month, people),
    tx
      .select({ staffId: payrollLines.staffId, kind: payrollLines.kind, amount: payrollLines.amount })
      .from(payrollLines)
      .where(and(eq(payrollLines.organizationId, b.organizationId), inArray(payrollLines.staffId, ids), eq(payrollLines.forMonth, month), isNull(payrollLines.removedAt))),
    // An advance the slip took back from, closed since: taking the slip out would lose that money.
    tx
      .select({ slipId: staffAdvanceReturns.slipId })
      .from(staffAdvanceReturns)
      .innerJoin(staffAdvances, eq(staffAdvances.id, staffAdvanceReturns.advanceId))
      .where(and(eq(staffAdvanceReturns.organizationId, b.organizationId), inArray(staffAdvanceReturns.slipId, slips.map((s) => s.id)), gt(staffAdvanceReturns.amount, "0"), isNotNull(staffAdvances.closedAt))),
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
    const typed = (byHand: boolean) => lines.filter((l) => l.staffId === s.staffId && (l.kind === "correction") === byHand).reduce((n, l) => n + toCents(l.amount), 0n);
    return row(s, now?.pay?.figures.earned ?? 0n, typed(false), typed(true), (amount) => {
      // Someone who has left has no next pay to cut it from. Unpaid, the slip itself is put right.
      if (amount > 0n || !person.leftOn || person.leftOn >= monthStart(open)) return "line";
      return newest && toCents(s.paid) === 0n && !closed.some((c) => c.slipId === s.id) ? "again" : "settle";
    });
  });
}

/** Tracked slips on a monthly salary whose days are no longer the days they were employed, as they would be now. */
export async function trackedNow(tx: Reader, b: Branch, slips: readonly Slip[]) {
  const monthly = slips.filter((s) => s.payKind === "monthly" && !s.detail);
  if (!monthly.length) return [];
  const ids = monthly.map((s) => s.staffId);
  const [people, salaries] = [await peopleOf(tx, b, "", ids), await salariesOf(tx, b, ids)];
  return monthly.flatMap((slip) => {
    const person = people.find((p) => p.staffId === slip.staffId);
    if (!person) return [];
    const now = payFor({ month: slip.month, joinedOn: person.joinedOn, leftOn: person.leftOn, away: person.away, salaries: (salaries.get(slip.staffId) ?? []).map(asMaths) });
    if (now.state !== "ready" && now.state !== "not_employed") return [];
    const { days, earned, pf, esi, professionalTax, tds } = now.state === "ready" ? now.figures : { days: 0, earned: 0n, pf: 0n, esi: 0n, professionalTax: 0n, tds: 0n };
    // Nothing earned at all is a slip for an amount that was waiting, not for days.
    return days === Number(slip.days) || Number(slip.days) === 0 ? [] : [{ slip, days, earned, cuts: { pf, esi, professionalTax, tds } }];
  });
}

/** A tracked month: a monthly salary paid for more, or fewer, days than they were employed. */
export async function changedInTracked(tx: Reader, b: Branch, slips: readonly Slip[]): Promise<ChangedPay[]> {
  return (await trackedNow(tx, b, slips)).flatMap(({ slip: s, earned }) =>
    row(s, earned, 0n, toCents(s.change), (amount) => (toCents(s.net) + amount >= toCents(s.paid) ? "slip" : "settle")),
  );
}

/**
 * People a month never paid: they were entered after it was done, with a
 * joining date inside it. The open month names them all. On the newest month's
 * own page (`newest`) its own are already listed, so only older ones are.
 */
export async function missedBefore(tx: Reader, b: Branch, settings: Settings, at: Standing, newest = false): Promise<ChangedPay[]> {
  const months = at.months.slice(-LOOK_BACK).filter((m) => !newest || m.month !== at.latest?.month);
  const lists = await Promise.all(
    months.map(async ({ month, way }) => {
      const people = (await withoutSlip(tx, b, month, "")).filter((p) => p.joinedOn !== null);
      const owed =
        way === "full"
          ? (await draftFor(tx, b, settings, month, people)).people.map((d) => ({ person: d.person, net: d.pay && !d.answer?.heldReason ? d.pay.net : 0n }))
          : (await quotesFor(tx, b, month, people)).map((q) => ({ person: q.person, net: q.pay && !suspendedIn(q.person, month) ? q.pay.net : 0n }));
      return owed.flatMap(({ person, net }): ChangedPay[] => (net > 0n ? [{ staffId: person.staffId, month, slipId: null, was: "0.00", now: fromCents(net), amount: fromCents(net), fix: "missed" }] : []));
    }),
  );
  return lists.flat();
}
