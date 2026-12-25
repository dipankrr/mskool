import type { DataScope } from "@repo/authz";
import type {
  AddOpeningDueInput,
  ChangeOpeningDueInput,
  GiveAdvanceInput,
  RecordSalaryPaymentsInput,
  ReturnAdvanceInput,
  SalaryPaymentMode,
  UpdateAdvanceInput,
} from "@repo/contracts";
import { salaryOpeningDues, salaryPayments, salarySlips, staff, staffAdvanceReturns, staffAdvances } from "@repo/db/schema";
import { and, eq, inArray } from "drizzle-orm";

import { todayInIst } from "./enrollment-status";
import { fromCents, toCents } from "./fees-maths";
import { monthStart, shiftMonth, yearOf } from "./payroll-maths";
import { monthName } from "./payroll.service";
import {
  addedMonths,
  advancesWhere,
  assertNotOwn,
  branchOf,
  inBranch,
  liveSlip,
  locked,
  peopleOf,
  personIn,
  requireSettings,
  rs,
  savedBefore,
  writeLedger,
  type Branch,
  type LedgerLine,
  type PayActor,
  type Tx,
} from "./payroll-store";
import { notificationService } from "./notify/notification.service";
import { refuse } from "./service-error";

export const PAY_MODES: Record<SalaryPaymentMode, string> = {
  bank_transfer: "Bank transfer",
  cash: "Cash",
  upi: "UPI",
  cheque: "Cheque",
};
const OK = { ok: true as const };

/**
 * PAYROLL, THE MONEY (ADR-088): payments against a month or an old amount, and
 * advances. mskool records money that has already moved; it never sends any.
 */
export class PayrollMoneyService {
  // -------------------------------------------------------------------------
  // Payments
  // -------------------------------------------------------------------------

