import type { DataScope } from "@repo/authz";
import type {
  AddToMonthInput,
  ChangeSlipInput,
  SetSalaryInput,
  StartPayrollInput,
  UpdatePayrollSettingsInput,
} from "@repo/contracts";
import { db } from "@repo/db";
import {
  payrollMonths,
  payrollSettings,
  salaryOpeningDues,
  salarySlips,
  staffAdvanceReturns,
  staffAdvances,
  staffSalaries,
} from "@repo/db/schema";
import { and, eq, inArray, isNull } from "drizzle-orm";

import { todayInIst } from "./enrollment-status";
import { fromCents, toCents } from "./fees-maths";
import { monthsDue, monthStart, payFor, shiftMonth, spreadAcross, type PayMonth } from "./payroll-maths";
import {
  addedMonths,
  advanceEffects,
  advancesWhere,
  assertNotOwn,
  branchOf,
  inBranch,
  locked,
  payDate,
  peopleOf,
  personIn,
  quotesFor,
  requireSettings,
  rs,
  settingsOf,
  writeLedger,
  type Branch,
  type LedgerLine,
  type PayActor,
  type PersonFact,
  type Quote,
  type Tx,
} from "./payroll-store";
import { refuse } from "./service-error";

const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export const monthName = (m: PayMonth): string => MONTH_NAMES[Number(m.slice(5, 7)) - 1] ?? m;

const OK = { ok: true as const };
/** An old advance comes back a bit a month, or all at once when no amount was typed. */
const backEachMonth = (p: { advanceOwed: string; advanceMonthly?: string }): string => {
  const each = toCents(p.advanceMonthly ?? "0");
  return each > 0n && each < toCents(p.advanceOwed) ? fromCents(each) : p.advanceOwed;
};
type NewSlip = Quote & { change?: { amount: bigint; reason: string | null } };

/**
 * PAYROLL, THE MONTH (ADR-088): starting payroll, salaries, adding a month's
 * pay as due, and changing one person's month. Money going out is
 * payroll-money.service; reading it all back is payroll-books.service.
 *
 * This is the "just track payments" way of running payroll (rules T1 to T12):
 * absence never changes pay, and nothing needs finalising.
 */
export class PayrollService {
  // -------------------------------------------------------------------------
  // Setting up
  // -------------------------------------------------------------------------

  /** Salaries, old balances and the first month, in one save. Months already due are added at once. */
  async start(scope: DataScope, actor: PayActor, input: StartPayrollInput) {
    const b = branchOf(scope);
    this.checkFirstMonth(input.firstMonth);
    return locked(b, async (tx) => {
      if (await settingsOf(tx, b)) throw refuse("CONFLICT", "Payroll is already set up in this branch.");
      const people = new Map((await peopleOf(tx, b, actor.userId)).map((p) => [p.staffId, p]));
      const seen = new Set<string>();
      for (const row of input.people) {
        const person = people.get(row.staffId);
        if (!person || seen.has(row.staffId)) {
          throw refuse("NOT_FOUND", "One of these people isn't on this branch's staff any more. Open the page again.");
        }
        assertNotOwn(person, actor);
        seen.add(row.staffId);
      }

      await tx
        .insert(payrollSettings)
        .values({ ...b, firstMonth: input.firstMonth, dueDay: input.dueDay, startedBy: actor.userId });
      const from = monthStart(input.firstMonth);
      if (input.people.length) {
        await this.writeSalaries(tx, b, actor, from, input.people);
      }

      const lines: LedgerLine[] = [];
      const owed = input.people.filter((p) => toCents(p.salaryOwed) > 0n);
      if (owed.length) {
        const rows = await tx
          .insert(salaryOpeningDues)
          .values(owed.map((p) => ({ ...b, staffId: p.staffId, amount: p.salaryOwed, createdBy: actor.userId })))
          .returning();
        for (const r of rows) {
          lines.push({ staffId: r.staffId, kind: "opening_due", due: toCents(r.amount), date: from, openingDueId: r.id });
        }
      }
      const advances = input.people.filter((p) => toCents(p.advanceOwed) > 0n);
      if (advances.length) {
        const rows = await tx
          .insert(staffAdvances)
          .values(
            advances.map((p) => ({
              ...b,
              staffId: p.staffId,
              amount: p.advanceOwed,
              givenOn: from,
              monthly: backEachMonth(p),
              takeBackFrom: input.firstMonth,
              beforeMskool: true,
              createdBy: actor.userId,
            })),
          )
          .returning();
        for (const r of rows) {
          lines.push({ staffId: r.staffId, kind: "advance_opening", advance: toCents(r.amount), date: from, advanceId: r.id });
        }
      }
      await writeLedger(tx, b, actor.userId, lines);
      for (const month of monthsDue(input.firstMonth, input.dueDay, todayInIst())) {
        await this.addMonth(tx, b, actor, month);
      }
      return OK;
    });
  }

