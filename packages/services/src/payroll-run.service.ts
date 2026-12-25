import type { DataScope } from "@repo/authz";
import type { AddPayrollLineInput, FinalisePayrollInput, PayrollAnswerInput } from "@repo/contracts";
import { payrollAnswers, payrollLines, payrollMonths, payrollSettings, salarySlips, staff } from "@repo/db/schema";
import { and, eq, inArray, isNull } from "drizzle-orm";

import { fromCents, toCents } from "./fees-maths";
import { arrearsOfHeld, dropArrears } from "./payroll-arrears";
import { checked, draftFor, openDraft, readyOf, toNewSlip, type DraftPerson } from "./payroll-draft";
import { monthEnd, shiftMonth, type PayMonth } from "./payroll-maths";
import { addSlips, voidSlips } from "./payroll-slips";
import {
  assertNotOwn,
  branchOf,
  inBranch,
  liveSlip,
  locked,
  personIn,
  requireSettings,
  rs,
  savedBefore,
  standing,
  twoSums,
  type Branch,
  type PayActor,
  type PersonFact,
  type Settings,
  type Standing,
  type Tx,
} from "./payroll-store";
import { monthName } from "./payroll.service";
import { notificationService } from "./notify/notification.service";
import { refuse } from "./service-error";
import { lockAttendance } from "./staff-attendance-store";

const OK = { ok: true as const };
const DAY = (date: string) => `${Number(date.slice(8, 10))} ${monthName(date.slice(0, 7))}`;

/**
 * FULL PAYROLL, THE MONTH (ADR-091): what the office types about a draft,
 * finalising it, and taking that back. The sums are payroll-draft; paying is
 * payroll-money.service, the same as for a school that only tracks.
 */
export class PayrollRunService {
  /** A month somebody may still type about: the open draft, or a finalised month for a person it left out. */
  private async editable(tx: Tx, b: Branch, staffId: string, month: PayMonth, actor: PayActor, tracked = false) {
    const settings = await requireSettings(tx, b);
    const at = await standing(tx, b, settings);
    const person = await personIn(tx, b, staffId, actor.userId);
    assertNotOwn(person, actor);
    const final = at.months.find((m) => m.month === month);
    if (month !== at.open && !final) throw refuse("CONFLICT", `${monthName(month)} isn't open yet.`);
    // A tracked month still takes what puts a final one right: the school stopped running full payroll after it.
    if ((final?.way ?? at.way) !== "full" && !(tracked && !final)) throw refuse("CONFLICT", `${monthName(month)} only tracks payments. Change the amount instead.`);
    if (final) {
      const [slip] = await tx
        .select({ id: salarySlips.id })
        .from(salarySlips)
        .where(and(eq(salarySlips.organizationId, b.organizationId), eq(salarySlips.staffId, staffId), eq(salarySlips.month, month), liveSlip));
      if (slip) throw refuse("CONFLICT", `${person.name}'s pay for ${monthName(month)} is finalised.`);
    }
    return { settings, at, person };
  }

  /** Hold, days, pay while suspended, advance this month. Only what was sent changes. */
  async answer(scope: DataScope, actor: PayActor, input: PayrollAnswerInput) {
    const b = branchOf(scope);
    return locked(b, async (tx) => {
      const { settings, person } = await this.editable(tx, b, input.staffId, input.month, actor);
      if (input.typedDays != null) {
        const [draft] = (await draftFor(tx, b, settings, input.month, [person])).people;
        const most = draft ? lengthEmployed(draft, input.month) : 31;
        if (input.typedDays > most) throw refuse("BAD_REQUEST", `Type up to ${most} days for ${monthName(input.month)}.`);
      }
      const set = {
        ...(input.heldReason !== undefined ? { heldReason: input.heldReason } : {}),
        ...(input.typedDays !== undefined ? { typedDays: input.typedDays === null ? null : String(input.typedDays) } : {}),
        ...(input.suspendedPay !== undefined ? { suspendedPay: input.suspendedPay } : {}),
        ...(input.advance !== undefined ? { advance: input.advance } : {}),
        updatedBy: actor.userId,
      };
      await tx
        .insert(payrollAnswers)
        .values({ ...b, staffId: person.staffId, month: input.month, ...set })
        .onConflictDoUpdate({
          target: [payrollAnswers.staffId, payrollAnswers.month],
          set: { ...set, schoolId: b.schoolId, updatedAt: new Date() },
          setWhere: eq(payrollAnswers.organizationId, b.organizationId),
        });
      return OK;
    });
  }

