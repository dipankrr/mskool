import type { DataScope } from "@repo/authz";
import type {
  FeeDocument,
  MySalary,
  PayrollInfo,
  PayrollLedgerLinesInput,
  PayrollMonth,
  PayrollWaiting,
  SalaryPaymentRow,
} from "@repo/contracts";
import { db } from "@repo/db";
import {
  orgRolePermissions,
  payrollLedgerEntries,
  roleAssignments,
  salaryPayments,
  salarySlips,
  staffAdvances,
  user,
} from "@repo/db/schema";
import { and, asc, desc, eq, gt, gte, inArray, isNull, like, lte, ne, or, sql, type SQL } from "drizzle-orm";

import { todayInIst } from "./enrollment-status";
import { feeDocumentsService } from "./fee-documents.service";
import { fromCents, toCents } from "./fees-maths";
import { dueDateOf, monthEnd, monthsDue, monthStart, shiftMonth, usualPay, yearOf } from "./payroll-maths";
import { renderPersonLedger, renderSlips } from "./payroll-documents";
import { refuse } from "./service-error";
import { staffOfUser } from "./staff-attendance-store";
import {
  addedMonths,
  advancesWhere,
  asMaths,
  branchOf,
  duesOf,
  inBranch,
  peopleOf,
  personIn,
  quotesFor,
  requireSettings,
  salariesOf,
  salaryOn,
  settingsOf,
  toSlip,
  type AdvanceFact,
  type Branch,
  type PersonFact,
} from "./payroll-store";

const total = (amounts: readonly string[]) => fromCents(amounts.reduce((n, a) => n + toCents(a), 0n));
const distinct = (ids: readonly string[]) => new Set(ids).size;
/** Contract rows carry no branch id; the facts do. */
const bare = ({ schoolId: _s, ...person }: PersonFact) => person;
const bareAdvance = ({ schoolId: _s, ...advance }: AdvanceFact) => advance;

