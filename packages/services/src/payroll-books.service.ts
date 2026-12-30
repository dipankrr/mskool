import type { DataScope } from "@repo/authz";
import type {
  FeeDocument,
  MySalary,
  PayrollInfo,
  PayrollLedgerLinesInput,
  PayrollMonth,
  PayrollSettlement,
  PayrollWaiting,
  SalaryPaymentRow,
} from "@repo/contracts";
import { db } from "@repo/db";
import {
  orgRolePermissions,
  payrollAnswers,
  payrollLedgerEntries,
  payrollLines,
  payrollMonths,
  roleAssignments,
  salaryPayments,
  salarySlips,
  staffAdvances,
  user,
} from "@repo/db/schema";
import { and, asc, desc, eq, gt, gte, inArray, isNull, like, lte, ne, or, sql, type SQL } from "drizzle-orm";

import { todayInIst } from "./enrollment-status";
import { attendanceSettings, staffOfUser } from "./staff-attendance-store";
import { feeDocumentsService } from "./fee-documents.service";
import { fromCents, toCents } from "./fees-maths";
import { dueDateOf, monthEnd, monthsDue, monthStart, shiftMonth, suspendedIn, usualPay, yearOf } from "./payroll-maths";
import { renderPersonLedger, renderSettlement, renderSlips } from "./payroll-documents";
import { changedBefore, changedInTracked, LOOK_BACK, missedBefore } from "./payroll-changed";
import { checkQuotes } from "./payroll-check";
import { checked, draftFor, draftSlip, draftView, openDraft, withoutSlip } from "./payroll-draft";
import { refuse } from "./service-error";
import {
  addedMonths,
  advancesWhere,
  asMaths,
  branchOf,
  duesOf,
  inBranch,
  linesOf,
  liveSlip,
  openAdvances,
  payOutTypes,
  peopleOf,
  personIn,
  quotesFor,
  requireSettings,
  salariesOf,
  salaryOn,
  settingsOf,
  standing,
  toLine,
  toSlip,
  wayChangesFrom,
  wayOn,
  type AdvanceFact,
  type Branch,
  type PersonFact,
  type Quote,
  type Settings,
  type Standing,
} from "./payroll-store";

const total = (amounts: readonly string[]) => fromCents(amounts.reduce((n, a) => n + toCents(a), 0n));
const distinct = (ids: readonly string[]) => new Set(ids).size;
/** Contract rows carry no branch id; the facts do. */
const bare = ({ schoolId: _s, away: _a, suspensions: _n, moves: _m, ...person }: PersonFact) => person;
/** On a month's page "suspended" is about that month, not about today. */
const bareIn = (month: string) => (person: PersonFact) => ({ ...bare(person), suspended: suspendedIn(person, month) });
const bareAdvance = ({ schoolId: _s, ...advance }: AdvanceFact) => advance;

/** A tracked month nobody added yet, as the slip it would be. */
function quoteSlip({ person, pay }: Quote, month: string): PayrollSettlement["slip"] {
  if (!pay) return null;
  const { figures: f, advance, change, changeReason, net } = pay;
  return {
    staffId: person.staffId,
    month,
    payKind: f.payKind,
    salary: fromCents(f.salary),
    days: f.days,
    daysInMonth: f.daysInMonth,
    earned: fromCents(f.earned),
    pf: fromCents(f.pf),
    esi: fromCents(f.esi),
    professionalTax: fromCents(f.professionalTax),
    tds: fromCents(f.tds),
    advance: fromCents(advance),
    change: fromCents(change),
    changeReason,
    net: fromCents(net),
    paid: "0.00",
    left: fromCents(net),
    held: false,
    heldReason: null,
    detail: null,
  };
}

/** Lines that set where a person starts, rather than pay earned here. */
const OPENING = ["opening_due", "opening_due_changed", "opening_due_closed"] as const;
const PAY = ["month_added", "month_changed", "month_reopened"] as const;
const PAYMENTS = ["payment", "payment_cancelled"] as const;
const ADVANCES = ["advance_opening", "advance_given", "advance_taken_back", "advance_returned", "advance_closed"] as const;

const kindIn = (kinds: readonly (typeof payrollLedgerEntries.kind.enumValues)[number][]) => inArray(payrollLedgerEntries.kind, [...kinds]);
const sumWhen = (column: typeof payrollLedgerEntries.dueChange, when: SQL) =>
  sql<string>`coalesce(sum(${column}) filter (where ${when}), 0)::text`;

/**
 * PAYROLL, READ BACK (ADR-088): the screens and the printed papers. Nothing
 * here writes. Years run April to March.
 */