  /**
   * One payment per month or old amount (rules P8, P9, D4), all or none. A
   * repeat of the same `batchId` is the same press of Save, so it changes
   * nothing and answers as the first one did.
   */
  async record(scope: DataScope, actor: PayActor, input: RecordSalaryPaymentsInput) {
    const b = branchOf(scope);
    const today = todayInIst();
    if (input.paidOn > today) throw refuse("BAD_REQUEST", "The date paid can't be in the future.");
    return locked(b, async (tx) => {
      const settings = await requireSettings(tx, b);
      if (input.paidOn < monthStart(settings.firstMonth)) {
        throw refuse("BAD_REQUEST", `Payroll here starts with ${monthName(settings.firstMonth)}. Pick a later date.`);
      }
      const before = await tx
        .select({ slipId: salaryPayments.slipId, openingDueId: salaryPayments.openingDueId, amount: salaryPayments.amount })
        .from(salaryPayments)
        .where(and(inBranch(salaryPayments, b), eq(salaryPayments.batchId, input.batchId)));
      if (before.length) {
        const same =
          before.length === input.targets.length &&
          input.targets.every((t) => before.some((p) => (t.kind === "month" ? p.slipId : p.openingDueId) === t.id && toCents(p.amount) === toCents(t.amount)));
        if (!same) throw refuse("CONFLICT", "This payment was already saved, with other figures. Close it and look at the page before paying more.");
        return { recorded: before.length };
      }

      const idsOf = (kind: "month" | "opening") => input.targets.filter((t) => t.kind === kind).map((t) => t.id);
      const slipIds = idsOf("month");
      const dueIds = idsOf("opening");
      if (new Set(slipIds).size !== slipIds.length || new Set(dueIds).size !== dueIds.length) {
        throw refuse("BAD_REQUEST", "The same month is in the list twice.");
      }
      const slips = slipIds.length
        ? await tx.select().from(salarySlips).where(and(inBranch(salarySlips, b), liveSlip, inArray(salarySlips.id, slipIds)))
        : [];
      const dues = dueIds.length
        ? await tx.select().from(salaryOpeningDues).where(and(inBranch(salaryOpeningDues, b), inArray(salaryOpeningDues.id, dueIds)))
        : [];
      const staffIds = [...slips, ...dues].map((r) => r.staffId);
      const names = new Map((await peopleOf(tx, b, actor.userId, staffIds)).map((p) => [p.staffId, p.name]));

      const found = input.targets.map((t) => {
        const slip = t.kind === "month" ? slips.find((s) => s.id === t.id) : undefined;
        const due = t.kind === "opening" ? dues.find((d) => d.id === t.id) : undefined;
        const row = slip ?? due;
        if (!row) throw refuse("NOT_FOUND", "One of these wasn't found. Open the page again.");
        const name = names.get(row.staffId) ?? "This person";
        const amount = toCents(t.amount);
        const left = toCents(slip ? slip.net : due!.amount) - toCents(row.paid);
        if (slip?.heldAt) throw refuse("CONFLICT", `${name} is on hold. Remove the hold first.`);
        if (due?.closedAt) throw refuse("CONFLICT", `${name}'s old amount is closed.`);
        if (left <= 0n) throw refuse("CONFLICT", `${name} is already paid.`);
        if (amount > left) {
          throw refuse("CONFLICT", `${name} has ${rs(left)} left to pay. Record anything extra as an advance.`);
        }
        return { slip, due, row, amount };
      });

      const rows = await tx
        .insert(salaryPayments)
        .values(
          found.map((f) => ({
            ...b,
            staffId: f.row.staffId,
            slipId: f.slip?.id ?? null,
            openingDueId: f.due?.id ?? null,
            amount: fromCents(f.amount),
            paidOn: input.paidOn,
            mode: input.mode,
            reference: input.reference || null,
            batchId: input.batchId,
            createdBy: actor.userId,
          })),
        )
        .returning({ id: salaryPayments.id, slipId: salaryPayments.slipId, openingDueId: salaryPayments.openingDueId });

      const how = [PAY_MODES[input.mode], input.reference].filter(Boolean).join(", ");
      const lines: LedgerLine[] = [];
      for (const f of found) {
        const paid = fromCents(toCents(f.row.paid) + f.amount);
        if (f.slip) await tx.update(salarySlips).set({ paid }).where(eq(salarySlips.id, f.slip.id));
        else await tx.update(salaryOpeningDues).set({ paid }).where(eq(salaryOpeningDues.id, f.row.id));
        lines.push({
          staffId: f.row.staffId,
          kind: "payment",
          due: -f.amount,
          month: f.slip?.month ?? null,
          date: input.paidOn,
          note: how,
          slipId: f.slip?.id,
          openingDueId: f.due?.id,
          paymentId: rows.find((r) => (f.slip ? r.slipId === f.slip.id : r.openingDueId === f.row.id))!.id,
        });
      }
      await writeLedger(tx, b, actor.userId, lines);

      // Each person with a login hears it was paid. Never the amount.
      const logins = await tx
        .select({ id: staff.id, userId: staff.userId })
        .from(staff)
        .where(inArray(staff.id, [...new Set(staffIds)]));
      const userOf = new Map(logins.map((l) => [l.id, l.userId]));
      await notificationService.emitMany(
        tx,
        found.flatMap((f) => {
          const recipientUserId = userOf.get(f.row.staffId);
          if (!recipientUserId) return [];
          const paymentId = rows.find((r) => (f.slip ? r.slipId === f.slip.id : r.openingDueId === f.row.id))!.id;
          return [{
            kind: "staff.salary_paid" as const,
            organizationId: b.organizationId,
            schoolId: b.schoolId,
            recipientUserId,
            sourceId: paymentId,
            params: { monthLabel: f.slip ? `${monthName(f.slip.month)} ${f.slip.month.slice(0, 4)}` : "an old amount" },
            dedupeKey: `staff.salary_paid:${paymentId}`,
          }];
        }),
      );
      return { recorded: rows.length };
    });
  }

  /** A payment typed by mistake (rules P10, B6): the record stays, the amount is owed again. */
  async cancel(scope: DataScope, actor: PayActor, paymentId: string, reason: string) {
    const b = branchOf(scope);
    return locked(b, async (tx) => {
      const [payment] = await tx
        .select()
        .from(salaryPayments)
        .where(and(eq(salaryPayments.id, paymentId), inBranch(salaryPayments, b)));
      if (!payment) throw refuse("NOT_FOUND", "That payment wasn't found.");
      if (payment.cancelledAt) throw refuse("CONFLICT", "That payment is already cancelled.");
      const amount = toCents(payment.amount);
      let month: string | null = null;
      if (payment.slipId) {
        const [slip] = await tx.select().from(salarySlips).where(eq(salarySlips.id, payment.slipId));
        month = slip!.month;
        await tx.update(salarySlips).set({ paid: fromCents(toCents(slip!.paid) - amount) }).where(eq(salarySlips.id, slip!.id));
      } else {
        const [due] = await tx.select().from(salaryOpeningDues).where(eq(salaryOpeningDues.id, payment.openingDueId!));
        if (due!.closedAt) throw refuse("CONFLICT", "This old amount was closed after the payment, so the payment can't be cancelled.");
        await tx.update(salaryOpeningDues).set({ paid: fromCents(toCents(due!.paid) - amount) }).where(eq(salaryOpeningDues.id, due!.id));
      }
      await tx
        .update(salaryPayments)
        .set({ cancelledAt: new Date(), cancelledBy: actor.userId, cancelReason: reason })
        .where(eq(salaryPayments.id, payment.id));
      await writeLedger(tx, b, actor.userId, [
        {
          staffId: payment.staffId,
          kind: "payment_cancelled",
          due: amount,
          month,
          note: reason,
          slipId: payment.slipId ?? undefined,
          openingDueId: payment.openingDueId ?? undefined,
          paymentId: payment.id,
        },
      ]);
      return OK;
    });
  }

