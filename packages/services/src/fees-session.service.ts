import { moneySave } from "./fees-guard";
import { atSchoolLevel, requireSchoolId } from "./academic.service";
import { todayInIst } from "./enrollment-status";
import { fromCents, toCents } from "./fees-maths";
import { feesBillingService, lockSessionRow } from "./fees-billing.service";
import { clearMarkerDays } from "./attendance-markers.service";
import { clearCoverDays } from "./timetable-cover.service";
import { refuse } from "./service-error";
import { scopeWhere, type DataScope, type ScopeColumns } from "@repo/authz";
import { db } from "@repo/db";
import {
  academicYears,
  classes,
  feeInstallments,
  feeOldClasses,
  feePayments,
  financialTransactions,
  openingBalances,
  schools,
} from "@repo/db/schema";
import { and, asc, eq, gte, inArray, isNotNull, isNull, ne, sql } from "drizzle-orm";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Executor = typeof db | Tx;

const YEAR_SCOPE: ScopeColumns = {
  organizationId: academicYears.organizationId,
  schoolId: academicYears.schoolId,
};

/**
 * A SESSION'S FEE LIFECYCLE (fee rules R22, decisions 8 and 11).
 *
 *   upcoming → active   when it becomes the current session
 *   active   → closing  when the next session becomes current: old fees can
 *                        still be collected and corrected, nothing new is billed
 *   closing  → closed   a person closes it: unpaid fees carry into the current
 *                        session as previous dues, and the old year is frozen
 *   closed   → closing  only an org admin, with a reason; the carried entries
 *                        are withdrawn if nothing was paid on them
 *
 * Once closed, money that falls through on an old receipt (bounce, reversal, a
 * refund that makes it owed again) still reopens the old due, so the closed
 * year stays true, and the amount owed again is added to the current session as
 * a previous-dues entry linked to that receipt. Nothing is collectable in a
 * closed session, so the money can only be collected once.
 */
export class FeesSessionService {
  /** The school's running session, if it isn't `notId`. */
  private async currentSessionOf(exec: Executor, schoolId: string, notId: string) {
    const [current] = await exec
      .select({ id: academicYears.id, name: academicYears.name })
      .from(academicYears)
      .where(
        and(
          eq(academicYears.schoolId, schoolId),
          eq(academicYears.isCurrent, true),
          ne(academicYears.id, notId),
        ),
      );
    return current ?? null;
  }

  /**
   * Money on a closed session's receipt became owed again. Adds it to the
   * current session as previous dues linked to the receipt (one entry per
   * receipt; a second refund on it adds to that entry). Does nothing when the
   * receipt's session isn't closed.
   */
  async owedAgainAfterClose(
    tx: Tx,
    payment: {
      id: string;
      organizationId: string;
      schoolId: string;
      studentId: string;
      academicYearId: string;
      receiptNumber: string;
    },
    cents: bigint,
    why: string,
    actorId: string | null,
  ): Promise<boolean> {
    if (cents <= 0n) return false;
    const year = await lockSessionRow(tx, payment.academicYearId);
    if (year?.status !== "closed") return false;
    const current = await this.currentSessionOf(tx, payment.schoolId, payment.academicYearId);
    if (!current) {
      throw refuse(
        "CONFLICT",
        "There is no running session to record this in. Make a session current first.",
      );
    }
    const description = `${why}: receipt ${payment.receiptNumber} (${year.name})`;
    const [existing] = await tx
      .select({ id: openingBalances.id, amount: openingBalances.amount, status: openingBalances.status })
      .from(openingBalances)
      .where(
        and(
          eq(openingBalances.studentId, payment.studentId),
          eq(openingBalances.academicYearId, current.id),
          eq(openingBalances.sourcePaymentId, payment.id),
        ),
      )
      .for("update");
    let balanceId: string;
    if (existing?.status === "cancelled") {
      // Withdrawn when the session was reopened, and its amount owed in the old
      // session again since. It starts over from this amount, dated now, so the
      // next reopen withdraws it too.
      await tx
        .update(openingBalances)
        .set({ amount: fromCents(cents), paidAmount: "0", status: "unpaid", description, createdAt: sql`now()` })
        .where(eq(openingBalances.id, existing.id));
      balanceId = existing.id;
    } else if (existing) {
      await tx
        .update(openingBalances)
        .set({
          amount: fromCents(toCents(existing.amount) + cents),
          status: sql`case when ${openingBalances.paidAmount} > 0 then 'partial'::opening_balance_status else 'unpaid'::opening_balance_status end`,
        })
        .where(eq(openingBalances.id, existing.id));
      balanceId = existing.id;
    } else {
      const [created] = await tx
        .insert(openingBalances)
        .values({
          organizationId: payment.organizationId,
          schoolId: payment.schoolId,
          studentId: payment.studentId,
          academicYearId: current.id,
          originAcademicYearId: payment.academicYearId,
          sourcePaymentId: payment.id,
          amount: fromCents(cents),
          description,
          createdBy: actorId,
        })
        .returning({ id: openingBalances.id });
      if (!created) throw new Error("Failed to record the amount owed again.");
      balanceId = created.id;
    }
    await tx.insert(financialTransactions).values({
      organizationId: payment.organizationId,
      schoolId: payment.schoolId,
      studentId: payment.studentId,
      academicYearId: current.id,
      transactionType: "opening_balance",
      direction: "credit",
      amount: fromCents(cents),
      referenceId: balanceId,
      referenceTable: "opening_balances",
      description,
      transactionDate: todayInIst(),
      createdBy: actorId,
    });
    return true;
  }