export class PayrollBooksService {
  /** Where payroll stands. Every payroll page asks this first. */
  async info(scope: DataScope): Promise<PayrollInfo> {
    const b = branchOf(scope);
    const today = todayInIst();
    const [settings, attendance, payOut] = await Promise.all([settingsOf(db, b), attendanceSettings(db, b), payOutTypes(db, b)]);
    const here = { today, attendanceOn: attendance !== null, payOutTypes: payOut };
    if (!settings) return { ...here, settings: null, latestMonth: null, nextMonth: null, overdueMonths: [], duePeople: 0 };
    const at = await standing(db, b, settings);
    const from = wayChangesFrom(settings, at);
    const later = wayOn(at.ways, from);
    const dues = await duesOf(db, b, at.current);
    return {
      ...here,
      settings: {
        firstMonth: settings.firstMonth,
        dueDay: settings.dueDay,
        way: at.way,
        nextWay: later !== at.way ? { way: later, month: from } : null,
        wayChangesFrom: from,
        dayBasis: settings.dayBasis,
        unpaidFrom: attendance ? settings.unpaidFrom : "typed",
        unusedLeaveTypeId: settings.unusedLeaveTypeId,
      },
      latestMonth: at.latest?.month ?? null,
      nextMonth: { month: at.open, dueOn: at.way === "full" ? monthEnd(at.open) : dueDateOf(at.open, settings.dueDay), way: at.way },
      overdueMonths: at.way === "track" ? monthsDue(at.open, settings.dueDay, today).filter((m) => wayOn(at.ways, m) === "track") : [],
      duePeople: distinct(dues.map((d) => d.staffId)),
    };
  }

  /** The number beside the month in the menu. Its own read, because it works out everybody's pay and no page needs it. */
  async waitingCount(scope: DataScope): Promise<number> {
    const b = branchOf(scope);
    const settings = await settingsOf(db, b);
    if (!settings) return 0;
    const at = await standing(db, b, settings);
    // A draft is only worth a number once somebody can act on it.
    if (at.canFinalise) return openDraft(db, b, settings, at, "").then((d) => Math.max(1, d.view.toFix));
    return at.latest ? this.leftOut(b, settings, at.latest, "").then((w) => w.count) : 0;
  }

  /** Who has no slip in an added month: waiting to be added when the school tracks, to be finalised when it doesn't. */
  private async leftOut(b: Branch, settings: Settings, row: Standing["months"][number], userId: string) {
    if (row.way === "track") {
      const waiting = await this.waitingFor(b, row.month, userId);
      return { waiting, draft: null, count: waiting.length };
    }
    const draft = await checked(db, b, settings, row.month, await draftFor(db, b, settings, row.month, await withoutSlip(db, b, row.month, userId)));
    return { waiting: [], draft, count: draft.people.filter((d) => !d.answer?.heldReason).length };
  }

  private async waitingFor(b: Branch, month: string, userId: string): Promise<PayrollWaiting[]> {
    const people = await withoutSlip(db, b, month, userId);
    const off = people.filter((p) => suspendedIn(p, month));
    const [quotes, worked] = await Promise.all([quotesFor(db, b, month, people), quotesFor(db, b, month, off.map((p) => ({ ...p, away: [...p.away, ...p.suspensions] })))]);
    const wrong = await checkQuotes(db, b, month, quotes);
    const stoppedOf = ({ person, pay }: Quote) => {
      if (!pay) return null;
      const lost = pay.figures.earned - (worked.find((q) => q.person.staffId === person.staffId)?.pay?.figures.earned ?? 0n);
      return fromCents(lost < pay.net ? lost : pay.net);
    };
    return quotes.flatMap((quote): PayrollWaiting[] => {
      const { person, result, pay } = quote;
      const row = { staffId: person.staffId, rate: null, maxDays: null, net: pay ? fromCents(pay.net) : null, stopped: null };
      if (result.state === "no_salary") return [{ ...row, reason: "no_salary" }];
      if (result.state === "needs_days") return [{ ...row, reason: "needs_days", rate: fromCents(result.rate), maxDays: result.maxDays }];
      if (result.state !== "ready") return [];
      if (wrong.has(person.staffId)) return [{ ...row, reason: "mismatch" }];
      return [suspendedIn(person, month) ? { ...row, reason: "suspended", stopped: stoppedOf(quote) } : { ...row, reason: "ready" }];
    });
  }

  /** The years there is anything to show for, oldest first. The current one is always there. */
  private yearsOf(firstMonth: string): number[] {
    const last = yearOf(todayInIst().slice(0, 7));
    const first = Math.min(yearOf(firstMonth), last);
    return Array.from({ length: last - first + 1 }, (_, i) => first + i);
  }