  private checkFirstMonth(month: PayMonth) {
    const now = todayInIst().slice(0, 7);
    if (month < shiftMonth(now, -1) || month > shiftMonth(now, 1)) {
      throw refuse("BAD_REQUEST", "Start with last month, this month or next month. Type older unpaid salary as an amount owed.");
    }
  }

  async updateSettings(scope: DataScope, input: UpdatePayrollSettingsInput) {
    const b = branchOf(scope);
    return locked(b, async (tx) => {
      const current = await requireSettings(tx, b);
      const firstMonth = input.firstMonth ?? current.firstMonth;
      if (firstMonth !== current.firstMonth) {
        if ((await addedMonths(tx, b)).length) {
          throw refuse("CONFLICT", "A month has already been added, so the first month can't change.");
        }
        this.checkFirstMonth(firstMonth);
      }
      await tx
        .update(payrollSettings)
        .set({ firstMonth, dueDay: input.dueDay ?? current.dueDay })
        .where(inBranch(payrollSettings, b));
      return OK;
    });
  }

  // -------------------------------------------------------------------------
  // Salaries
  // -------------------------------------------------------------------------

  /** Salaries starting on one date. A row already typed for that date is replaced, not changed. */
  private async writeSalaries(
    tx: Tx,
    b: Branch,
    actor: PayActor,
    effectiveFrom: string,
    rows: readonly Omit<SetSalaryInput, "effectiveFrom">[],
  ) {
    await tx
      .update(staffSalaries)
      .set({ replacedAt: new Date() })
      .where(
        and(
          eq(staffSalaries.organizationId, b.organizationId),
          inArray(staffSalaries.staffId, rows.map((r) => r.staffId)),
          eq(staffSalaries.effectiveFrom, effectiveFrom),
          isNull(staffSalaries.replacedAt),
        ),
      );
    await tx.insert(staffSalaries).values(
      rows.map((r) => {
        const paid = r.payKind !== "none";
        return {
          ...b,
          staffId: r.staffId,
          payKind: r.payKind,
          amount: paid ? r.amount : "0",
          pf: paid ? r.pf : "0",
          esi: paid ? r.esi : "0",
          professionalTax: paid ? r.professionalTax : "0",
          tds: paid ? r.tds : "0",
          effectiveFrom,
          note: r.note || null,
          createdBy: actor.userId,
        };
      }),
    );
  }

  /**
   * A first salary, a raise, or a correction. Months already added keep what
   * they have (rule S3): the answer names the newest one so the screen can say
   * so. Someone the newest month was waiting on is added to it at once.
   */
  async setSalary(scope: DataScope, actor: PayActor, input: SetSalaryInput) {
    const b = branchOf(scope);
    return locked(b, async (tx) => {
      const person = await personIn(tx, b, input.staffId, actor.userId);
      assertNotOwn(person, actor);
      if (person.leftOn && input.effectiveFrom > person.leftOn) {
        throw refuse("BAD_REQUEST", `${person.name} left before that date.`);
      }
      const cuts = toCents(input.pf) + toCents(input.esi) + toCents(input.professionalTax) + toCents(input.tds);
      if (input.payKind === "monthly" && cuts > toCents(input.amount)) {
        throw refuse("BAD_REQUEST", "PF and tax come to more than the salary.");
      }
      await this.writeSalaries(tx, b, actor, input.effectiveFrom, [input]);

      const latest = (await addedMonths(tx, b)).at(-1)?.month;
      if (!latest) return { keptMonth: null, addedTo: null };
      const [has] = await tx
        .select({ id: salarySlips.id })
        .from(salarySlips)
        .where(and(eq(salarySlips.staffId, person.staffId), eq(salarySlips.month, latest)));
      if (has) return { keptMonth: input.effectiveFrom.slice(0, 7) <= latest ? latest : null, addedTo: null };
      if (person.schoolId !== b.schoolId || person.suspended) return { keptMonth: null, addedTo: null };
      const added = await this.addPeople(tx, b, actor, latest, await quotesFor(tx, b, latest, [person]));
      return { keptMonth: null, addedTo: added ? latest : null };
    });
  }

