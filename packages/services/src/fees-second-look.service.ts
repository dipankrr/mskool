import { db } from "@repo/db";
import {
  academicYears,
  feeConcessions,
  feeHeads,
  feeInstallments,
  feeLinePeriods,
  feePayments,
  feeSessionSettings,
  feeStructureLines,
  feeStructures,
  lateFeeRules,
  paymentAllocations,
  schools,
  studentEnrollments,
  studentFeeAssignments,
  studentOptionalFeeSubscriptions,
} from "@repo/db/schema";
import { and, asc, eq, gt, inArray, ne } from "drizzle-orm";
import { ENROLLED_STATUSES, todayInIst } from "./enrollment-status";
import type { FeeRuleBreak } from "./fees-integrity.service";

/**
 * THE SECOND CALCULATION: should this fee exist, and is its amount right?
 *
 * `feesIntegrityService` proves the books agree with each other; they can agree
 * and still charge the wrong thing. This works a student's fees out again from
 * the plan, on its own: it shares no code with the biller (`fees-maths`,
 * `fees-billing`), on purpose, so one mistake can't hide in both.
 *
 * It only speaks where the answer is beyond doubt. A month the student was here
 * for all of, on an automatic school, is checked; the part month they joined in
 * is only checked for being no more than the whole. Read-only, once a day.
 *
 *   R4  a due that should be there and isn't, or was cancelled for leaving while they were here
 *   R2  a due at a price the plan didn't have when it was made
 *   R6  a concession that isn't what was granted
 *   R14 a late fee higher than any of the school's rules could have asked for that day
 */