  /** Overview: the newest month, what is owed from before it, and the year grid. */
  async home(scope: DataScope, userId: string, input: { year?: number }) {
    const b = branchOf(scope);
    const settings = await requireSettings(db, b);
    const year = input.year ?? yearOf(todayInIst().slice(0, 7));
    const at = await standing(db, b, settings);
    const latestMonth = at.latest?.month ?? null;
    const begun = at.way === "full" && monthStart(at.open) <= todayInIst();
    const [slips, latestSlips, unpaid, advances, left, draft] = await Promise.all([
      db
        .select()
        .from(salarySlips)
        .where(and(inBranch(salarySlips, b), liveSlip, gte(salarySlips.month, `${year}-04`), lte(salarySlips.month, `${year + 1}-03`)))
        .orderBy(asc(salarySlips.month)),
      latestMonth
        ? db.select({ net: salarySlips.net, paid: salarySlips.paid, heldAt: salarySlips.heldAt, detail: salarySlips.detail }).from(salarySlips).where(and(inBranch(salarySlips, b), liveSlip, eq(salarySlips.month, latestMonth)))
        : Promise.resolve([]),
      this.unpaid(b, at),
      advancesWhere(db, b, and(eq(staffAdvances.schoolId, b.schoolId), isNull(staffAdvances.closedAt))!),
      at.latest ? this.leftOut(b, settings, at.latest, userId) : null,
      begun ? openDraft(db, b, settings, at, userId) : null,
    ]);
    // In a full month, what is on hold is shown beside the total, never inside it (D11).
    const dues = unpaid.filter((d) => d.month === null || d.month < (at.current ?? ""));
    const counted = latestSlips.filter((s) => !(s.heldAt && s.detail));
    const open = advances.filter((a) => toCents(a.owed) > 0n);
    const named = [...slips, ...unpaid].map((r) => r.staffId);
    const inYear = new Set(named);
    const people = (await peopleOf(db, b, userId, named)).filter(
      (p) => inYear.has(p.staffId) || (p.schoolId === b.schoolId && (p.leftOn === null || p.leftOn >= monthStart(settings.firstMonth))),
    );
    const owedTo = (staffId: string) =>
      unpaid.filter((d) => d.staffId === staffId).reduce((n, d) => n + toCents(d.left), 0n) + (draft?.people.find((d) => d.person.staffId === staffId)?.pay?.net ?? 0n);
    const leavers = people
      .filter((p) => p.leftOn !== null && p.leftOn <= todayInIst())
      .map((p) => ({ staffId: p.staffId, toPay: fromCents(owedTo(p.staffId)) }))
      .filter((l) => toCents(l.toPay) > 0n);
    return {
      year,
      years: this.yearsOf(settings.firstMonth),
      people: people.map(bare),
      slips: slips.map(toSlip),
      latest: latestMonth
        ? {
            month: latestMonth,
            way: at.latest!.way,
            net: total(counted.map((s) => s.net)),
            paid: total(counted.map((s) => s.paid)),
            people: counted.length,
            paidPeople: counted.filter((s) => toCents(s.paid) >= toCents(s.net)).length,
            held: latestSlips.length - counted.length,
            waiting: left?.waiting ?? [],
            leftOut: left?.draft ? left.count : 0,
          }
        : null,
      draft: draft?.view ?? null,
      currentMonth: at.current,
      dues,
      advancesOwed: total(open.map((a) => a.owed)),
      advancesPeople: distinct(open.map((a) => a.staffId)),
      leavers,
    };
  }

  /** Everything the school owes, the newest month too. */
  private unpaid(b: Branch, at: Standing, staffId?: string) {
    return duesOf(db, b, at.latest ? shiftMonth(at.latest.month, 1) : null, staffId);
  }

  private async paymentsWhere(where: SQL): Promise<SalaryPaymentRow[]> {
    const rows = await db
      .select({ payment: salaryPayments, month: salarySlips.month, by: user.name })
      .from(salaryPayments)
      .leftJoin(salarySlips, eq(salarySlips.id, salaryPayments.slipId))
      .leftJoin(user, eq(user.id, salaryPayments.createdBy))
      .where(where)
      .orderBy(desc(salaryPayments.paidOn), desc(salaryPayments.id));
    return rows.map(({ payment: p, month, by }) => ({
      id: p.id,
      slipId: p.slipId,
      openingDueId: p.openingDueId,
      month,
      amount: p.amount,
      paidOn: p.paidOn,
      mode: p.mode,
      reference: p.reference,
      by,
      cancelled: p.cancelledAt !== null,
      cancelReason: p.cancelReason,
    }));
  }