  /**
   * Closes a session that is closing. Refused while any cheque, DD or NEFT
   * payment is still pending. Each student's unpaid fees in it (dues and
   * previous dues) become one previous-dues entry in the current session; a
   * student who already has previous dues from this session entered by hand is
   * left as they are and listed.
   */
  async closeSession(scope: DataScope, academicYearId: string, actorId: string, options: { leaveUnbilled?: boolean } = {}) {
    const schoolId = requireSchoolId(scope);
    return moneySave("close a session", schoolId, async (tx, touch) => {
      const [year] = await tx
        .select()
        .from(academicYears)
        .where(and(eq(academicYears.id, academicYearId), scopeWhere(atSchoolLevel(scope), YEAR_SCOPE)))
        .for("update");
      if (!year) throw refuse("NOT_FOUND", "Session not found in this school.");
      if (year.status === "closed") throw refuse("CONFLICT", "This session is already closed.");
      if (year.status !== "closing") {
        throw refuse(
          "CONFLICT",
          "Only a session that is closing can be closed. Make the next session current first.",
        );
      }
      const current = await this.currentSessionOf(tx, schoolId, year.id);
      if (!current) {
        throw refuse("CONFLICT", "Make the next session current before closing this one.");
      }
      // Its last months' dues are still being made until it ends, and closing
      // carries forward only what exists.
      if (todayInIst() <= year.endDate) {
        throw refuse(
          "CONFLICT",
          `This session runs until ${year.endDate}. It can be closed from the day after.`,
        );
      }

      const pending = await tx
        .select({ id: feePayments.id })
        .from(feePayments)
        .where(
          and(
            eq(feePayments.schoolId, schoolId),
            eq(feePayments.academicYearId, year.id),
            eq(feePayments.paymentStatus, "pending"),
          ),
        );
      if (pending.length > 0) {
        throw refuse(
          "CONFLICT",
          `${pending.length} payment${pending.length === 1 ? " is" : "s are"} still waiting to clear (cheque, DD or NEFT). Clear or bounce ${pending.length === 1 ? "it" : "them"} before closing.`,
        );
      }

      // What a class paid on paper is still being typed in: carrying its dues
      // forward now would ask those families again for money already paid.
      const typing = await tx
        .select({ name: classes.name })
        .from(feeOldClasses)
        .innerJoin(classes, eq(classes.id, feeOldClasses.classId))
        .where(
          and(
            eq(feeOldClasses.schoolId, schoolId),
            eq(feeOldClasses.academicYearId, year.id),
            isNotNull(feeOldClasses.startedAt),
            isNull(feeOldClasses.finishedAt),
          ),
        )
        .orderBy(asc(classes.numericOrder));
      if (typing.length > 0) {
        throw refuse(
          "CONFLICT",
          `Fees already paid are still being added for ${typing.map((t) => t.name).join(", ")}. Press Finished on ${typing.length === 1 ? "its sheet" : "their sheets"} before closing.`,
        );
      }

      // Closing carries forward only dues that exist, so a month never billed
      // would be gone without a word. A school on automatic gets it billed now,
      // as the hourly job would have; one that paused automatic decides.
      const [school] = await tx.select({ mode: schools.feeGenerationMode }).from(schools).where(eq(schools.id, schoolId));
      if (school?.mode === "monthly_auto") {
        await feesBillingService.billRestOf(tx, touch, scope, year, true);
      } else if (!options.leaveUnbilled) {
        const rest = await feesBillingService.billRestOf(tx, touch, scope, year, false);
        if (rest.fees > 0) {
          throw refuse(
            "CONFLICT",
            `${rest.fees} fee${rest.fees === 1 ? "" : "s"} of ${year.name}, ₹${fromCents(rest.cents)} in all, ${rest.fees === 1 ? "was" : "were"} never charged, because automatic billing is off. To charge them, turn automatic billing on first. Close without them?`,
          );
        }
      }

      const owing = new Map<string, bigint>();
      const dues = await tx
        .select({
          studentId: feeInstallments.studentId,
          net: feeInstallments.netAmount,
          paid: feeInstallments.paidAmount,
        })
        .from(feeInstallments)
        .where(
          and(
            eq(feeInstallments.schoolId, schoolId),
            eq(feeInstallments.academicYearId, year.id),
            inArray(feeInstallments.paymentStatus, ["unpaid", "partial"]),
          ),
        );
      for (const d of dues) {
        owing.set(d.studentId, (owing.get(d.studentId) ?? 0n) + toCents(d.net) - toCents(d.paid));
      }
      const balances = await tx
        .select({
          studentId: openingBalances.studentId,
          amount: openingBalances.amount,
          paid: openingBalances.paidAmount,
        })
        .from(openingBalances)
        .where(
          and(
            eq(openingBalances.schoolId, schoolId),
            eq(openingBalances.academicYearId, year.id),
            inArray(openingBalances.status, ["unpaid", "partial"]),
          ),
        );
      for (const b of balances) {
        owing.set(b.studentId, (owing.get(b.studentId) ?? 0n) + toCents(b.amount) - toCents(b.paid));
      }

      const entered = await tx
        .select({ studentId: openingBalances.studentId })
        .from(openingBalances)
        .where(
          and(
            eq(openingBalances.academicYearId, current.id),
            eq(openingBalances.originAcademicYearId, year.id),
            isNull(openingBalances.sourcePaymentId),
            ne(openingBalances.status, "cancelled"),
          ),
        );
      const alreadyEntered = new Set(entered.map((e) => e.studentId));

      touch(...owing.keys());
      let carriedCount = 0;
      let carriedCents = 0n;
      const skipped: string[] = [];
      for (const [studentId, cents] of owing) {
        if (cents <= 0n) continue;
        if (alreadyEntered.has(studentId)) {
          skipped.push(studentId);
          continue;
        }
        const description = `Carried forward from ${year.name}`;
        const [balance] = await tx
          .insert(openingBalances)
          .values({
            organizationId: year.organizationId,
            schoolId,
            studentId,
            academicYearId: current.id,
            originAcademicYearId: year.id,
            amount: fromCents(cents),
            description,
            createdBy: actorId,
          })
          .onConflictDoUpdate({
            // A cancelled hand-entered row for this student and session is reused.
            target: [
              openingBalances.studentId,
              openingBalances.academicYearId,
              openingBalances.originAcademicYearId,
              openingBalances.sourcePaymentId,
            ],
            // Dated now, so reopening (which withdraws what closing made) finds it.
            set: { amount: fromCents(cents), paidAmount: "0", status: "unpaid", description, createdAt: sql`now()` },
          })
          .returning({ id: openingBalances.id });
        if (!balance) throw new Error("Failed to carry forward.");
        await tx.insert(financialTransactions).values({
          organizationId: year.organizationId,
          schoolId,
          studentId,
          academicYearId: current.id,
          transactionType: "opening_balance",
          direction: "credit",
          amount: fromCents(cents),
          referenceId: balance.id,
          referenceTable: "opening_balances",
          description,
          transactionDate: todayInIst(),
          createdBy: actorId,
        });
        carriedCount += 1;
        carriedCents += cents;
      }

      await tx
        .update(academicYears)
        // The database clock, the same one the carried rows were stamped with, so
        // "made at or after closing" finds exactly them when reopening.
        .set({ status: "closed", closedAt: sql`now()`, closedBy: actorId })
        .where(eq(academicYears.id, year.id));
      await clearMarkerDays(tx, scope.organizationId, year.id);
      await clearCoverDays(tx, scope.organizationId, year.id);

      return {
        carriedCount,
        carriedAmount: fromCents(carriedCents),
        skippedStudentIds: skipped,
        intoAcademicYearId: current.id,
      };
    });
  }