export class FeesSecondLookService {
  /**
   * `settleMs`: how long before a due was made its price must have stood for a
   * difference to count. Dues made while someone was saving the plan may
   * rightly have the price from just before.
   */
  async check(schoolId: string, only: { studentIds?: string[]; settleMs?: number } = {}): Promise<FeeRuleBreak[]> {
    const settleMs = only.settleMs ?? 60_000;
    return db.transaction(
      async (tx) => {
        const years = await tx
          .select({
            id: academicYears.id,
            startDate: academicYears.startDate,
            onMskoolFrom: academicYears.onMskoolFrom,
            status: academicYears.status,
            isCurrent: academicYears.isCurrent,
            schoolOn: schools.isActive,
            mode: schools.feeGenerationMode,
            taken: feeSessionSettings.takenBeforeMskool,
            billFromStart: feeSessionSettings.billFromStart,
            chargedMonths: feeSessionSettings.chargedMonths,
          })
          .from(academicYears)
          .innerJoin(schools, eq(schools.id, academicYears.schoolId))
          .leftJoin(
            feeSessionSettings,
            and(eq(feeSessionSettings.academicYearId, academicYears.id), eq(feeSessionSettings.schoolId, academicYears.schoolId)),
          )
          .where(and(eq(academicYears.schoolId, schoolId), ne(academicYears.status, "closed")));
        const out: FeeRuleBreak[] = [];
        for (const year of years) {
          // The sessions the monthly run bills.
          const billed = year.mode === "monthly_auto" && year.schoolOn && (year.status !== "upcoming" || year.isCurrent);
          const prices = await tx
            .select({
              planId: feeStructureLines.feeStructureId,
              headId: feeStructureLines.feeHeadId,
              frequency: feeStructureLines.frequency,
              whoPays: feeStructureLines.whoPays,
              key: feeLinePeriods.periodKey,
              start: feeLinePeriods.startDate,
              end: feeLinePeriods.endDate,
              due: feeLinePeriods.dueDate,
              amount: feeLinePeriods.amount,
              changedAt: feeLinePeriods.amountChangedAt,
              billing: feeStructures.billingStartedAt,
            })
            .from(feeLinePeriods)
            .innerJoin(feeStructureLines, eq(feeStructureLines.id, feeLinePeriods.feeStructureLineId))
            .innerJoin(feeStructures, eq(feeStructures.id, feeStructureLines.feeStructureId))
            .where(eq(feeStructures.academicYearId, year.id));
          const heads = new Map(
            (await tx.select({ id: feeHeads.id, name: feeHeads.name }).from(feeHeads).where(eq(feeHeads.schoolId, schoolId))).map((h) => [h.id, h.name]),
          );
          const records = await tx
            .select({
              id: studentFeeAssignments.id,
              studentId: studentFeeAssignments.studentId,
              planId: studentFeeAssignments.feeStructureId,
              plans: studentFeeAssignments.plans,
              moves: studentFeeAssignments.planMoves,
              from: studentFeeAssignments.feeEffectiveFrom,
              isNew: studentFeeAssignments.isNewStudent,
              pauses: studentFeeAssignments.pauses,
              status: studentFeeAssignments.status,
              enrolled: studentEnrollments.enrollmentStatus,
              history: studentEnrollments.leavingHistory,
            })
            .from(studentFeeAssignments)
            .innerJoin(studentEnrollments, eq(studentEnrollments.id, studentFeeAssignments.enrollmentId))
            .where(
              and(
                eq(studentFeeAssignments.schoolId, schoolId),
                eq(studentFeeAssignments.academicYearId, year.id),
                only.studentIds ? inArray(studentFeeAssignments.studentId, only.studentIds) : undefined,
              ),
            )
            .orderBy(asc(studentFeeAssignments.id));

          out.push(...(await this.lateFees(tx, schoolId, year.id, only.studentIds)));

          for (let i = 0; i < records.length; i += 300) {
            const group = records.slice(i, i + 300);
            const ids = group.map((r) => r.id);
            const dues = await tx.select().from(feeInstallments).where(inArray(feeInstallments.studentFeeAssignmentId, ids));
            const concessions = await tx
              .select()
              .from(feeConcessions)
              .where(and(inArray(feeConcessions.studentFeeAssignmentId, ids), eq(feeConcessions.status, "active")));
            const services = await tx
              .select()
              .from(studentOptionalFeeSubscriptions)
              .where(
                and(
                  eq(studentOptionalFeeSubscriptions.academicYearId, year.id),
                  inArray(studentOptionalFeeSubscriptions.studentId, group.map((r) => r.studentId)),
                ),
              );
            for (const r of group) {
              const mine = dues.filter((d) => d.studentFeeAssignmentId === r.id);
              const theirs = services.filter((s) => s.studentId === r.studentId);
              const say = (rule: string, what: string) => out.push({ rule, studentId: r.studentId, message: what });
              const nameOf = (headId: string, key: string) => `${heads.get(headId) ?? "Fee"} ${key}`;
              const away: { from: string; to: string | null }[] = [
                ...r.pauses,
                ...r.history.flatMap((h) => (h.leftOn ? [{ from: h.leftOn, to: h.rejoinedOn }] : [])),
              ];
              /** Here for every day of it. */
              const here = (start: string, end: string) =>
                start >= r.from && !away.some((a) => a.from <= end && (a.to === null || a.to >= start));

              // --- What must be there ---
              if (billed && r.status === "active" && (ENROLLED_STATUSES as readonly string[]).includes(r.enrolled)) {
                const must = (headId: string, key: string) => {
                  const due = mine.find((d) => d.feeHeadId === headId && d.periodKey === key);
                  if (!due) say("R4", `${nameOf(headId, key)} was never charged.`);
                  else if (due.paymentStatus === "cancelled" && due.cancelReason && due.cancelReason !== "staff") {
                    say("R4", `${nameOf(headId, key)} is cancelled (${due.cancelReason}), and it should be owed.`);
                  }
                };
                const today = todayInIst();
                for (const p of prices) {
                  const covers =
                    r.plans.length === 0
                      ? p.planId === r.planId
                      : r.plans.some(
                          (s) => s.feeStructureId === p.planId && (!s.from || p.start >= s.from) && (!s.until || p.start < s.until),
                        );
                  if (!covers || !p.billing || p.due > today) continue;
                  if (p.whoPays === "new_students" && !r.isNew) continue;
                  // Taken before mskool, or a one-time fee a move may have skipped: not certain.
                  if (!year.billFromStart && (year.taken ?? []).includes(p.headId) && p.start <= (year.onMskoolFrom ?? year.startDate)) continue;
                  if (p.frequency === "once") {
                    if (r.moves.length === 0 && r.from <= today) must(p.headId, p.key);
                  } else if (here(p.start, p.end)) must(p.headId, p.key);
                }
                for (const s of theirs) {
                  if (s.status !== "active") continue;
                  for (const key of monthKeys(s.subscribedFrom > year.startDate ? s.subscribedFrom : year.startDate, today)) {
                    const [start, end] = [`${key}-01`, lastDay(key)];
                    // Its due day may not have come in the running month.
                    if (start < s.subscribedFrom || end >= today || (s.subscribedTo && end > s.subscribedTo)) continue;
                    if (year.chargedMonths?.length && !year.chargedMonths.includes(key)) continue;
                    if (here(start, end)) must(s.feeHeadId, key);
                  }
                }
              }

              // --- What each due costs ---
              const plansEver = new Set([r.planId, ...r.plans.map((s) => s.feeStructureId), ...r.moves.flatMap((m) => [m.fromStructureId, m.toStructureId])]);
              for (const d of mine) {
                if (d.paymentStatus === "cancelled" || d.periodKey.startsWith("one:")) continue;
                const amount = paiseOf(d.amount);
                const name = nameOf(d.feeHeadId, d.periodKey);
                const priced = prices.filter((p) => plansEver.has(p.planId) && p.headId === d.feeHeadId);
                const service = theirs.filter((s) => s.feeHeadId === d.feeHeadId);
                // On neither: the fee was taken off the plan since, and a due stays (R5).
                if (service.length > 0) {
                  if (d.priceHistory.length === 0 && !service.some((s) => paiseOf(s.monthlyAmount) === amount)) {
                    say("R2", `${name} is ₹${d.amount}; the service costs ₹${service.map((s) => s.monthlyAmount).join(" or ₹")}.`);
                  }
                } else if (d.priceHistory.length === 0) {
                  const at = priced.filter((p) => p.key === d.periodKey);
                  // A price changed since the due was made says nothing about it (R5).
                  const settled = at.length > 0 && at.every((p) => p.changedAt.getTime() < d.createdAt.getTime() - settleMs);
                  const right = at.some((p) => (p.start < r.from ? amount <= paiseOf(p.amount) : amount === paiseOf(p.amount)));
                  if (settled && !right) say("R2", `${name} is ₹${d.amount}; the plan says ₹${at.map((p) => p.amount).join(" or ₹")}.`);
                }

                // --- And what comes off it ---
                if (d.paymentStatus !== "unpaid" || paiseOf(d.paidAmount) !== 0) continue;
                const key = `${d.feeHeadId}:${d.periodKey}`;
                let off = 0;
                for (const c of concessions) {
                  if (c.studentFeeAssignmentId !== r.id || !c.coveredPeriods.includes(key)) continue;
                  if (c.calculationType === "percentage") off += Math.floor((amount * paiseOf(c.value)) / 10_000);
                  else if (c.coveredShares) off += Number(c.coveredShares[key] ?? 0);
                  else off = Number.NaN; // granted before splits were kept
                }
                off = Math.min(off, amount - paiseOf(d.discountAmount));
                if (!Number.isNaN(off) && off !== paiseOf(d.concessionAmount)) {
                  say("R6", `${name} has ₹${d.concessionAmount} of concession; what was granted comes to ₹${(off / 100).toFixed(2)}.`);
                }
              }
            }
          }
        }
        return out;
      },
      { isolationLevel: "repeatable read", accessMode: "read only" },
    );
  }