  /**
   * One month. An added month shows its slips. The next one, not added yet,
   * shows what it would add if it were added today; with full payroll that is
   * its draft. A finalised month keeps a draft for whoever it left out.
   */
  async month(scope: DataScope, userId: string, input: { month?: string }): Promise<PayrollMonth> {
    const b = branchOf(scope);
    const settings = await requireSettings(db, b);
    const at = await standing(db, b, settings);
    const months = [...at.months.map((m) => m.month), at.open];
    const month = input.month && months.includes(input.month) ? input.month : (at.current ?? at.open);
    const row = at.months.find((m) => m.month === month);
    const way = row?.way ?? at.way;

    const base = {
      month,
      added: Boolean(row),
      addedOn: row ? new Date(row.addedAt.getTime() + 330 * 60_000).toISOString().slice(0, 10) : null,
      byItself: Boolean(row && row.addedBy === null),
      dueOn: way === "full" ? monthEnd(month) : dueDateOf(month, settings.dueDay),
      isLatest: Boolean(row) && month === at.current,
      way,
      by: row?.by ?? null,
      draft: null,
      reopen: null,
      next: null,
      changed: [],
      months,
    };
    const dues = await duesOf(db, b, at.current);
    const earlier = {
      earlierDue: total(dues.map((d) => d.left)),
      earlierPeople: distinct(dues.map((d) => d.staffId)),
      earlier: [...new Set(dues.map((d) => d.staffId))].map((staffId) => ({ staffId, left: total(dues.filter((d) => d.staffId === staffId).map((d) => d.left)) })),
    };

    if (!row && way === "full") {
      const [draft, days, missed] = await Promise.all([openDraft(db, b, settings, at, userId), changedBefore(db, b, settings, at), missedBefore(db, b, settings, at)]);
      const changed = [...missed, ...days];
      const inDraft = draft.people.map((d) => d.person);
      // Someone it is about may have no pay this month, and still needs a name on the screen.
      const others = (await peopleOf(db, b, userId, changed.map((x) => x.staffId))).filter((p) => changed.some((x) => x.staffId === p.staffId) && !inDraft.some((d) => d.staffId === p.staffId));
      const people = [...inDraft, ...others];
      return { ...base, draft: draft.view, changed, people: people.map(bareIn(month)), slips: [], usual: await this.usualFor(b, people, month), waiting: [], payments: [], ...earlier };
    }
    if (!row) {
      const people = (await peopleOf(db, b, userId)).filter((p) => p.leftOn === null || p.leftOn >= monthStart(month));
      const waiting = await this.waitingFor(b, month, userId);
      return { ...base, people: people.map(bareIn(month)), slips: [], usual: await this.usualFor(b, people, month), waiting, payments: [], ...earlier };
    }

    const newest = month === at.latest?.month;
    // A school that only tracks from here still has to see what its last full months got wrong.
    const correcting = newest && at.months.slice(-LOOK_BACK).some((m) => m.way === "full");
    const [slips, { waiting, draft }, payments, lines] = await Promise.all([
      db.select().from(salarySlips).where(and(inBranch(salarySlips, b), liveSlip, eq(salarySlips.month, month))),
      this.leftOut(b, settings, row, userId),
      this.paymentsWhere(and(inBranch(salaryPayments, b), eq(salarySlips.month, month))!),
      correcting
        ? db.select().from(payrollLines).where(and(inBranch(payrollLines, b), eq(payrollLines.month, at.open), isNull(payrollLines.removedAt))).orderBy(asc(payrollLines.id))
        : [],
    ]);
    const missed = at.way === "track" && newest ? await missedBefore(db, b, settings, at, true) : [];
    // With full payroll running, the open month names the older ones.
    const older = newest ? await changedBefore(db, b, settings, at, at.way === "full" ? month : undefined) : [];
    const paid = slips.some((s) => toCents(s.paid) > 0n);
    const ids = new Set([...slips, ...waiting, ...lines, ...missed, ...older].map((s) => s.staffId).concat(draft?.people.map((d) => d.person.staffId) ?? []));
    const people = (await peopleOf(db, b, userId, [...ids])).filter((p) => ids.has(p.staffId));
    return {
      ...base,
      people: people.map(bareIn(month)),
      slips: slips.map(toSlip),
      usual: await this.usualFor(b, people, month),
      waiting,
      payments,
      changed: [...missed, ...(way === "track" ? await changedInTracked(db, b, slips) : []), ...older],
      draft: draft ? draftView(settings, at, month, draft) : null,
      reopen: way !== "full" ? null : month !== at.latest?.month ? "later" : paid ? "paid" : "yes",
      next: correcting && (way === "full" || older.length || lines.length) ? { month: at.open, lines: lines.map(toLine) } : null,
      ...earlier,
    };
  }

  /** What a normal month pays each person, and the date of a raise that fell inside this one. */
  private async usualFor(b: Branch, people: readonly PersonFact[], month: string) {
    const salaries = await salariesOf(db, b, people.map((p) => p.staffId));
    return people.map((p) => {
      const rows = salaries.get(p.staffId) ?? [];
      const now = salaryOn(rows, monthEnd(month));
      const net = now ? usualPay(asMaths(now)) : null;
      const raised = now && now.effectiveFrom > monthStart(month) && rows.some((r) => r.effectiveFrom < now.effectiveFrom);
      return { staffId: p.staffId, net: net === null ? null : fromCents(net), raisedOn: raised ? now.effectiveFrom : null };
    });
  }

