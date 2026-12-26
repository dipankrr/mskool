import type { DataScope } from "@repo/authz";
import type {
  AddToMonthInput,
  ChangeSlipInput,
  SalaryHistoryRow,
  SalaryPreview,
  SetSalaryInput,
  StartPayrollInput,
  UpdatePayrollSettingsInput,
} from "@repo/contracts";
import { db } from "@repo/db";
import {
  payrollAnswers,
  payrollLines,
  payrollMonths,
  payrollSettings,
  payrollWays,
  salaryOpeningDues,
  salarySlips,
  staffAdvanceReturns,
  staffAdvances,
  staffSalaries,
} from "@repo/db/schema";
import { and, eq, gte, inArray, isNotNull, isNull } from "drizzle-orm";

import { todayInIst } from "./enrollment-status";
import { fromCents, toCents } from "./fees-maths";
import { draftFor, withoutSlip } from "./payroll-draft";
import { addArrears, arrearsOf } from "./payroll-arrears";
import { dayName } from "./payroll-full-maths";
import { checkQuotes } from "./payroll-check";
import { addSlips } from "./payroll-slips";
import { attendanceSettings } from "./staff-attendance-store";
import { inForce, monthsDue, monthStart, payFor, shiftMonth, spreadAcross, suspendedIn, type PayMonth } from "./payroll-maths";
import {
  addedMonths,
  advanceEffects,
  advancesWhere,
  asMaths,
  assertNotOwn,
  branchOf,
  inBranch,
  liveSlip,
  locked,
  payDate,
  payOutTypes,
  peopleOf,
  personIn,
  quotesFor,
  twoSums,
  requireSettings,
  rs,
  salariesOf,
  settingsOf,
  standing,
  wayChangesFrom,
  wayOn,
  writeLedger,
  type Branch,
  type LedgerLine,
  type PayActor,
  type PersonFact,
  type Quote,
  type Reader,
  type Settings,
  type Standing,
  type Tx,
} from "./payroll-store";
import { refuse } from "./service-error";
import { trackedNow } from "./payroll-changed";

const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export const monthName = (m: PayMonth): string => MONTH_NAMES[Number(m.slice(5, 7)) - 1] ?? m;

const OK = { ok: true as const };
/** An old advance comes back a bit a month, or all at once when no amount was typed. */
const backEachMonth = (p: { advanceOwed: string; advanceMonthly?: string }): string => {
  const each = toCents(p.advanceMonthly ?? "0");
  return each > 0n && each < toCents(p.advanceOwed) ? fromCents(each) : p.advanceOwed;
};
type Changed = Quote & { change?: { amount: bigint; reason: string | null } };

/**
 * A day rate, or "not paid here", covers whole months: days worked aren't
 * split between two rates, so a change part way through would pay some of them
 * wrongly. Only a monthly salary is worked out by the part of the month.
 */
function splitsMonth(rows: readonly SalaryHistoryRow[], changed: string): boolean {
  const oldest = [...rows].reverse();
  return oldest.some((row, i) => {
    const was = oldest[i - 1];
    if (!was || row.effectiveFrom.endsWith("-01") || (row.effectiveFrom !== changed && was.effectiveFrom !== changed)) return false;
    return row.payKind !== "monthly" || was.payKind === "daily";
  });
}

/** Tracked months whose day has come, in order. A full month in between has to be finalised first. */
function dueToAdd(settings: Settings, at: Standing): PayMonth[] {
  const out: PayMonth[] = [];
  for (const month of monthsDue(at.open, settings.dueDay, todayInIst())) {
    if (wayOn(at.ways, month) === "full") break;
    out.push(month);
  }
  return out;
}