  /**
   * R14. What a late fee came to depends on what was owed that day, which is
   * gone. The most it could have been is not: every rule the school ever had
   * for that due date, on the whole fee, and nothing inside the days allowed.
   */
  private async lateFees(tx: Reader, schoolId: string, yearId: string, studentIds?: string[]): Promise<FeeRuleBreak[]> {
    const charged = await tx
      .select({
        studentId: feePayments.studentId,
        receipt: feePayments.receiptNumber,
        on: feePayments.paymentDate,
        dueId: paymentAllocations.installmentId,
        fee: paymentAllocations.lateFeeAmount,
      })
      .from(paymentAllocations)
      .innerJoin(feePayments, eq(feePayments.id, paymentAllocations.paymentId))
      .where(
        and(
          eq(feePayments.schoolId, schoolId),
          eq(feePayments.academicYearId, yearId),
          inArray(feePayments.paymentStatus, ["cleared", "pending"]),
          gt(paymentAllocations.lateFeeAmount, "0"),
          studentIds ? inArray(feePayments.studentId, studentIds) : undefined,
        ),
      );
    if (charged.length === 0) return [];
    // A due's date moves only when a student comes back, so theirs can't be told.
    const back = new Set(
      (
        await tx
          .select({ studentId: studentEnrollments.studentId, history: studentEnrollments.leavingHistory })
          .from(studentEnrollments)
          .where(and(eq(studentEnrollments.schoolId, schoolId), eq(studentEnrollments.academicYearId, yearId)))
      )
        .filter((e) => e.history.length > 0)
        .map((e) => e.studentId),
    );
    const rules = await tx.select().from(lateFeeRules).where(eq(lateFeeRules.schoolId, schoolId));
    const out: FeeRuleBreak[] = [];
    const students = [...new Set(charged.map((c) => c.studentId))].filter((id) => !back.has(id));
    for (let i = 0; i < students.length; i += 300) {
      const dues = await tx
        .select({
          id: feeInstallments.id,
          studentId: feeInstallments.studentId,
          dueDate: feeInstallments.dueDate,
          amount: feeInstallments.amount,
          prices: feeInstallments.priceHistory,
          charged: feeInstallments.lateFeeCharged,
        })
        .from(feeInstallments)
        .where(and(eq(feeInstallments.academicYearId, yearId), inArray(feeInstallments.studentId, students.slice(i, i + 300))));
      const dueOf = new Map(dues.map((d) => [d.id, d]));
      /** The dearest a due ever was. */
      const whole = (d: (typeof dues)[number]) => Math.max(paiseOf(d.amount), ...d.prices.flatMap((x) => [paiseOf(x.from), paiseOf(x.to)]));
      const ask = (rule: (typeof rules)[number], dueDate: string, base: number, on: string) => {
        if (rule.effectiveFrom > dueDate || (rule.effectiveTo && rule.effectiveTo < dueDate)) return 0;
        const late = Math.round((Date.parse(on) - Date.parse(dueDate)) / 86_400_000) - rule.gracePeriodDays;
        if (late <= 0) return 0;
        const value = paiseOf(rule.value);
        const fee =
          rule.calculationType === "flat" ? value : rule.calculationType === "per_day" ? value * late : Math.floor((base * value) / 10_000);
        return rule.maxLateFee ? Math.min(fee, paiseOf(rule.maxLateFee)) : fee;
      };
      const monthOf = (d: (typeof dues)[number]) => `${d.studentId}:${d.dueDate.slice(0, 7)}`;
      const months = new Map<string, typeof dues>();
      for (const d of dues) months.set(monthOf(d), [...(months.get(monthOf(d)) ?? []), d]);
      /** The most the rules ask for all of a month's dues together. */
      const mostFor = (group: typeof dues, on: string) => {
        const all = group.reduce((sum, d) => sum + whole(d), 0);
        const perMonth = rules.filter((r) => r.applyPer === "month").flatMap((r) => group.map((d) => ask(r, d.dueDate, all, on)));
        const perFee = group.reduce(
          (sum, d) => sum + Math.max(0, ...rules.filter((r) => r.applyPer === "fee").map((r) => ask(r, d.dueDate, whole(d), on))),
          0,
        );
        return Math.max(0, ...perMonth) + perFee;
      };
      const latest = new Map<string, string>();
      for (const c of charged) {
        const due = dueOf.get(c.dueId);
        if (!due) continue;
        const key = monthOf(due);
        const most = mostFor(months.get(key) ?? [due], c.on);
        if (paiseOf(c.fee) > most) {
          out.push({ rule: "R14", studentId: c.studentId, message: `Receipt ${c.receipt} took a late fee of ₹${c.fee} for ${due.dueDate.slice(0, 7)}; the rules ask for at most ₹${(most / 100).toFixed(2)}.` });
        }
        if ((latest.get(key) ?? "") < c.on) latest.set(key, c.on);
      }
      for (const [key, on] of latest) {
        const group = months.get(key) ?? [];
        const total = group.reduce((sum, d) => sum + paiseOf(d.charged), 0);
        const most = mostFor(group, on);
        if (total > most && group[0]) {
          out.push({ rule: "R14", studentId: group[0].studentId, message: `Late fees for ${key.slice(-7)} come to ₹${(total / 100).toFixed(2)}; the rules ask for at most ₹${(most / 100).toFixed(2)}.` });
        }
      }
    }
    return out;
  }
}

type Reader = Pick<typeof db, "select">;

const paiseOf = (money: string) => Math.round(Number(money) * 100);

function lastDay(month: string): string {
  const [y, m] = month.split("-").map(Number) as [number, number];
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}

/** Every month from one day's to another's, as YYYY-MM. */
function monthKeys(from: string, to: string): string[] {
  const out: string[] = [];
  let [y, m] = from.split("-").map(Number) as [number, number];
  for (;;) {
    const key = `${y}-${String(m).padStart(2, "0")}`;
    if (key > to.slice(0, 7)) return out;
    out.push(key);
    m += 1;
    if (m > 12) [y, m] = [y + 1, 1];
  }
}

export const feesSecondLookService = new FeesSecondLookService();