  async dues(scope: DataScope, userId: string) {
    const b = branchOf(scope);
    const at = await standing(db, b, await requireSettings(db, b));
    const [dues, advances] = await Promise.all([
      duesOf(db, b, at.current),
      advancesWhere(db, b, and(eq(staffAdvances.schoolId, b.schoolId), isNull(staffAdvances.closedAt))!),
    ]);
    return {
      people: (await peopleOf(db, b, userId, dues.map((d) => d.staffId))).map(bare),
      dues,
      advancesOwed: total(advances.map((a) => a.owed)),
    };
  }

  /** Everyone on the branch's staff, with the salary in force and any raise typed ahead. */
  async salaries(scope: DataScope, userId: string) {
    const b = branchOf(scope);
    const today = todayInIst();
    const people = await peopleOf(db, b, userId);
    const salaries = await salariesOf(db, b, people.map((p) => p.staffId));
    const lists = people.map((p) => salaries.get(p.staffId) ?? []);
    return {
      people: people.map(bare),
      current: lists.flatMap((rows) => salaryOn(rows, today) ?? []),
      upcoming: lists.flatMap((rows) => rows.filter((r) => r.effectiveFrom > today).at(-1) ?? []),
    };
  }

  async advances(scope: DataScope, userId: string) {
    const b = branchOf(scope);
    const [settings, months, advances] = await Promise.all([
      requireSettings(db, b),
      addedMonths(db, b),
      advancesWhere(db, b, eq(staffAdvances.schoolId, b.schoolId)),
    ]);
    const latest = months.at(-1)?.month;
    return {
      people: (await peopleOf(db, b, userId, advances.map((a) => a.staffId))).map(bare),
      advances: advances.map(bareAdvance).reverse(),
      nextMonth: latest ? shiftMonth(latest, 1) : settings.firstMonth,
    };
  }

  /** One person: salary history, every month, what is owed and what they owe. */
  async person(scope: DataScope, userId: string, staffId: string) {
    const b = branchOf(scope);
    const person = await personIn(db, b, staffId, userId);
    const latest = (await addedMonths(db, b)).at(-1)?.month ?? null;
    const [salaries, slips, dues, payments, advances] = await Promise.all([
      salariesOf(db, b, [staffId]),
      db.select().from(salarySlips).where(and(inBranch(salarySlips, b), liveSlip, eq(salarySlips.staffId, staffId))).orderBy(desc(salarySlips.month)),
      // Everything unpaid, the newest month too: on a person's page it is all owed.
      duesOf(db, b, latest ? shiftMonth(latest, 1) : null, staffId),
      this.paymentsWhere(and(inBranch(salaryPayments, b), eq(salaryPayments.staffId, staffId))!),
      advancesWhere(db, b, and(eq(staffAdvances.schoolId, b.schoolId), eq(staffAdvances.staffId, staffId))!),
    ]);
    const rows = salaries.get(staffId) ?? [];
    const now = salaryOn(rows, todayInIst());
    const usual = now ? usualPay(asMaths(now)) : null;
    return {
      person: bare(person),
      salaries: rows,
      usual: usual === null ? null : fromCents(usual),
      slips: slips.map(toSlip),
      dues,
      payments,
      advances: advances.map(bareAdvance),
    };
  }

  // -------------------------------------------------------------------------
  // The ledger (rules B1 to B13)
  // -------------------------------------------------------------------------

  /** The four figures of `owed at the start + pay added - paid = salary due`, and the advance. */
  private totalsSelect(year: number) {
    const e = payrollLedgerEntries;
    const before = sql`${e.entryDate} < ${`${year}-04-01`}`;
    return {
      start: sumWhen(e.dueChange, sql`${before} or ${kindIn(OPENING)}`),
      added: sumWhen(e.dueChange, sql`not ${before} and ${kindIn(PAY)}`),
      // Paying takes away from what is owed; people read it as an amount paid.
      paid: sql<string>`(0 - coalesce(sum(${e.dueChange}) filter (where not ${before} and ${kindIn(PAYMENTS)}), 0))::text`,
      due: sql<string>`coalesce(sum(${e.dueChange}), 0)::text`,
      advance: sql<string>`coalesce(sum(${e.advanceChange}), 0)::text`,
    };
  }

  private upTo(b: Branch, year: number, staffId?: string) {
    return and(
      inBranch(payrollLedgerEntries, b),
      lte(payrollLedgerEntries.entryDate, `${year + 1}-03-31`),
      staffId ? eq(payrollLedgerEntries.staffId, staffId) : undefined,
    );
  }