  // -------------------------------------------------------------------------
  // Adding a month
  // -------------------------------------------------------------------------

  /** Slips for everyone whose pay can be worked out, with their ledger lines. */
  private async addPeople(tx: Tx, b: Branch, actor: PayActor | null, month: PayMonth, quotes: readonly NewSlip[]): Promise<number> {
    const ready = quotes.flatMap((q) => (q.pay ? [{ person: q.person, pay: q.pay, change: q.change }] : []));
    if (!ready.length) return 0;
    const date = payDate(month);
    const createdBy = actor?.userId ?? null;
    const rows = await tx
      .insert(salarySlips)
      .values(
        ready.map(({ person, pay, change }) => ({
          ...b,
          staffId: person.staffId,
          month,
          payKind: pay.figures.payKind,
          salary: fromCents(pay.figures.salary),
          days: String(pay.figures.days),
          daysInMonth: pay.figures.daysInMonth,
          earned: fromCents(pay.figures.earned),
          pf: fromCents(pay.figures.pf),
          esi: fromCents(pay.figures.esi),
          professionalTax: fromCents(pay.figures.professionalTax),
          tds: fromCents(pay.figures.tds),
          advance: fromCents(pay.advance),
          change: fromCents(change?.amount ?? 0n),
          changeReason: change?.reason ?? null,
          net: fromCents(pay.net + (change?.amount ?? 0n)),
          createdBy,
        })),
      )
      .returning({ id: salarySlips.id, staffId: salarySlips.staffId });
    const slipOf = new Map(rows.map((r) => [r.staffId, r.id]));

    const returns = ready.flatMap(({ person, pay }) =>
      pay.advances.map((a) => ({
        organizationId: b.organizationId,
        schoolId: a.advance.schoolId,
        advanceId: a.advance.id,
        slipId: slipOf.get(person.staffId)!,
        amount: fromCents(a.amount),
        returnedOn: date,
        createdBy,
      })),
    );
    if (returns.length) await tx.insert(staffAdvanceReturns).values(returns);

    await writeLedger(
      tx,
      b,
      createdBy,
      ready.flatMap(({ person, pay, change }) => {
        const slipId = slipOf.get(person.staffId)!;
        const { here, elsewhere } = advanceEffects(b, pay.advances, month, slipId, date);
        const cuts = pay.figures.earned - pay.net;
        const note = [
          `Earned ${rs(pay.figures.earned)}`,
          cuts ? `deductions ${rs(cuts)}` : "",
          change?.amount ? `changed by ${rs(change.amount)}: ${change.reason}` : "",
        ];
        return [
          {
            staffId: person.staffId,
            kind: "month_added" as const,
            due: pay.net + (change?.amount ?? 0n),
            advance: -here,
            month,
            date,
            note: note.filter(Boolean).join(", "),
            slipId,
          },
          ...elsewhere,
        ];
      }),
    );
    return rows.length;
  }

  /** People this branch pays who have no slip for a month in any branch. */
  private async withoutSlip(tx: Tx, b: Branch, month: PayMonth, userId: string): Promise<PersonFact[]> {
    const people = await peopleOf(tx, b, userId);
    if (!people.length) return [];
    const has = await tx
      .select({ staffId: salarySlips.staffId })
      .from(salarySlips)
      .where(
        and(
          eq(salarySlips.organizationId, b.organizationId),
          eq(salarySlips.month, month),
          inArray(salarySlips.staffId, people.map((p) => p.staffId)),
        ),
      );
    const done = new Set(has.map((r) => r.staffId));
    return people.filter((p) => !done.has(p.staffId));
  }

  private async addMonth(tx: Tx, b: Branch, actor: PayActor | null, month: PayMonth): Promise<number> {
    await tx.insert(payrollMonths).values({ ...b, month, addedBy: actor?.userId ?? null });
    // A suspended person waits: the office decides what they get (rule A14).
    const people = (await this.withoutSlip(tx, b, month, "")).filter((p) => !p.suspended);
    return this.addPeople(tx, b, actor, month, await quotesFor(tx, b, month, people));
  }