/**
 * PAYROLL, THE MONTH (ADR-088): starting payroll, salaries, adding a month's
 * pay as due, and changing one person's month. Money going out is
 * payroll-money.service; reading it all back is payroll-books.service.
 *
 * Months here are the "just track payments" way of running payroll (rules T1
 * to T12): absence never changes pay, and nothing needs finalising. The other
 * way is payroll-run.service (ADR-091). Settings and salaries serve both.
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
      if (input.way === "full") await tx.insert(payrollWays).values({ ...b, fromMonth: input.firstMonth, way: "full", createdBy: actor.userId });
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
      if (input.way === "track") {
        for (const month of monthsDue(input.firstMonth, input.dueDay, todayInIst())) await this.addMonth(tx, b, actor, month);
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

  async updateSettings(scope: DataScope, actor: PayActor, input: UpdatePayrollSettingsInput) {
    const b = branchOf(scope);
    return locked(b, async (tx) => {
      const current = await requireSettings(tx, b);
      const at = await standing(tx, b, current);
      const firstMonth = input.firstMonth ?? current.firstMonth;
      if (firstMonth !== current.firstMonth) {
        if (at.latest) throw refuse("CONFLICT", "A month has already been added, so the first month can't change.");
        this.checkFirstMonth(firstMonth);
      }
      if (input.unpaidFrom === "attendance" && !(await attendanceSettings(tx, b))) {
        throw refuse("CONFLICT", "Staff attendance isn't started in this branch yet, so unpaid days have to be typed.");
      }
      if (input.unusedLeaveTypeId && !(await payOutTypes(tx, b)).some((t) => t.id === input.unusedLeaveTypeId)) {
        throw refuse("NOT_FOUND", "That leave type isn't used any more. Open the page again.");
      }
      await tx
        .update(payrollSettings)
        .set({
          firstMonth,
          dueDay: input.dueDay ?? current.dueDay,
          dayBasis: input.dayBasis ?? current.dayBasis,
          unpaidFrom: input.unpaidFrom ?? current.unpaidFrom,
          unusedLeaveTypeId: input.unusedLeaveTypeId === undefined ? current.unusedLeaveTypeId : input.unusedLeaveTypeId,
        })
        .where(inBranch(payrollSettings, b));

      // T11: only from a month that hasn't started, or from the first one while nothing is added.
      const from = wayChangesFrom({ ...current, firstMonth }, at);
      if (input.way && input.way !== wayOn(at.ways, from)) {
        if (input.way === "track") {
          const [waiting] = await tx
            .select({ id: payrollLines.id })
            .from(payrollLines)
            .where(and(inBranch(payrollLines, b), gte(payrollLines.month, from), isNull(payrollLines.removedAt)))
            .limit(1);
          if (waiting) throw refuse("CONFLICT", `Amounts are waiting for ${monthName(from)}. Remove them first. You can change each person's amount once payments are only tracked.`);
        }
        await tx
          .insert(payrollWays)
          .values({ ...b, fromMonth: from, way: input.way, createdBy: actor.userId })
          .onConflictDoUpdate({ target: [payrollWays.schoolId, payrollWays.fromMonth], set: { way: input.way, createdBy: actor.userId, updatedAt: new Date() } });
      }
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

  private async checkSalary(tx: Reader, b: Branch, actor: PayActor, input: SetSalaryInput): Promise<PersonFact> {
    const person = await personIn(tx, b, input.staffId, actor.userId);
    assertNotOwn(person, actor);
    if (person.leftOn && input.effectiveFrom > person.leftOn) throw refuse("BAD_REQUEST", `${person.name} left before that date.`);
    const cuts = toCents(input.pf) + toCents(input.esi) + toCents(input.professionalTax) + toCents(input.tds);
    if (input.payKind === "monthly" && cuts > toCents(input.amount)) throw refuse("BAD_REQUEST", "PF and tax come to more than the salary.");
    if (splitsMonth(await this.salariesWith(tx, b, input), input.effectiveFrom)) {
      throw refuse("BAD_REQUEST", "Start this from the 1st of a month. Only a monthly salary can change part way through one.");
    }
    return person;
  }

  /**
   * A first salary, a raise, or a correction. Months already added keep what
   * they have (rule S3). With full payroll the difference goes into the open
   * month as a line; when the school only tracks, the answer names the newest
   * month so the screen can say it stays. Someone a tracked month was waiting
   * on is added to it at once.
   */
  async setSalary(scope: DataScope, actor: PayActor, input: SetSalaryInput) {
    const b = branchOf(scope);
    return locked(b, async (tx) => {
      const person = await this.checkSalary(tx, b, actor, input);
      const settings = await settingsOf(tx, b);
      const at = settings ? await standing(tx, b, settings) : null;
      const before = (await salariesOf(tx, b, [person.staffId])).get(person.staffId) ?? [];
      const after = await this.salariesWith(tx, b, input);
      const { lines: late, stuck } = settings && at?.way === "full" ? await arrearsOf(tx, b, settings, at, person, input.effectiveFrom, before, after) : { lines: [], stuck: null };
      if (stuck) throw refuse("CONFLICT", `${person.name}'s pay for ${monthName(stuck)} is already final, so how they are paid can't change there. Start it from 1 ${monthName(at!.open)}.`);
      await this.writeSalaries(tx, b, actor, input.effectiveFrom, [input]);
      await this.forgetDays(tx, b, actor, input, before, after);
      if (late.length) await addArrears(tx, b, actor.userId, person.staffId, at!.open, late.map((l) => ({ ...l, note: `${monthName(l.month)}, salary from ${dayName(input.effectiveFrom)}` })));
      const arrears = late.length ? { month: at!.open, amount: fromCents(late.reduce((n, l) => n + l.amount, 0n)) } : null;

      const latest = at?.latest;
      if (!latest || at.way === "full") return { keptMonth: null, addedTo: null, arrears };
      const [has] = await tx
        .select({ id: salarySlips.id })
        .from(salarySlips)
        .where(and(eq(salarySlips.staffId, person.staffId), liveSlip, eq(salarySlips.month, latest.month)));
      if (has) return { keptMonth: input.effectiveFrom.slice(0, 7) <= latest.month ? latest.month : null, addedTo: null, arrears };
      if (latest.way === "full" || person.schoolId !== b.schoolId || suspendedIn(person, latest.month)) return { keptMonth: null, addedTo: null, arrears };
      const added = await this.addPeople(tx, b, actor, latest.month, await quotesFor(tx, b, latest.month, [person]));
      return { keptMonth: null, addedTo: added ? latest.month : null, arrears };
    });
  }

  /** What setSalary would do to pay, before it does it. Nothing is saved. */
  async previewSalary(scope: DataScope, actor: PayActor, input: SetSalaryInput): Promise<SalaryPreview> {
    const b = branchOf(scope);
    const settings = await settingsOf(db, b);
    if (!settings) return { draft: null, arrears: null };
    const [person, at] = await Promise.all([personIn(db, b, input.staffId, actor.userId), standing(db, b, settings)]);
    if (at.way !== "full") return { draft: null, arrears: null };
    const [rows, after] = await Promise.all([salariesOf(db, b, [input.staffId]), this.salariesWith(db, b, input)]);
    const [{ lines: arrears }, now, next] = await Promise.all([
      arrearsOf(db, b, settings, at, person, input.effectiveFrom, rows.get(input.staffId) ?? [], after),
      draftFor(db, b, settings, at.open, [person]),
      draftFor(db, b, settings, at.open, [person], new Map([[person.staffId, after]])),
    ]);
    const late = arrears.reduce((n, l) => n + l.amount, 0n);
    const [before] = now.people;
    const [then] = next.people;
    const netOf = (d: typeof before) => (d?.pay ? d.pay.net : null);
    // What earlier lines already take beyond the pay eats into the new line first.
    const net = then?.pay ? then.pay.net - then.pay.figures.short + late : null;
    return {
      draft: before || then ? { month: at.open, before: netOf(before) === null ? null : fromCents(netOf(before)!), after: net === null ? null : fromCents(net > 0n ? net : 0n) } : null,
      arrears: late ? { month: at.open, amount: fromCents(late) } : null,
    };
  }

  /** Their salaries as they would be with this one saved, newest first. */
  private async salariesWith(tx: Reader, b: Branch, input: SetSalaryInput): Promise<SalaryHistoryRow[]> {
    const now = (await salariesOf(tx, b, [input.staffId])).get(input.staffId) ?? [];
    const row: SalaryHistoryRow = { ...input, id: input.staffId, note: null, by: null };
    return [...now.filter((r) => r.effectiveFrom !== input.effectiveFrom), row].sort((x, y) => y.effectiveFrom.localeCompare(x.effectiveFrom));
  }

  /**
   * Days typed for an open month mean days absent on a salary and days worked
   * on a day rate, so a change from one to the other forgets them.
   */
  private async forgetDays(tx: Tx, b: Branch, actor: PayActor, input: SetSalaryInput, before: readonly SalaryHistoryRow[], after: readonly SalaryHistoryRow[]) {
    const typed = await tx
      .select({ id: payrollAnswers.id, month: payrollAnswers.month })
      .from(payrollAnswers)
      .where(and(eq(payrollAnswers.organizationId, b.organizationId), eq(payrollAnswers.staffId, input.staffId), gte(payrollAnswers.month, input.effectiveFrom.slice(0, 7)), isNotNull(payrollAnswers.typedDays)));
    const kindIn = (rows: readonly SalaryHistoryRow[], month: PayMonth) => inForce(rows.map(asMaths), month).at(-1)?.payKind;
    const gone = typed.filter((t) => kindIn(before, t.month) !== kindIn(after, t.month));
    if (gone.length) await tx.update(payrollAnswers).set({ typedDays: null, updatedBy: actor.userId }).where(inArray(payrollAnswers.id, gone.map((t) => t.id)));
  }

  // -------------------------------------------------------------------------
  // Adding a month
  // -------------------------------------------------------------------------

  /** Slips for everyone whose pay can be worked out, twice the same. Anyone else stays on the month's waiting list. */
  private async addPeople(tx: Tx, b: Branch, actor: PayActor | null, month: PayMonth, all: readonly Changed[], days?: number): Promise<number> {
    const wrong = await checkQuotes(tx, b, month, all, days);
    const quotes = all.filter((q) => !wrong.has(q.person.staffId));
    const added = await addSlips(
      tx,
      b,
      actor?.userId ?? null,
      month,
      quotes.flatMap(({ person, pay, change }) => {
        if (!pay) return [];
        const more = change?.amount ?? 0n;
        const reason = [pay.changeReason, change?.reason].filter(Boolean).join(", ").slice(0, 255) || null;
        return [{ person, figures: pay.figures, advances: pay.advances, change: pay.change + more, changeReason: reason, net: pay.net + more }];
      }),
    );
    // A cut that was more than the pay carries on into the next month.
    const over = quotes.filter((q) => q.pay && q.pay.over > 0n);
    if (over.length) {
      await tx.insert(payrollLines).values(
        over.map(({ person, pay }) => ({
          ...b,
          staffId: person.staffId,
          month: shiftMonth(month, 1),
          kind: "one_time" as const,
          label: (pay!.changeReason ?? "Left over").slice(0, 60),
          note: `Left over from ${monthName(month)}`,
          amount: fromCents(-pay!.over),
          createdBy: actor?.userId ?? null,
        })),
      );
    }
    return added;
  }

  private async addMonth(tx: Tx, b: Branch, actor: PayActor | null, month: PayMonth): Promise<number> {
    await tx.insert(payrollMonths).values({ ...b, month, addedBy: actor?.userId ?? null });
    // A suspended person waits: the office decides what they get (rule A14).
    const people = (await withoutSlip(tx, b, month, "")).filter((p) => !suspendedIn(p, month));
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
      const months = dueToAdd(settings, await standing(tx, b, settings));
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
      const at = await standing(tx, b, settings);
      const [latest, next] = [at.latest?.month, at.open];
      if (at.way === "full") throw refuse("CONFLICT", `${monthName(next)} runs on full payroll, so it is finalised instead.`);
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
      const added = (await addedMonths(tx, b)).find((m) => m.month === input.month);
      if (!added) throw refuse("CONFLICT", `${month} hasn't been added yet.`);
      if (added.way === "full") throw refuse("CONFLICT", `Finalise ${person.name}'s pay for ${month} instead.`);
      if (!(await withoutSlip(tx, b, input.month, actor.userId)).some((p) => p.staffId === person.staffId)) {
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
      const done = await this.addPeople(tx, b, actor, input.month, [{ ...quote, change: { amount, reason: amount ? input.reason! : null } }], input.days);
      if (!done) throw refuse("CONFLICT", twoSums(person.name, month));
      return OK;
    });
  }

  /** Days worked can't be more than the days they were employed that month. */
  private checkDays(days: number, person: PersonFact, month: PayMonth) {
    const asked = payFor({
      month,
      joinedOn: person.joinedOn,
      leftOn: person.leftOn,
      away: person.away,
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
    const [slip] = await tx.select().from(salarySlips).where(and(eq(salarySlips.id, slipId), liveSlip, inBranch(salarySlips, b)));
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
      if (slip.detail) throw refuse("CONFLICT", `${monthName(slip.month)} is finalised. Add a line to the next month instead.`);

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
      // Their last day or joining date changed after this was added. A new amount is typed for the days as they are
      // now, so the slip follows them, and a bonus already on it stays a bonus (T5).
      const [now] = input.amount === undefined || slip.payKind !== "monthly" ? [] : await trackedNow(tx, b, [slip]);
      if (now) ({ days, earned, cuts } = now);
      const beforeAdvance = earned - cuts.pf - cuts.esi - cuts.professionalTax - cuts.tds;

      const wasAdvance = toCents(slip.advance);
      const advance = input.advance !== undefined ? toCents(input.advance) : wasAdvance < beforeAdvance ? wasAdvance : beforeAdvance;
      if (advance > beforeAdvance) throw refuse("BAD_REQUEST", `That takes back more than the pay of ${rs(beforeAdvance)}.`);
      const moves = advance === wasAdvance ? [] : await this.retakeAdvance(tx, b, actor, slip, person.name, advance);

      const base = beforeAdvance - advance;
      const kept = base + toCents(slip.change);
      const net = input.amount !== undefined ? toCents(input.amount) : kept > 0n ? kept : 0n;
      const change = net - base;
      const bonus = now && change === toCents(slip.change) ? slip.changeReason : null;
      const reason = change === 0n ? null : bonus || input.reason || (change === toCents(slip.change) ? slip.changeReason : null);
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
        (now ? input.reason : null) ??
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
      if (reason && slip.detail) throw refuse("CONFLICT", `${monthName(slip.month)} is finalised. Someone is held while it is a draft.`);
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
  async runDueSweep(only?: readonly string[]): Promise<{ added: number; failed: number; summary: string }> {
    const today = todayInIst();
    const branches = await db
      .select({
        organizationId: payrollSettings.organizationId,
        schoolId: payrollSettings.schoolId,
        firstMonth: payrollSettings.firstMonth,
        dueDay: payrollSettings.dueDay,
      })
      .from(payrollSettings)
      .where(only ? inArray(payrollSettings.schoolId, [...only]) : undefined);
    const months = await db.select({ schoolId: payrollMonths.schoolId, month: payrollMonths.month }).from(payrollMonths).where(isNull(payrollMonths.reopenedAt));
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