  async ledgerPeople(scope: DataScope, userId: string, input: { year?: number }) {
    const b = branchOf(scope);
    const settings = await requireSettings(db, b);
    const year = input.year ?? yearOf(todayInIst().slice(0, 7));
    const rows = await db
      .select({ staffId: payrollLedgerEntries.staffId, ...this.totalsSelect(year) })
      .from(payrollLedgerEntries)
      .where(this.upTo(b, year))
      .groupBy(payrollLedgerEntries.staffId);
    const ids = new Set(rows.map((r) => r.staffId));
    const sum = (key: "start" | "added" | "paid" | "due" | "advance") => total(rows.map((r) => r[key]));
    return {
      year,
      years: this.yearsOf(settings.firstMonth),
      people: (await peopleOf(db, b, userId, [...ids])).filter((p) => ids.has(p.staffId)).map(bare),
      totals: { start: sum("start"), added: sum("added"), paid: sum("paid"), due: sum("due"), advance: sum("advance") },
      rows,
    };
  }

  /**
   * The lines themselves. For one person every line of the year comes, oldest
   * first with a running balance; for the school they are paged, newest first.
   */
  async ledgerLines(scope: DataScope, userId: string, input: PayrollLedgerLinesInput) {
    const b = branchOf(scope);
    const settings = await requireSettings(db, b);
    const year = input.year ?? yearOf(todayInIst().slice(0, 7));
    const e = payrollLedgerEntries;
    if (input.staffId) await personIn(db, b, input.staffId, userId);
    const upTo = this.upTo(b, year, input.staffId);
    const kinds = { all: undefined, pay: kindIn([...PAY, ...OPENING]), payments: kindIn(PAYMENTS), advances: or(kindIn(ADVANCES), ne(e.advanceChange, "0")) }[input.show];
    const inYear = and(upTo, gte(e.entryDate, `${year}-04-01`), kinds);

    const [totalsRow] = await db.select(this.totalsSelect(year)).from(e).where(upTo);
    const query = db
      .select({ entry: e, by: user.name, voided: salarySlips.voidedAt, count: sql<number>`count(*) over ()::int` })
      .from(e)
      .leftJoin(user, eq(user.id, e.createdBy))
      .leftJoin(salarySlips, eq(salarySlips.id, e.slipId))
      .where(inYear);
    const rows = input.staffId
      ? await query.orderBy(asc(e.entryDate), asc(e.id))
      : await query.orderBy(desc(e.entryDate), desc(e.id)).limit(input.pageSize).offset((input.page - 1) * input.pageSize);

    let opening: { due: string; advance: string } | null = null;
    if (input.staffId) {
      const [before] = await db
        .select({ due: sql<string>`coalesce(sum(${e.dueChange}), 0)::text`, advance: sql<string>`coalesce(sum(${e.advanceChange}), 0)::text` })
        .from(e)
        .where(and(inBranch(e, b), eq(e.staffId, input.staffId), sql`${e.entryDate} < ${`${year}-04-01`}`));
      opening = { due: total([before!.due]), advance: total([before!.advance]) };
    }
    let due = opening ? toCents(opening.due) : 0n;
    let advance = opening ? toCents(opening.advance) : 0n;
    const ids = new Set(rows.map((r) => r.entry.staffId));
    if (input.staffId) ids.add(input.staffId);
    return {
      year,
      years: this.yearsOf(settings.firstMonth),
      people: (await peopleOf(db, b, userId, [...ids])).filter((p) => ids.has(p.staffId)).map(bare),
      totals: {
        start: total([totalsRow!.start]),
        added: total([totalsRow!.added]),
        paid: total([totalsRow!.paid]),
        due: total([totalsRow!.due]),
        advance: total([totalsRow!.advance]),
      },
      opening,
      total: rows[0]?.count ?? 0,
      lines: rows.map(({ entry: l, by, voided }) => {
        due += toCents(l.dueChange);
        advance += toCents(l.advanceChange);
        return {
          id: l.id,
          staffId: l.staffId,
          kind: l.kind,
          date: l.entryDate,
          month: l.month,
          dueChange: l.dueChange,
          advanceChange: l.advanceChange,
          note: l.note,
          // A reopened month's old slip is kept for the record, not to open.
          slipId: voided ? null : l.slipId,
          by,
          due: opening && input.show === "all" ? fromCents(due) : null,
          advance: opening && input.show === "all" ? fromCents(advance) : null,
        };
      }),
    };
  }

  // -------------------------------------------------------------------------
  // Who can see salaries (rule W2)
  // -------------------------------------------------------------------------