  /**
   * Adds every month whose day has come (rule T1). Safe to run any number of
   * times. Called by the monthly job, and by the payroll page when the job
   * hasn't run yet; either way nobody chose to add it, so no name is kept.
   */
  async addDueMonths(scope: DataScope): Promise<{ months: string[]; people: number }> {
    const b = branchOf(scope);
    return locked(b, async (tx) => {
      const settings = await settingsOf(tx, b);
      if (!settings) return { months: [], people: 0 };
      const have = new Set((await addedMonths(tx, b)).map((m) => m.month));
      const months = monthsDue(settings.firstMonth, settings.dueDay, todayInIst()).filter((m) => !have.has(m));
      let people = 0;
      for (const month of months) people += await this.addMonth(tx, b, null, month);
      return { months, people };
    });
  }

  /** Add the next month before its day, for a school that pays early. */
  async addMonthNow(scope: DataScope, actor: PayActor, month: PayMonth) {
    const b = branchOf(scope);
    return locked(b, async (tx) => {
      const settings = await requireSettings(tx, b);
      const latest = (await addedMonths(tx, b)).at(-1)?.month;
      const next = latest ? shiftMonth(latest, 1) : settings.firstMonth;
      if (latest && month <= latest) throw refuse("CONFLICT", `${monthName(month)} has already been added.`);
      if (month !== next) throw refuse("CONFLICT", `Add ${monthName(next)} first.`);
      if (monthStart(month) > todayInIst()) throw refuse("CONFLICT", `${monthName(month)} hasn't started yet.`);
      return { people: await this.addMonth(tx, b, actor, month) };
    });
  }

  /** Add one person an added month was waiting on: days typed, suspended, or an old month. */
  async addToMonth(scope: DataScope, actor: PayActor, input: AddToMonthInput) {
    const b = branchOf(scope);
    const month = monthName(input.month);
    return locked(b, async (tx) => {
      const person = await personIn(tx, b, input.staffId, actor.userId);
      assertNotOwn(person, actor);
      if (!(await addedMonths(tx, b)).some((m) => m.month === input.month)) {
        throw refuse("CONFLICT", `${month} hasn't been added yet.`);
      }
      if (!(await this.withoutSlip(tx, b, input.month, actor.userId)).some((p) => p.staffId === person.staffId)) {
        throw refuse("CONFLICT", `${person.name} already has ${month}'s pay.`);
      }
      const [quote] = await quotesFor(tx, b, input.month, [person], input.days);
      if (!quote?.pay) {
        const state = quote?.result.state;
        if (state === "needs_days") throw refuse("BAD_REQUEST", "Type the days worked.");
        if (state === "no_salary") throw refuse("CONFLICT", `Type ${person.name}'s salary first.`);
        throw refuse("CONFLICT", `${person.name} has no pay for ${month}.`);
      }
      if (quote.pay.figures.payKind === "daily") this.checkDays(quote.pay.figures.days, person, input.month);
      const amount = input.amount === undefined ? 0n : toCents(input.amount) - quote.pay.net;
      if (amount !== 0n && !input.reason) throw refuse("BAD_REQUEST", "Say why the amount is different.");
      await this.addPeople(tx, b, actor, input.month, [{ ...quote, change: { amount, reason: amount ? input.reason! : null } }]);
      return OK;
    });
  }

  /** Days worked can't be more than the days they were employed that month. */
  private checkDays(days: number, person: { joinedOn: string | null; leftOn: string | null }, month: PayMonth) {
    const asked = payFor({
      month,
      joinedOn: person.joinedOn,
      leftOn: person.leftOn,
      salaries: [{ payKind: "daily", amount: 1n, pf: 0n, esi: 0n, professionalTax: 0n, tds: 0n, effectiveFrom: monthStart(month) }],
    });
    if (asked.state === "needs_days" && days > asked.maxDays) {
      throw refuse("BAD_REQUEST", `Type up to ${asked.maxDays} days for ${monthName(month)}.`);
    }
  }

  // -------------------------------------------------------------------------
  // One person's month
  // -------------------------------------------------------------------------