  // -------------------------------------------------------------------------
  // Salary owed from before mskool (rules D3, D9)
  // -------------------------------------------------------------------------

  async addOpeningDue(scope: DataScope, actor: PayActor, input: AddOpeningDueInput) {
    const b = branchOf(scope);
    return locked(b, async (tx) => {
      if (input.id) {
        const [row] = await tx.select().from(salaryOpeningDues).where(and(eq(salaryOpeningDues.id, input.id), eq(salaryOpeningDues.organizationId, b.organizationId)));
        if (savedBefore(row, b, toCents(input.amount))) return OK;
      }
      const settings = await requireSettings(tx, b);
      const person = await personIn(tx, b, input.staffId, actor.userId);
      assertNotOwn(person, actor);
      const [row] = await tx
        .insert(salaryOpeningDues)
        .values({ id: input.id, ...b, staffId: person.staffId, amount: input.amount, note: input.note || null, createdBy: actor.userId })
        .returning({ id: salaryOpeningDues.id });
      await writeLedger(tx, b, actor.userId, [
        { staffId: person.staffId, kind: "opening_due", due: toCents(input.amount), date: monthStart(settings.firstMonth), note: input.note, openingDueId: row!.id },
      ]);
      return OK;
    });
  }

  private async openingDue(tx: Tx, b: Branch, actor: PayActor, id: string) {
    const [row] = await tx.select().from(salaryOpeningDues).where(and(eq(salaryOpeningDues.id, id), inBranch(salaryOpeningDues, b)));
    if (!row) throw refuse("NOT_FOUND", "That old amount wasn't found.");
    if (row.closedAt) throw refuse("CONFLICT", "That old amount is already closed.");
    assertNotOwn(await personIn(tx, b, row.staffId, actor.userId), actor);
    return row;
  }

  async changeOpeningDue(scope: DataScope, actor: PayActor, input: ChangeOpeningDueInput) {
    const b = branchOf(scope);
    return locked(b, async (tx) => {
      const row = await this.openingDue(tx, b, actor, input.openingDueId);
      if (toCents(row.paid) > 0n) {
        throw refuse("CONFLICT", "Something is already paid from this. Close it with a reason and type the right amount again.");
      }
      const settings = await requireSettings(tx, b);
      await tx.update(salaryOpeningDues).set({ amount: input.amount, note: input.note || null }).where(eq(salaryOpeningDues.id, row.id));
      await writeLedger(tx, b, actor.userId, [
        {
          staffId: row.staffId,
          kind: "opening_due_changed",
          due: toCents(input.amount) - toCents(row.amount),
          date: monthStart(settings.firstMonth),
          note: `Was ${rs(row.amount)}`,
          openingDueId: row.id,
        },
      ]);
      return OK;
    });
  }

  async closeOpeningDue(scope: DataScope, actor: PayActor, id: string, reason: string) {
    const b = branchOf(scope);
    return locked(b, async (tx) => {
      const row = await this.openingDue(tx, b, actor, id);
      await tx.update(salaryOpeningDues).set({ closedAt: new Date(), closedReason: reason }).where(eq(salaryOpeningDues.id, row.id));
      await writeLedger(tx, b, actor.userId, [
        { staffId: row.staffId, kind: "opening_due_closed", due: toCents(row.paid) - toCents(row.amount), note: reason, openingDueId: row.id },
      ]);
      return OK;
    });
  }

  // -------------------------------------------------------------------------
  // Advances (rules S8, S9, S12, D8)
  // -------------------------------------------------------------------------

  /** An added month can't take anything back any more, so an advance starts with a later one. */
  private async checkTakeBack(tx: Tx, b: Branch, month: string) {
    const settings = await requireSettings(tx, b);
    const latest = (await addedMonths(tx, b)).at(-1)?.month;
    const next = latest ? shiftMonth(latest, 1) : settings.firstMonth;
    if (month < next) throw refuse("BAD_REQUEST", `Start taking it back with ${monthName(next)} or later.`);
    if (yearOf(month) > yearOf(next) + 1) throw refuse("BAD_REQUEST", "Pick a month in this year or the next.");
  }