  async access(scope: DataScope) {
    const b = branchOf(scope);
    const rows = await db
      .select({ userId: roleAssignments.userId, name: user.name, role: roleAssignments.roleType, permission: orgRolePermissions.permission })
      .from(roleAssignments)
      .innerJoin(user, eq(user.id, roleAssignments.userId))
      .innerJoin(
        orgRolePermissions,
        and(
          eq(orgRolePermissions.organizationId, roleAssignments.organizationId),
          eq(orgRolePermissions.roleType, roleAssignments.roleType),
          like(orgRolePermissions.permission, "payroll:%"),
        ),
      )
      .where(
        and(
          eq(roleAssignments.organizationId, b.organizationId),
          inArray(roleAssignments.scopeId, [b.organizationId, b.schoolId]),
          isNull(roleAssignments.revokedAt),
          or(isNull(roleAssignments.expiresAt), gt(roleAssignments.expiresAt, new Date())),
        ),
      )
      .orderBy(asc(user.name));
    const out = new Map<string, { name: string; role: string; read: boolean; manage: boolean; pay: boolean }>();
    for (const r of rows) {
      const key = `${r.userId}|${r.role}`;
      const line = out.get(key) ?? { name: r.name, role: r.role, read: false, manage: false, pay: false };
      const action = r.permission.split(":")[1];
      if (action === "read" || action === "manage" || action === "pay") line[action] = true;
      out.set(key, line);
    }
    return [...out.values()].sort((x, y) => Number(y.role === "org_admin") - Number(x.role === "org_admin"));
  }

  // -------------------------------------------------------------------------
  // Paper
  // -------------------------------------------------------------------------

  async printSlips(scope: DataScope, userId: string, slipIds: readonly string[]): Promise<FeeDocument> {
    const b = branchOf(scope);
    const [slips, payments, heading] = await Promise.all([
      db.select().from(salarySlips).where(and(inBranch(salarySlips, b), liveSlip, inArray(salarySlips.id, [...slipIds]))),
      this.paymentsWhere(and(inBranch(salaryPayments, b), inArray(salaryPayments.slipId, [...slipIds]), isNull(salaryPayments.cancelledAt))!),
      feeDocumentsService.schoolHeading(scope),
    ]);
    if (!slips.length) throw refuse("NOT_FOUND", "Those slips were not found. Refresh the page and try again.");
    const people = await peopleOf(db, b, userId, slips.map((s) => s.staffId));
    return renderSlips(
      heading,
      people.flatMap((person) =>
        slips
          .filter((s) => s.staffId === person.staffId)
          .sort((x, y) => x.month.localeCompare(y.month))
          .map((s) => ({ person, slip: toSlip(s), payments: payments.filter((p) => p.slipId === s.id).reverse() })),
      ),
    );
  }

  /** My own slips. Found from the login, across the branches they worked in. */
  async mine(organizationId: string, userId: string): Promise<MySalary | null> {
    const me = await staffOfUser(db, organizationId, userId);
    if (!me || !(await settingsOf(db, me.branch))) return null;
    const [slips, payments, advances, dues, heldBack] = await Promise.all([
      db
        .select()
        .from(salarySlips)
        .where(and(eq(salarySlips.organizationId, organizationId), liveSlip, eq(salarySlips.staffId, me.staffId)))
        .orderBy(desc(salarySlips.month)),
      this.paymentsWhere(and(eq(salaryPayments.organizationId, organizationId), eq(salaryPayments.staffId, me.staffId), isNull(salaryPayments.cancelledAt))!),
      advancesWhere(db, me.branch, and(eq(staffAdvances.staffId, me.staffId), isNull(staffAdvances.closedAt))!),
      duesOf(db, me.branch, null, me.staffId),
      this.heldBack(organizationId, me.staffId),
    ]);
    const ready = slips.map((row) => {
      const slip = toSlip(row);
      return slip.held
        ? { month: slip.month, slip: null, payments: [] }
        : { month: slip.month, slip, payments: payments.filter((p) => p.slipId === slip.id).map((p) => ({ ...p, by: null })) };
    });
    const missing = heldBack.filter((month) => !slips.some((s) => s.month === month)).map((month) => ({ month, slip: null, payments: [] }));
    return {
      months: [...ready, ...missing].sort((x, y) => y.month.localeCompare(x.month)),
      advanceOwed: total(advances.map((a) => a.owed)),
      oldDue: total(dues.filter((d) => d.kind === "opening").map((d) => d.left)),
    };
  }

  /** Months that are final for the school while this person was held without a slip. They see "not ready yet" (W8). */
  private async heldBack(organizationId: string, staffId: string): Promise<string[]> {
    const rows = await db
      .select({ month: payrollAnswers.month })
      .from(payrollAnswers)
      .innerJoin(payrollMonths, and(eq(payrollMonths.schoolId, payrollAnswers.schoolId), eq(payrollMonths.month, payrollAnswers.month), isNull(payrollMonths.reopenedAt)))
      .where(and(eq(payrollAnswers.organizationId, organizationId), eq(payrollAnswers.staffId, staffId), sql`${payrollAnswers.heldReason} is not null`));
    return rows.map((r) => r.month);
  }