  private async slipFor(tx: Tx, b: Branch, slipId: string) {
    const [slip] = await tx.select().from(salarySlips).where(and(eq(salarySlips.id, slipId), inBranch(salarySlips, b)));
    if (!slip) throw refuse("NOT_FOUND", "That month's pay wasn't found.");
    return slip;
  }

  /**
   * Change what someone gets for one month (rules T3, T8). The typed figure is
   * kept as an addition or a cut with its reason, so the slip still shows what
   * the normal pay was, and the ledger gets a line for the difference.
   */
  async changeSlip(scope: DataScope, actor: PayActor, input: ChangeSlipInput) {
    const b = branchOf(scope);
    return locked(b, async (tx) => {
      const slip = await this.slipFor(tx, b, input.slipId);
      const person = await personIn(tx, b, slip.staffId, actor.userId);
      assertNotOwn(person, actor);

      let days = Number(slip.days);
      let earned = toCents(slip.earned);
      let cuts = {
        pf: toCents(slip.pf),
        esi: toCents(slip.esi),
        professionalTax: toCents(slip.professionalTax),
        tds: toCents(slip.tds),
      };
      if (input.days !== undefined && slip.payKind === "daily") {
        this.checkDays(input.days, person, slip.month);
        const again = payFor({
          month: slip.month,
          joinedOn: null,
          leftOn: null,
          daysWorked: input.days,
          salaries: [{ payKind: "daily", amount: toCents(slip.salary), ...cuts, effectiveFrom: monthStart(slip.month) }],
        });
        if (again.state !== "ready") throw refuse("CONFLICT", "Those days can't be worked out.");
        const { pf, esi, professionalTax, tds } = again.figures;
        cuts = { pf, esi, professionalTax, tds };
        ({ days, earned } = again.figures);
      }
      const beforeAdvance = earned - cuts.pf - cuts.esi - cuts.professionalTax - cuts.tds;

      const wasAdvance = toCents(slip.advance);
      const advance = input.advance !== undefined ? toCents(input.advance) : wasAdvance < beforeAdvance ? wasAdvance : beforeAdvance;
      if (advance > beforeAdvance) throw refuse("BAD_REQUEST", `That takes back more than the pay of ${rs(beforeAdvance)}.`);
      const moves = advance === wasAdvance ? [] : await this.retakeAdvance(tx, b, actor, slip, person.name, advance);

      const base = beforeAdvance - advance;
      const kept = base + toCents(slip.change);
      const net = input.amount !== undefined ? toCents(input.amount) : kept > 0n ? kept : 0n;
      const change = net - base;
      const reason = change === 0n ? null : input.reason || (change === toCents(slip.change) ? slip.changeReason : null);
      if (change !== 0n && !reason) throw refuse("BAD_REQUEST", "Say why the amount is different.");
      if (net < toCents(slip.paid)) {
        throw refuse("CONFLICT", `${rs(slip.paid)} is already paid, so the amount can't be less. Take the rest off next month's pay.`);
      }

      await tx
        .update(salarySlips)
        .set({
          days: String(days),
          earned: fromCents(earned),
          pf: fromCents(cuts.pf),
          esi: fromCents(cuts.esi),
          professionalTax: fromCents(cuts.professionalTax),
          tds: fromCents(cuts.tds),
          advance: fromCents(advance),
          change: fromCents(change),
          changeReason: reason,
          net: fromCents(net),
        })
        .where(eq(salarySlips.id, slip.id));
      const { here, elsewhere } = advanceEffects(b, moves, slip.month, slip.id);
      const why =
        reason ??
        (days !== Number(slip.days) ? `${days} days worked` : advance !== wasAdvance ? `Advance taken back: ${rs(advance)}` : "Back to the normal amount");
      await writeLedger(tx, b, actor.userId, [
        { staffId: slip.staffId, kind: "month_changed", due: net - toCents(slip.net), advance: -here, month: slip.month, note: why, slipId: slip.id },
        ...elsewhere,
      ]);
      return OK;
    });
  }