  /** An amount on one month's slip: a bonus now, or a correction for a month that is already final (S7, P7). */
  async addLine(scope: DataScope, actor: PayActor, input: AddPayrollLineInput) {
    const b = branchOf(scope);
    return locked(b, async (tx) => {
      const amount = input.direction === "cut" ? -toCents(input.amount) : toCents(input.amount);
      if (input.id) {
        const [row] = await tx.select().from(payrollLines).where(and(eq(payrollLines.id, input.id), eq(payrollLines.organizationId, b.organizationId)));
        if (savedBefore(row, b, amount)) return OK;
      }
      const { at, person } = await this.editable(tx, b, input.staffId, input.month, actor, Boolean(input.forMonth));
      if (input.forMonth && !at.months.some((m) => m.month === input.forMonth)) {
        throw refuse("CONFLICT", `${monthName(input.forMonth)} isn't final yet. Change it there.`);
      }
      await tx.insert(payrollLines).values({
        id: input.id,
        ...b,
        staffId: person.staffId,
        month: input.month,
        kind: !input.forMonth ? "one_time" : input.days ? "days" : "correction",
        forMonth: input.forMonth ?? null,
        label: input.label,
        note: input.forMonth ? `For ${monthName(input.forMonth)}` : null,
        amount: fromCents(amount),
        createdBy: actor.userId,
      });
      return OK;
    });
  }

  async removeLine(scope: DataScope, actor: PayActor, lineId: string) {
    const b = branchOf(scope);
    return locked(b, async (tx) => {
      const [line] = await tx
        .select()
        .from(payrollLines)
        .where(and(eq(payrollLines.id, lineId), inBranch(payrollLines, b), isNull(payrollLines.removedAt)));
      if (!line) throw refuse("NOT_FOUND", "That line isn't there any more.");
      await this.editable(tx, b, line.staffId, line.month, actor, true);
      await tx.update(payrollLines).set({ removedAt: new Date(), removedBy: actor.userId }).where(eq(payrollLines.id, line.id));
      return OK;
    });
  }

  /** Days nobody marked: agree that they were worked, or take that back (P3). */
  async countUnmarked(scope: DataScope, input: { month: PayMonth; on: boolean }) {
    const b = branchOf(scope);
    return locked(b, async (tx) => {
      const at = await this.openFull(tx, b, input.month);
      await tx
        .update(payrollSettings)
        .set({ countUnmarkedIn: input.on ? at.open : null })
        .where(inBranch(payrollSettings, b));
      return OK;
    });
  }

  private async openFull(tx: Tx, b: Branch, month: PayMonth): Promise<Standing & { settings: Settings }> {
    const settings = await requireSettings(tx, b);
    const at = await standing(tx, b, settings);
    if (at.months.some((m) => m.month === month)) throw refuse("CONFLICT", `${monthName(month)} is already finalised.`);
    if (month !== at.open) throw refuse("CONFLICT", `Finalise ${monthName(at.open)} first.`);
    if (at.way !== "full") throw refuse("CONFLICT", `${monthName(month)} only tracks payments, so there is nothing to finalise.`);
    return { ...at, settings };
  }