  async printMine(organizationId: string, userId: string, slipId: string): Promise<FeeDocument> {
    const me = await staffOfUser(db, organizationId, userId);
    const [slip] = me
      ? await db
          .select({ schoolId: salarySlips.schoolId, heldAt: salarySlips.heldAt })
          .from(salarySlips)
          .where(and(eq(salarySlips.organizationId, organizationId), eq(salarySlips.id, slipId), liveSlip, eq(salarySlips.staffId, me.staffId)))
      : [];
    if (!slip || slip.heldAt) throw refuse("NOT_FOUND", "That slip isn't ready.");
    return this.printSlips({ organizationId, schoolId: slip.schoolId, classId: null, sectionId: null }, userId, [slipId]);
  }

  /**
   * The final settlement (D7): their last month, what is still unpaid from
   * before it, and the advance they still owe. Before the last month is final
   * it shows the draft, so the office can check it with them.
   */
  async settlement(scope: DataScope, userId: string, staffId: string): Promise<PayrollSettlement> {
    const b = branchOf(scope);
    const settings = await requireSettings(db, b);
    const [person, at] = await Promise.all([personIn(db, b, staffId, userId), standing(db, b, settings)]);
    if (!person.leftOn) throw refuse("CONFLICT", `${person.name} hasn't left, so there is nothing to settle.`);
    const month = person.leftOn.slice(0, 7);
    const [unpaid, advances, theirs, waiting, days] = await Promise.all([
      this.unpaid(b, at, staffId),
      openAdvances(db, b, [staffId]),
      db.select().from(salarySlips).where(and(eq(salarySlips.organizationId, b.organizationId), liveSlip, eq(salarySlips.staffId, staffId))),
      // Typed for the open month, which comes after their last one.
      month < at.open ? linesOf(db, b, at.open, [staffId]) : [],
      changedBefore(db, b, settings, at),
    ]);
    const paidFor = theirs.find((s) => s.month === month);
    const recent = new Set(at.months.slice(-LOOK_BACK).map((m) => m.month));
    const tracked = await changedInTracked(db, b, theirs.filter((s) => s.schoolId === b.schoolId && recent.has(s.month)));
    const row = paidFor?.schoolId === b.schoolId ? paidFor : undefined;
    let slip: PayrollSettlement["slip"] = row ? toSlip(row) : null;
    // Not in the books yet, or entered after their last month was done.
    if (!paidFor && month >= settings.firstMonth) {
      if ((at.months.find((m) => m.month === month)?.way ?? wayOn(at.ways, month)) === "full") {
        const [draft] = (await draftFor(db, b, settings, month, [person])).people;
        slip = draft ? draftSlip(draft, month) : null;
      } else {
        const [quote] = await quotesFor(db, b, month, [person]);
        slip = quote ? quoteSlip(quote, month) : null;
      }
    }
    const dues = unpaid.filter((d) => d.id !== row?.id);
    const owed = total((advances.get(staffId) ?? []).map((a) => a.owed));
    const advanceOwed = toCents(owed) - (row || !slip ? 0n : toCents(slip.advance));
    return {
      person: bare(person),
      month,
      slip,
      slipId: row?.id ?? null,
      finalised: Boolean(row),
      dues,
      waiting,
      changed: [...days.filter((x) => x.staffId === staffId), ...tracked].map(({ month: m, amount }) => ({ month: m, amount })),
      advanceOwed: fromCents(advanceOwed),
      total: fromCents(waiting.reduce((n, l) => n + toCents(l.amount), 0n) + (slip ? toCents(slip.left) : 0n) + dues.reduce((n, d) => n + toCents(d.left), 0n) - advanceOwed),
      paysUnusedLeave: settings.unusedLeaveTypeId !== null,
    };
  }

  async printSettlement(scope: DataScope, userId: string, staffId: string): Promise<FeeDocument> {
    const [settlement, heading] = await Promise.all([this.settlement(scope, userId, staffId), feeDocumentsService.schoolHeading(scope)]);
    return renderSettlement(heading, settlement);
  }

  async printLedger(scope: DataScope, userId: string, input: { staffId: string; year?: number }): Promise<FeeDocument> {
    const [ledger, heading] = await Promise.all([
      this.ledgerLines(scope, userId, { year: input.year, staffId: input.staffId, show: "all", page: 1, pageSize: 500 }),
      feeDocumentsService.schoolHeading(scope),
    ]);
    return renderPersonLedger(heading, { ...ledger, person: ledger.people[0]!, today: todayInIst() });
  }
}

export const payrollBooksService = new PayrollBooksService();