  /**
   * Reopens a closed session (back to closing), with a reason. The previous-dues
   * entries closing made, and any owed-again entries since, are withdrawn, so the
   * money is owed in one place again. Refused if any of them has money on it.
   */
  async reopenSession(
    scope: DataScope,
    academicYearId: string,
    reason: string,
    actorId: string,
  ) {
    const schoolId = requireSchoolId(scope);
    if (!reason.trim()) throw refuse("BAD_REQUEST", "Say why the session is being reopened.");
    return moneySave("reopen a session", schoolId, async (tx, touch) => {
      const [year] = await tx
        .select()
        .from(academicYears)
        .where(and(eq(academicYears.id, academicYearId), scopeWhere(atSchoolLevel(scope), YEAR_SCOPE)))
        .for("update");
      if (!year) throw refuse("NOT_FOUND", "Session not found in this school.");
      if (year.status !== "closed") throw refuse("CONFLICT", "This session isn't closed.");

      const carried = await tx
        .select()
        .from(openingBalances)
        .where(
          and(
            eq(openingBalances.schoolId, schoolId),
            eq(openingBalances.originAcademicYearId, year.id),
            ne(openingBalances.academicYearId, year.id),
            ne(openingBalances.status, "cancelled"),
            year.closedAt ? gte(openingBalances.createdAt, year.closedAt) : undefined,
          ),
        )
        .for("update");
      for (const intoId of new Set(carried.map((b) => b.academicYearId))) {
        const into = await lockSessionRow(tx, intoId);
        if (into?.status === "closed") {
          throw refuse(
            "CONFLICT",
            `The fees this session carried forward are in ${into.name}, which is closed too. Reopen ${into.name} first.`,
          );
        }
      }
      if (carried.some((b) => toCents(b.paidAmount) > 0n)) {
        throw refuse(
          "CONFLICT",
          "Money was already collected on the fees this session carried forward, so it can't be reopened.",
        );
      }
      touch(...carried.map((b) => b.studentId));
      for (const b of carried) {
        await tx.update(openingBalances).set({ status: "cancelled" }).where(eq(openingBalances.id, b.id));
        await tx.insert(financialTransactions).values({
          organizationId: b.organizationId,
          schoolId,
          studentId: b.studentId,
          academicYearId: b.academicYearId,
          transactionType: "opening_balance",
          direction: "debit",
          amount: b.amount,
          referenceId: b.id,
          referenceTable: "opening_balances",
          description: `Withdrawn: ${year.name} reopened (${reason.trim()})`,
          transactionDate: todayInIst(),
          createdBy: actorId,
        });
      }
      const [updated] = await tx
        .update(academicYears)
        .set({
          status: "closing",
          reopenedAt: new Date(),
          reopenedBy: actorId,
          reopenReason: reason.trim(),
        })
        .where(eq(academicYears.id, year.id))
        .returning();
      return { session: updated ?? null, withdrawnCount: carried.length };
    });
  }
}

export const feesSessionService = new FeesSessionService();