/** Lines that set where a person starts, rather than pay earned here. */
const OPENING = ["opening_due", "opening_due_changed", "opening_due_closed"] as const;
const PAY = ["month_added", "month_changed"] as const;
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
    const settings = await settingsOf(db, b);
    if (!settings) return { today, settings: null, latestMonth: null, nextMonth: null, overdueMonths: [], duePeople: 0, waiting: 0 };
    const months = (await addedMonths(db, b)).map((m) => m.month);
    const latestMonth = months.at(-1) ?? null;
    const next = latestMonth ? shiftMonth(latestMonth, 1) : settings.firstMonth;
    const [dues, waiting] = await Promise.all([
      duesOf(db, b, latestMonth),
      latestMonth ? this.waitingFor(b, latestMonth, "") : Promise.resolve([]),
    ]);
    return {
      today,
      settings,
      latestMonth,
      nextMonth: { month: next, dueOn: dueDateOf(next, settings.dueDay) },
      overdueMonths: monthsDue(settings.firstMonth, settings.dueDay, today).filter((m) => !months.includes(m)),
      duePeople: distinct(dues.map((d) => d.staffId)),
      waiting: waiting.length,
    };
  }

  /** Who an added month is still waiting on, with what they would get. */
  private async waitingFor(b: Branch, month: string, userId: string): Promise<PayrollWaiting[]> {
    const people = await peopleOf(db, b, userId);
    if (!people.length) return [];
    const has = await db
      .select({ staffId: salarySlips.staffId })
      .from(salarySlips)
      .where(and(eq(salarySlips.organizationId, b.organizationId), eq(salarySlips.month, month), inArray(salarySlips.staffId, people.map((p) => p.staffId))));
    const done = new Set(has.map((h) => h.staffId));
    const quotes = await quotesFor(db, b, month, people.filter((p) => !done.has(p.staffId)));
    return quotes.flatMap(({ person, result, pay }): PayrollWaiting[] => {
      const row = { staffId: person.staffId, rate: null, maxDays: null, net: pay ? fromCents(pay.net) : null };
      if (result.state === "no_salary") return [{ ...row, reason: "no_salary" }];
      if (result.state === "needs_days") return [{ ...row, reason: "needs_days", rate: fromCents(result.rate), maxDays: result.maxDays }];
      if (result.state !== "ready") return [];
      return [{ ...row, reason: person.suspended ? "suspended" : "ready" }];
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
    const latestMonth = (await addedMonths(db, b)).at(-1)?.month ?? null;
    const [slips, latestSlips, dues, advances, waiting] = await Promise.all([
      db
        .select()
        .from(salarySlips)
        .where(and(inBranch(salarySlips, b), gte(salarySlips.month, `${year}-04`), lte(salarySlips.month, `${year + 1}-03`)))
        .orderBy(asc(salarySlips.month)),
      latestMonth
        ? db.select({ net: salarySlips.net, paid: salarySlips.paid }).from(salarySlips).where(and(inBranch(salarySlips, b), eq(salarySlips.month, latestMonth)))
        : Promise.resolve([]),
      duesOf(db, b, latestMonth),
      advancesWhere(db, b, and(eq(staffAdvances.schoolId, b.schoolId), isNull(staffAdvances.closedAt))!),
      latestMonth ? this.waitingFor(b, latestMonth, userId) : Promise.resolve([]),
    ]);
    const open = advances.filter((a) => toCents(a.owed) > 0n);
    const named = [...slips, ...dues].map((r) => r.staffId);
    const inYear = new Set(named);
    const people = (await peopleOf(db, b, userId, named)).filter(
      (p) => inYear.has(p.staffId) || (p.schoolId === b.schoolId && (p.leftOn === null || p.leftOn >= monthStart(settings.firstMonth))),
    );
    return {
      year,
      years: this.yearsOf(settings.firstMonth),
      people: people.map(bare),
      slips: slips.map(toSlip),
      latest: latestMonth
        ? {
            month: latestMonth,
            net: total(latestSlips.map((s) => s.net)),
            paid: total(latestSlips.map((s) => s.paid)),
            people: latestSlips.length,
            paidPeople: latestSlips.filter((s) => toCents(s.paid) >= toCents(s.net)).length,
            waiting,
          }
        : null,
      dues,
      advancesOwed: total(open.map((a) => a.owed)),
      advancesPeople: distinct(open.map((a) => a.staffId)),
    };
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
   * shows what it would add if it were added today.
   */
  async month(scope: DataScope, userId: string, input: { month?: string }): Promise<PayrollMonth> {
    const b = branchOf(scope);
    const settings = await requireSettings(db, b);
    const added = await addedMonths(db, b);
    const latest = added.at(-1)?.month ?? null;
    const next = latest ? shiftMonth(latest, 1) : settings.firstMonth;
    const months = [...added.map((m) => m.month), next];
    const month = input.month && months.includes(input.month) ? input.month : (latest ?? next);
    const row = added.find((m) => m.month === month);

    const base = {
      month,
      added: Boolean(row),
      addedOn: row ? new Date(row.addedAt.getTime() + 330 * 60_000).toISOString().slice(0, 10) : null,
      byItself: Boolean(row && row.addedBy === null),
      dueOn: dueDateOf(month, settings.dueDay),
      isLatest: month === latest,
      months,
    };
    const dues = await duesOf(db, b, latest);
    const earlier = { earlierDue: total(dues.map((d) => d.left)), earlierPeople: distinct(dues.map((d) => d.staffId)) };

    if (!row) {
      const people = (await peopleOf(db, b, userId)).filter((p) => p.leftOn === null || p.leftOn >= monthStart(month));
      const waiting = await this.waitingFor(b, month, userId);
      return { ...base, people: people.map(bare), slips: [], usual: await this.usualFor(b, people, month), waiting, payments: [], ...earlier };
    }

    const [slips, waiting, payments] = await Promise.all([
      db.select().from(salarySlips).where(and(inBranch(salarySlips, b), eq(salarySlips.month, month))),
      this.waitingFor(b, month, userId),
      this.paymentsWhere(and(inBranch(salaryPayments, b), eq(salarySlips.month, month))!),
    ]);
    const ids = new Set([...slips.map((s) => s.staffId), ...waiting.map((w) => w.staffId)]);
    const people = (await peopleOf(db, b, userId, [...ids])).filter((p) => ids.has(p.staffId));
    return { ...base, people: people.map(bare), slips: slips.map(toSlip), usual: await this.usualFor(b, people, month), waiting, payments, ...earlier };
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
    const latest = (await addedMonths(db, b)).at(-1)?.month ?? null;
    const [dues, advances] = await Promise.all([
      duesOf(db, b, latest),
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
      db.select().from(salarySlips).where(and(inBranch(salarySlips, b), eq(salarySlips.staffId, staffId))).orderBy(desc(salarySlips.month)),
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
      .select({ entry: e, by: user.name, count: sql<number>`count(*) over ()::int` })
      .from(e)
      .leftJoin(user, eq(user.id, e.createdBy))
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
      lines: rows.map(({ entry: l, by }) => {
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
          slipId: l.slipId,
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
      db.select().from(salarySlips).where(and(inBranch(salarySlips, b), inArray(salarySlips.id, [...slipIds]))),
      this.paymentsWhere(and(inBranch(salaryPayments, b), inArray(salaryPayments.slipId, [...slipIds]), isNull(salaryPayments.cancelledAt))!),
      feeDocumentsService.schoolHeading(scope),
    ]);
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
    const [slips, payments, advances, dues] = await Promise.all([
      db
        .select()
        .from(salarySlips)
        .where(and(eq(salarySlips.organizationId, organizationId), eq(salarySlips.staffId, me.staffId)))
        .orderBy(desc(salarySlips.month)),
      this.paymentsWhere(and(eq(salaryPayments.organizationId, organizationId), eq(salaryPayments.staffId, me.staffId), isNull(salaryPayments.cancelledAt))!),
      advancesWhere(db, me.branch, and(eq(staffAdvances.staffId, me.staffId), isNull(staffAdvances.closedAt))!),
      duesOf(db, me.branch, null, me.staffId),
    ]);
    return {
      months: slips.map((row) => {
        const slip = toSlip(row);
        return slip.held
          ? { month: slip.month, slip: null, payments: [] }
          : { month: slip.month, slip, payments: payments.filter((p) => p.slipId === slip.id).map((p) => ({ ...p, by: null })) };
      }),
      advanceOwed: total(advances.map((a) => a.owed)),
      oldDue: total(dues.filter((d) => d.kind === "opening").map((d) => d.left)),
    };
  }

  async printMine(organizationId: string, userId: string, slipId: string): Promise<FeeDocument> {
    const me = await staffOfUser(db, organizationId, userId);
    const [slip] = me
      ? await db
          .select({ schoolId: salarySlips.schoolId, heldAt: salarySlips.heldAt })
          .from(salarySlips)
          .where(and(eq(salarySlips.organizationId, organizationId), eq(salarySlips.id, slipId), eq(salarySlips.staffId, me.staffId)))
      : [];
    if (!slip || slip.heldAt) throw refuse("NOT_FOUND", "That slip isn't ready.");
    return this.printSlips({ organizationId, schoolId: slip.schoolId, classId: null, sectionId: null }, userId, [slipId]);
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