  /**
   * Make the draft final (P5). The person pressing it sent the figures they
   * saw; attendance, a leave or a salary may have moved since, and then they
   * have to look again rather than approve a number nobody checked.
   */
  async finalise(scope: DataScope, actor: PayActor, input: FinalisePayrollInput) {
    const b = branchOf(scope);
    return locked(b, async (tx) => {
      const at = await this.openFull(tx, b, input.month);
      const month = monthName(input.month);
      if (!at.canFinalise) throw refuse("CONFLICT", `${month} can be finalised from ${DAY(monthEnd(input.month))}.`);
      // No mark or leave can be saved between reading attendance and locking it.
      await lockAttendance(tx, b);
      const { people, view } = await openDraft(tx, b, at.settings, at, actor.userId);
      if (view.toFix) throw refuse("CONFLICT", `${view.toFix} ${view.toFix === 1 ? "thing needs" : "things need"} fixing before ${month} can be finalised.`);
      if (view.ready !== input.people || toCents(view.net) !== toCents(input.net)) {
        throw refuse("CONFLICT", `The draft changed while you were looking. It is ${rs(view.net)} for ${view.ready} ${view.ready === 1 ? "person" : "people"} now. Check it and finalise again.`);
      }
      const ready = readyOf(people);
      if (!ready.length) throw refuse("CONFLICT", "Nobody has pay to finalise.");
      await tx.insert(payrollMonths).values({ ...b, month: input.month, way: "full", addedBy: actor.userId });
      await addSlips(tx, b, actor.userId, input.month, ready.map((d) => toNewSlip(d, d.answer?.heldReason ?? null)));
      const next = shiftMonth(input.month, 1);
      if (at.latest) {
        await arrearsOfHeld(tx, b, at.settings, actor.userId, at.latest.month, next, (m) => `${monthName(m)}, salary changed while on hold`);
      }
      // A slip on hold isn't ready yet: that person hears it when the hold is let go.
      await this.tellSlipReady(tx, b, ready.filter((d) => !d.answer?.heldReason).map((d) => d.person.staffId), input.month);
      return { people: view.ready, net: view.net };
    });
  }

  /**
   * One person the month left out, or had on hold (P4). In the newest month
   * their pay is worked out again, because whatever they were held for has
   * probably been put right. An older month only lets go of the hold.
   */
  async finalisePerson(scope: DataScope, actor: PayActor, input: { staffId: string; month: PayMonth; again?: boolean }) {
    const b = branchOf(scope);
    return locked(b, async (tx) => {
      const settings = await requireSettings(tx, b);
      const at = await standing(tx, b, settings);
      const month = monthName(input.month);
      const final = at.months.find((m) => m.month === input.month);
      if (!final || final.way !== "full") throw refuse("CONFLICT", `${month} isn't finalised yet.`);
      const person = await personIn(tx, b, input.staffId, actor.userId);
      assertNotOwn(person, actor);
      const [slip] = await tx
        .select()
        .from(salarySlips)
        .where(and(eq(salarySlips.organizationId, b.organizationId), eq(salarySlips.staffId, person.staffId), eq(salarySlips.month, input.month), liveSlip));
      if (slip && slip.schoolId !== b.schoolId) throw refuse("CONFLICT", `${person.name} is paid by another branch for ${month}.`);
      // Left, and the last day was typed after this was final: there is no later pay to correct it on.
      const redo = Boolean(input.again && slip && !slip.heldAt && slip.detail && person.leftOn && input.month === at.latest?.month);
      if (redo && toCents(slip!.paid) > 0n) throw refuse("CONFLICT", `${person.name} has been paid for ${month}. Settle the difference with them.`);
      if (slip && !slip.heldAt && !redo) throw refuse("CONFLICT", `${person.name}'s pay for ${month} is already finalised.`);

      const again = !slip || input.month === at.latest?.month;
      const workOut = async () => checked(tx, b, settings, input.month, await draftFor(tx, b, settings, input.month, [person]));
      const [draft] = again ? (await workOut()).people : [];
      if (draft?.mismatch) throw refuse("CONFLICT", twoSums(person.name, month));
      if (redo && !draft) {
        // They had left before the month began.
        await voidSlips(tx, b, actor.userId, [slip!], "Left before this month");
        await dropArrears(tx, b, actor.userId, input.month, person.staffId);
        return OK;
      }
      const same = slip && (!draft?.pay || sameFigures(slip, draft.pay.figures));
      if (slip && same) {
        await tx.update(salarySlips).set({ heldAt: null, heldReason: null }).where(eq(salarySlips.id, slip.id));
      } else {
        if (!draft?.pay) throw refuse("CONFLICT", stopped(draft, person, month));
        if (draft.pay.figures.short > 0n) throw refuse("CONFLICT", `${person.name}'s deductions are ${rs(draft.pay.figures.short)} more than the pay. Put that right first.`);
        if (slip) await voidSlips(tx, b, actor.userId, [slip], redo ? "Worked out again to the last day" : "Worked out again after the hold");
        if (slip) await dropArrears(tx, b, actor.userId, input.month, person.staffId);
        // The advance this slip had taken is owed again now, so the figures are asked for once more.
        const [fresh] = readyOf(slip ? (await workOut()).people : [draft]);
        if (!fresh) throw refuse("CONFLICT", twoSums(person.name, month));
        await addSlips(tx, b, actor.userId, input.month, [toNewSlip(fresh, null)]);
      }
      await tx
        .update(payrollAnswers)
        .set({ heldReason: null, updatedBy: actor.userId })
        .where(and(eq(payrollAnswers.organizationId, b.organizationId), eq(payrollAnswers.staffId, person.staffId), eq(payrollAnswers.month, input.month)));
      await this.tellSlipReady(tx, b, [person.staffId], input.month);
      return OK;
    });
  }