  async giveAdvance(scope: DataScope, actor: PayActor, input: GiveAdvanceInput) {
    const b = branchOf(scope);
    if (input.givenOn > todayInIst()) throw refuse("BAD_REQUEST", "The date given can't be in the future.");
    return locked(b, async (tx) => {
      if (input.id) {
        const [row] = await tx.select().from(staffAdvances).where(and(eq(staffAdvances.id, input.id), eq(staffAdvances.organizationId, b.organizationId)));
        if (savedBefore(row, b, toCents(input.amount))) return OK;
      }
      await this.checkTakeBack(tx, b, input.takeBackFrom);
      const person = await personIn(tx, b, input.staffId, actor.userId);
      assertNotOwn(person, actor);
      if (person.leftOn) throw refuse("CONFLICT", `${person.name} has left, so there is no pay to take it back from.`);
      if (toCents(input.monthly) > toCents(input.amount)) throw refuse("BAD_REQUEST", "The monthly amount is more than the advance.");
      const [row] = await tx
        .insert(staffAdvances)
        .values({
          id: input.id,
          ...b,
          staffId: person.staffId,
          amount: input.amount,
          givenOn: input.givenOn,
          monthly: input.monthly,
          takeBackFrom: input.takeBackFrom,
          reason: input.reason || null,
          createdBy: actor.userId,
        })
        .returning({ id: staffAdvances.id });
      await writeLedger(tx, b, actor.userId, [
        { staffId: person.staffId, kind: "advance_given", advance: toCents(input.amount), date: input.givenOn, note: input.reason, advanceId: row!.id },
      ]);
      return OK;
    });
  }

  private async advance(tx: Tx, b: Branch, actor: PayActor, id: string) {
    const [row] = await advancesWhere(tx, b, and(eq(staffAdvances.id, id), eq(staffAdvances.schoolId, b.schoolId))!);
    if (!row) throw refuse("NOT_FOUND", "That advance wasn't found.");
    if (row.closedReason !== null || toCents(row.owed) <= 0n) throw refuse("CONFLICT", "Nothing is owed on that advance any more.");
    assertNotOwn(await personIn(tx, b, row.staffId, actor.userId), actor);
    return row;
  }

  async updateAdvance(scope: DataScope, actor: PayActor, input: UpdateAdvanceInput) {
    const b = branchOf(scope);
    return locked(b, async (tx) => {
      const row = await this.advance(tx, b, actor, input.advanceId);
      if (input.takeBackFrom !== row.takeBackFrom) await this.checkTakeBack(tx, b, input.takeBackFrom);
      await tx.update(staffAdvances).set({ monthly: input.monthly, takeBackFrom: input.takeBackFrom }).where(eq(staffAdvances.id, row.id));
      return OK;
    });
  }

  async returnAdvance(scope: DataScope, actor: PayActor, input: ReturnAdvanceInput) {
    const b = branchOf(scope);
    if (input.returnedOn > todayInIst()) throw refuse("BAD_REQUEST", "The date can't be in the future.");
    return locked(b, async (tx) => {
      if (input.id) {
        const [saved] = await tx.select().from(staffAdvanceReturns).where(and(eq(staffAdvanceReturns.id, input.id), eq(staffAdvanceReturns.organizationId, b.organizationId)));
        if (savedBefore(saved, b, toCents(input.amount))) return OK;
      }
      const row = await this.advance(tx, b, actor, input.advanceId);
      if (input.returnedOn < row.givenOn) throw refuse("BAD_REQUEST", "That is before the advance was given.");
      if (toCents(input.amount) > toCents(row.owed)) throw refuse("BAD_REQUEST", `Only ${rs(row.owed)} is still owed.`);
      await tx.insert(staffAdvanceReturns).values({
        id: input.id,
        ...b,
        advanceId: row.id,
        amount: input.amount,
        returnedOn: input.returnedOn,
        note: input.note || null,
        createdBy: actor.userId,
      });
      await writeLedger(tx, b, actor.userId, [
        { staffId: row.staffId, kind: "advance_returned", advance: -toCents(input.amount), date: input.returnedOn, note: input.note, advanceId: row.id },
      ]);
      return OK;
    });
  }

  /** Give up on what is left, or undo one typed by mistake. The reason stays on the ledger. */
  async closeAdvance(scope: DataScope, actor: PayActor, id: string, reason: string) {
    const b = branchOf(scope);
    return locked(b, async (tx) => {
      const row = await this.advance(tx, b, actor, id);
      await tx.update(staffAdvances).set({ closedAt: new Date(), closedReason: reason }).where(eq(staffAdvances.id, row.id));
      await writeLedger(tx, b, actor.userId, [
        { staffId: row.staffId, kind: "advance_closed", advance: -toCents(row.owed), note: reason, advanceId: row.id },
      ]);
      return OK;
    });
  }
}

export const payrollMoneyService = new PayrollMoneyService();