  /** Put this slip's share of each advance back, then take the new total, oldest advance first. */
  private async retakeAdvance(
    tx: Tx,
    b: Branch,
    actor: PayActor,
    slip: typeof salarySlips.$inferSelect,
    name: string,
    total: bigint,
  ) {
    const returns = await tx.select().from(staffAdvanceReturns).where(eq(staffAdvanceReturns.slipId, slip.id));
    const shareOf = (id: string) => toCents(returns.find((r) => r.advanceId === id)?.amount ?? "0");
    const advances = (await advancesWhere(tx, b, eq(staffAdvances.staffId, slip.staffId)))
      .filter((a) => a.closedReason === null)
      .map((a) => ({ ...a, room: toCents(a.owed) + shareOf(a.id) }));
    // What a closed advance took here stays taken.
    const fixed = returns
      .filter((r) => !advances.some((a) => a.id === r.advanceId))
      .reduce((n, r) => n + toCents(r.amount), 0n);
    const spread = total < fixed ? null : spreadAcross(advances.map((a) => ({ id: a.id, owed: a.room })), total - fixed);
    if (!spread) {
      const most = advances.reduce((n, a) => n + a.room, fixed);
      throw refuse("BAD_REQUEST", total < fixed ? `${rs(fixed)} was taken back for an advance that is now closed.` : `${name} owes ${rs(most)} in advances. Take back that much or less.`);
    }
    const moves: { advance: { id: string; schoolId: string; staffId: string }; amount: bigint }[] = [];
    for (const a of advances) {
      const now = spread.find((s) => s.id === a.id)?.amount ?? 0n;
      if (now === shareOf(a.id)) continue;
      moves.push({ advance: a, amount: now - shareOf(a.id) });
      await tx
        .insert(staffAdvanceReturns)
        .values({
          organizationId: b.organizationId,
          schoolId: a.schoolId,
          advanceId: a.id,
          slipId: slip.id,
          amount: fromCents(now),
          returnedOn: payDate(slip.month),
          createdBy: actor.userId,
        })
        .onConflictDoUpdate({
          target: [staffAdvanceReturns.advanceId, staffAdvanceReturns.slipId],
          set: { amount: fromCents(now) },
        });
    }
    return moves;
  }

  /** Hold someone's pay with a reason, or let it go (`reason: null`). Held pay is still owed. */
  async holdSlip(scope: DataScope, actor: PayActor, slipId: string, reason: string | null) {
    const b = branchOf(scope);
    return locked(b, async (tx) => {
      const slip = await this.slipFor(tx, b, slipId);
      assertNotOwn(await personIn(tx, b, slip.staffId, actor.userId), actor);
      if (reason && toCents(slip.paid) >= toCents(slip.net)) {
        throw refuse("CONFLICT", "This is already paid, so there is nothing to hold.");
      }
      await tx
        .update(salarySlips)
        .set({ heldAt: reason ? new Date() : null, heldReason: reason })
        .where(eq(salarySlips.id, slip.id));
      return OK;
    });
  }

  // -------------------------------------------------------------------------
  // The monthly job
  // -------------------------------------------------------------------------

  /** Every branch with a month whose day has come. One branch failing never stops the rest. */
  async runDueSweep(only?: { schoolId: string }): Promise<{ added: number; failed: number; summary: string }> {
    const today = todayInIst();
    const branches = await db
      .select({
        organizationId: payrollSettings.organizationId,
        schoolId: payrollSettings.schoolId,
        firstMonth: payrollSettings.firstMonth,
        dueDay: payrollSettings.dueDay,
      })
      .from(payrollSettings)
      .where(only ? eq(payrollSettings.schoolId, only.schoolId) : undefined);
    const months = await db.select({ schoolId: payrollMonths.schoolId, month: payrollMonths.month }).from(payrollMonths);
    const have = new Set(months.map((m) => `${m.schoolId}|${m.month}`));
    let added = 0;
    let failed = 0;
    let people = 0;
    for (const b of branches) {
      if (monthsDue(b.firstMonth, b.dueDay, today).every((m) => have.has(`${b.schoolId}|${m}`))) continue;
      try {
        const result = await this.addDueMonths({ organizationId: b.organizationId, schoolId: b.schoolId, classId: null, sectionId: null });
        added += result.months.length;
        people += result.people;
      } catch (err) {
        failed += 1;
        console.error(`[payroll] adding months failed for school ${b.schoolId}:`, err);
      }
    }
    return { added, failed, summary: `${added} pay month(s) added for ${people} people, ${failed} failed` };
  }
}

export const payrollService = new PayrollService();