  /** "Your salary slip for December 2026 is ready", to each person with a login. Never the amount. */
  private async tellSlipReady(tx: Tx, b: Branch, staffIds: readonly string[], month: PayMonth) {
    if (!staffIds.length) return;
    const logins = await tx.select({ id: staff.id, userId: staff.userId }).from(staff).where(inArray(staff.id, [...staffIds]));
    const monthLabel = `${monthName(month)} ${month.slice(0, 4)}`;
    await notificationService.emitMany(
      tx,
      logins.flatMap((l) =>
        l.userId
          ? [{
              kind: "staff.slip_ready" as const,
              organizationId: b.organizationId,
              schoolId: b.schoolId,
              recipientUserId: l.userId,
              params: { month, monthLabel },
              dedupeKey: `staff.slip_ready:${l.id}:${month}`,
            }]
          : [],
      ),
    );
  }

  /** Back to a draft, with a reason (P6). Only the newest month, and only while nobody is paid from it. */
  async reopen(scope: DataScope, actor: PayActor, input: { month: PayMonth; reason: string }) {
    const b = branchOf(scope);
    return locked(b, async (tx) => {
      const at = await standing(tx, b, await requireSettings(tx, b));
      const month = monthName(input.month);
      const row = at.months.find((m) => m.month === input.month);
      if (!row || row.way !== "full") throw refuse("CONFLICT", `${month} isn't a finalised month.`);
      if (row.month !== at.latest?.month) throw refuse("CONFLICT", `${monthName(at.latest!.month)} is already in the books, so ${month} stays as it is. Add a line to ${monthName(at.open)} instead.`);
      const slips = await tx.select().from(salarySlips).where(and(inBranch(salarySlips, b), liveSlip, eq(salarySlips.month, input.month)));
      if (slips.some((s) => toCents(s.paid) > 0n)) throw refuse("CONFLICT", `Someone is already paid for ${month}, so it can't reopen. Add a line to ${monthName(shiftMonth(input.month, 1))} instead.`);

      await voidSlips(tx, b, actor.userId, slips, `Reopened: ${input.reason}`);
      await tx
        .update(payrollMonths)
        .set({ reopenedAt: new Date(), reopenedBy: actor.userId, reopenReason: input.reason })
        .where(and(inBranch(payrollMonths, b), eq(payrollMonths.month, input.month), isNull(payrollMonths.reopenedAt)));
      // A raise typed since then is in the draft itself again, so its arrears would pay it twice.
      await dropArrears(tx, b, actor.userId, input.month);
      return OK;
    });
  }
}

function lengthEmployed(d: DraftPerson, month: PayMonth): number {
  if (d.result.state === "needs_days") return d.result.maxDays;
  return d.pay ? d.pay.figures.daysInMonth - d.pay.figures.notEmployed : Number(monthEnd(month).slice(8));
}

function stopped(d: DraftPerson | undefined, person: PersonFact, month: string): string {
  switch (d?.result.state) {
    case "no_salary":
      return `Type ${person.name}'s salary first.`;
    case "needs_days":
      return `Type the days ${person.name} worked first.`;
    case "suspended":
      return `${person.name} is suspended. Choose full, half or no pay first.`;
    default:
      return `${person.name} has no pay for ${month}.`;
  }
}

function sameFigures(slip: typeof salarySlips.$inferSelect, f: { salary: bigint; earned: bigint; pf: bigint; esi: bigint; professionalTax: bigint; tds: bigint; change: bigint }): boolean {
  const is = (text: string, amount: bigint) => toCents(text) === amount;
  return is(slip.salary, f.salary) && is(slip.earned, f.earned) && is(slip.pf, f.pf) && is(slip.esi, f.esi) && is(slip.professionalTax, f.professionalTax) && is(slip.tds, f.tds) && is(slip.change, f.change);
}

export const payrollRunService = new PayrollRunService();
