import { atSchoolLevel } from "./academic.service";
import { ENROLLED_STATUSES, todayInIst } from "./enrollment-status";
import { dueNowAnchorMonth, FEE_MONTH, feesDashboardService } from "./fees-dashboard.service";
import { feeHeldSql } from "./fees-hold";
import { daysInMonth, fromCents, isoOf, monthKey, monthsBetween, parseIso, toCents } from "./fees-maths";
import { scopeWhere, type DataScope, type ScopeColumns } from "@repo/authz";
import type { FeeMonthClass, FeeMonthClassInput, FeeMonthReport, FeeMonthReportInput } from "@repo/contracts";
import { db } from "@repo/db";
import {
  classes,
  feeHeads,
  feeInstallments,
  feePayments,
  feeRefunds,
  financialTransactions,
  guardians,
  openingBalances,
  paymentAllocations,
  sections,
  studentEnrollments,
  studentGuardians,
  students,
  user,
} from "@repo/db/schema";
import { and, asc, desc, eq, inArray, isNull, sql, type SQL } from "drizzle-orm";

/**
 * THE MONTHLY FEE REPORT (ADR-117): what came in during one month, and what
 * parents owed when it ended. Every figure is worked out from stored rows; no
 * report is saved.
 *
 * Money stays in the month it moved. A receipt undone in December leaves
 * November as it was and comes off December. What is owed is read as it stood on
 * the month's last day the same way: receipts up to that day, less what had been
 * undone or refunded by then. The fees themselves are today's (a price corrected
 * later is corrected in the past month too).
 */

const columns = (table: { organizationId: ScopeColumns["organizationId"]; schoolId: ScopeColumns["schoolId"] }): ScopeColumns => ({
  organizationId: table.organizationId,
  schoolId: table.schoolId,
});
const ENROLLMENT_SCOPE: ScopeColumns = {
  ...columns(studentEnrollments),
  classId: studentEnrollments.classId,
  sectionId: studentEnrollments.sectionId,
};

/** The day a receipt was undone, or null while it stands. */
const UNDONE_ON = sql<string | null>`(case when ${feePayments.paymentStatus} in ('bounced', 'reversed', 'cancelled')
  then (coalesce(${feePayments.statusUpdatedAt}, ${feePayments.updatedAt}) at time zone 'Asia/Kolkata')::date end)`;

/**
 * Money that did arrive. A cheque, draft or bank transfer waits until it is
 * marked cleared, so one that bounced never counted, on either side; a cancelled
 * receipt never did. A UPI payment marked bounced had counted when it was taken.
 */
const COUNTED = sql<boolean>`(${feePayments.paymentStatus} in ('cleared', 'reversed')
  or (${feePayments.paymentStatus} = 'bounced' and ${feePayments.paymentMode} not in ('cheque', 'dd', 'neft_rtgs')))`;

const studentName = (r: { firstName: string | null; middleName: string | null; lastName: string | null }) =>
  [r.firstName, r.middleName, r.lastName].filter(Boolean).join(" ");
const money = (value: string | null | undefined) => fromCents(toCents(value ?? "0"));
const cents = (value: string | null | undefined) => toCents(value ?? "0");
const total = (values: Iterable<bigint>) => [...values].reduce((a, b) => a + b, 0n);
const lastDay = (month: string) => {
  const { year, month: m } = parseIso(`${month}-01`);
  return isoOf(year, m, daysInMonth(year, m));
};
const dayBefore = (iso: string) => new Date(Date.parse(`${iso}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);

type Session = { id: string; schoolId: string; startDate: string; endDate: string };
/** Money a refund took back off a due or a previous due, dated. */
type Take = { id: string; on: string; cents: bigint };

export class FeesReportService {
  async month(scopes: DataScope[], input: FeeMonthReportInput, includeHistory: boolean): Promise<FeeMonthReport | null> {
    const session = await feesDashboardService.sessionOf(scopes, input.academicYearId, includeHistory);
    if (!session) return null;
    const today = todayInIst();
    const all = monthsBetween(session.startDate, session.endDate).map((m) => monthKey(m.year, m.month));
    const latest = dueNowAnchorMonth(session);
    const month = input.month && all.includes(input.month) && input.month <= latest ? input.month : latest;
    const running = month === today.slice(0, 7);
    const from = `${month}-01`;
    const to = lastDay(month);
    const school = scopes.map(atSchoolLevel);
    const paymentScope = and(eq(feePayments.academicYearId, session.id), scopeWhere(school, columns(feePayments)));
    const inMonth = sql`${feePayments.paymentDate} between ${from} and ${to}`;
    const enrolled = and(
      eq(studentEnrollments.studentId, feePayments.studentId),
      eq(studentEnrollments.academicYearId, feePayments.academicYearId),
    );
    const person = {
      firstName: students.firstName,
      middleName: students.middleName,
      lastName: students.lastName,
      className: classes.name,
      sectionName: sections.name,
    };

    const [dayRows, refundRows, undoneRows, forRows, whoRows, [waivers], [lateOff], [counter], items] = await Promise.all([
      // Every day of the session by way of paying: the month strip, the day chart and the pace all read this.
      db
        .select({
          date: feePayments.paymentDate,
          mode: feePayments.paymentMode,
          amount: sql<string>`coalesce(sum(${feePayments.totalAmount}) filter (where ${COUNTED}), 0)::text`,
          receipts: sql<number>`(count(*) filter (where ${COUNTED}))::int`,
          waiting: sql<string>`coalesce(sum(${feePayments.totalAmount}) filter (where ${feePayments.paymentStatus} = 'pending'), 0)::text`,
          waitingCount: sql<number>`(count(*) filter (where ${feePayments.paymentStatus} = 'pending'))::int`,
        })
        .from(feePayments)
        .where(paymentScope)
        .groupBy(feePayments.paymentDate, feePayments.paymentMode),
      db
        .select({
          id: feeRefunds.id,
          paymentId: feePayments.id,
          receiptNumber: feePayments.receiptNumber,
          on: feeRefunds.refundDate,
          amount: feeRefunds.refundAmount,
          reason: feeRefunds.reason,
          by: user.name,
          ...person,
        })
        .from(feeRefunds)
        .innerJoin(feePayments, eq(feePayments.id, feeRefunds.originalPaymentId))
        .innerJoin(students, eq(students.id, feePayments.studentId))
        .leftJoin(studentEnrollments, enrolled)
        .leftJoin(classes, eq(classes.id, studentEnrollments.classId))
        .leftJoin(sections, eq(sections.id, studentEnrollments.sectionId))
        .leftJoin(user, eq(user.id, feeRefunds.processedBy))
        .where(paymentScope),
      db
        .select({
          paymentId: feePayments.id,
          receiptNumber: feePayments.receiptNumber,
          on: sql<string>`${UNDONE_ON}::text`,
          amount: feePayments.totalAmount,
          status: feePayments.paymentStatus,
          counted: COUNTED,
          reason: feePayments.statusReason,
          by: user.name,
          ...person,
        })
        .from(feePayments)
        .innerJoin(students, eq(students.id, feePayments.studentId))
        .leftJoin(studentEnrollments, enrolled)
        .leftJoin(classes, eq(classes.id, studentEnrollments.classId))
        .leftJoin(sections, eq(sections.id, studentEnrollments.sectionId))
        .leftJoin(user, eq(user.id, feePayments.statusUpdatedBy))
        .where(and(paymentScope, inArray(feePayments.paymentStatus, ["bounced", "reversed", "cancelled"]))),
      // What the month's receipts were for: which month's fees, and which fee.
      db
        .select({
          feeMonth: FEE_MONTH,
          head: feeHeads.name,
          amount: sql<string>`sum(${paymentAllocations.amountAllocated})::text`,
        })
        .from(feePayments)
        .innerJoin(paymentAllocations, eq(paymentAllocations.paymentId, feePayments.id))
        .innerJoin(feeInstallments, eq(feeInstallments.id, paymentAllocations.installmentId))
        .innerJoin(feeHeads, eq(feeHeads.id, feeInstallments.feeHeadId))
        .where(and(paymentScope, COUNTED, inMonth))
        .groupBy(FEE_MONTH, feeHeads.name),
      db
        .select({
          name: user.name,
          receipts: sql<number>`count(*)::int`,
          cash: sql<string>`coalesce(sum(${feePayments.totalAmount}) filter (where ${feePayments.paymentMode} = 'cash'), 0)::text`,
          other: sql<string>`coalesce(sum(${feePayments.totalAmount}) filter (where ${feePayments.paymentMode} <> 'cash'), 0)::text`,
          fees: sql<string>`coalesce(sum(${feePayments.amount}), 0)::text`,
          late: sql<string>`coalesce(sum(${feePayments.lateFeeAmount}), 0)::text`,
        })
        .from(feePayments)
        .leftJoin(user, eq(user.id, feePayments.collectedBy))
        .where(and(paymentScope, COUNTED, inMonth))
        .groupBy(feePayments.collectedBy, user.name)
        .orderBy(desc(sql`sum(${feePayments.totalAmount})`)),
      db
        .select({
          fees: sql<string>`coalesce(sum(case when ${financialTransactions.direction} = 'debit' then ${financialTransactions.amount} else -${financialTransactions.amount} end), 0)::text`,
        })
        .from(financialTransactions)
        .where(
          and(
            eq(financialTransactions.academicYearId, session.id),
            scopeWhere(school, columns(financialTransactions)),
            eq(financialTransactions.transactionType, "waiver_applied"),
            sql`${financialTransactions.transactionDate} between ${from} and ${to}`,
          ),
        ),
      db
        .select({ lateFees: sql<string>`coalesce(sum(${paymentAllocations.lateFeeWaived}), 0)::text` })
        .from(paymentAllocations)
        .innerJoin(feePayments, eq(feePayments.id, paymentAllocations.paymentId))
        .where(and(paymentScope, inMonth, inArray(feePayments.paymentStatus, ["cleared", "pending"]))),
      db
        .select({ discounts: sql<string>`coalesce(sum(${feePayments.discountAmount}), 0)::text` })
        .from(feePayments)
        .where(and(paymentScope, inMonth, inArray(feePayments.paymentStatus, ["cleared", "pending"]))),
      this.items(session, scopes, month),
    ]);

    // Money that went back, on the day it did. A receipt undone after a refund gives back only the rest.
    const refundedOf = new Map<string, bigint>();
    for (const r of refundRows) refundedOf.set(r.paymentId, (refundedOf.get(r.paymentId) ?? 0n) + cents(r.amount));
    const back: { on: string; cents: bigint }[] = [
      ...refundRows.map((r) => ({ on: r.on, cents: cents(r.amount) })),
      ...undoneRows.filter((r) => r.counted).map((r) => ({ on: r.on, cents: cents(r.amount) - (refundedOf.get(r.paymentId) ?? 0n) })),
    ];
    const between = (rows: { on: string; cents: bigint }[], a: string, b: string) =>
      total(rows.filter((r) => r.on >= a && r.on <= b).map((r) => r.cents));
    const takenIn = dayRows.map((r) => ({ on: r.date, cents: cents(r.amount) }));
    const net = (a: string, b: string) => between(takenIn, a, b) - between(back, a, b);

    const days = new Map<string, FeeMonthReport["days"][number]>();
    const ways = new Map<string, bigint>();
    let waiting = 0n;
    let waitingCount = 0;
    for (const r of dayRows) {
      if (r.date < from || r.date > to) continue;
      waiting += cents(r.waiting);
      waitingCount += r.waitingCount;
      if (cents(r.amount) === 0n) continue;
      const day = days.get(r.date) ?? { date: r.date, receipts: 0, ways: [] };
      day.receipts += r.receipts;
      day.ways.push({ mode: r.mode, amount: money(r.amount) });
      days.set(r.date, day);
      ways.set(r.mode, (ways.get(r.mode) ?? 0n) + cents(r.amount));
    }

    const forMonth = { thisMonth: 0n, older: 0n, ahead: 0n };
    const heads = new Map<string, bigint>();
    for (const r of forRows) {
      const c = cents(r.amount);
      forMonth[r.feeMonth === month ? "thisMonth" : r.feeMonth < month ? "older" : "ahead"] += c;
      heads.set(r.head, (heads.get(r.head) ?? 0n) + c);
    }
    const late = total(whoRows.map((r) => cents(r.late)));
    // A receipt's fees that went on no due of this session paid last session's.
    const lastSession = total(whoRows.map((r) => cents(r.fees))) - total(heads.values());

    const at = all.indexOf(month);
    const before = at > 0 ? all[at - 1]! : null;
    const sameDay = before
      ? running
        ? [`${before}-${today.slice(8, 10)}`, lastDay(before)].sort()[0]!
        : lastDay(before)
      : null;

    const corrections: FeeMonthReport["corrections"] = [
      ...refundRows.map((r) => ({ kind: "refund" as const, counted: true, row: r, cents: cents(r.amount) })),
      ...undoneRows.map((r) => ({
        kind: r.status as "bounced" | "reversed" | "cancelled",
        counted: r.counted,
        row: r,
        cents: cents(r.amount) - (refundedOf.get(r.paymentId) ?? 0n),
      })),
    ]
      .filter((c) => c.row.on >= from && c.row.on <= to)
      .sort((a, b) => b.row.on.localeCompare(a.row.on))
      .map((c) => ({
        kind: c.kind,
        counted: c.counted,
        paymentId: c.row.paymentId,
        receiptNumber: c.row.receiptNumber,
        studentName: studentName(c.row),
        className: c.row.className,
        sectionName: c.row.sectionName,
        amount: fromCents(c.cents),
        reason: c.row.reason,
        by: c.row.by,
        date: c.row.on,
      }));

    const sum = (f: (r: (typeof items)[number]) => string) => total(items.map((r) => cents(f(r))));
    const fees = sum((r) => r.fees);
    const again = sum((r) => r.again);
    const open = sum((r) => r.open);
    const close = sum((r) => r.close);

    return {
      month,
      from,
      to: running && today < to ? today : to,
      running,
      months: all.map((key) => ({ month: key, received: key <= latest ? fromCents(net(`${key}-01`, lastDay(key))) : null })),
      received: {
        net: fromCents(net(from, to)),
        back: fromCents(between(back, from, to)),
        ways: [...ways].map(([mode, amount]) => ({ mode, amount: fromCents(amount) })).sort((a, b) => Number(cents(b.amount) - cents(a.amount))),
        waiting: { count: waitingCount, amount: fromCents(waiting) },
        before: before && sameDay ? { month: before, to: sameDay, net: fromCents(net(`${before}-01`, sameDay)) } : null,
      },
      days: [...days.values()].sort((a, b) => a.date.localeCompare(b.date)),
      paidFor: {
        thisMonth: fromCents(forMonth.thisMonth),
        older: fromCents(forMonth.older),
        lastSession: fromCents(lastSession),
        ahead: fromCents(forMonth.ahead),
        lateFees: fromCents(late),
        heads: [...heads].filter(([, c]) => c > 0n).map(([name, c]) => ({ name, amount: fromCents(c) })).sort((a, b) => Number(cents(b.amount) - cents(a.amount))),
      },
      fees: {
        billed: fromCents(fees),
        discounts: fromCents(sum((r) => r.discounts)),
        left: fromCents(sum((r) => r.left)),
        students: items.reduce((a, r) => a + r.students, 0),
        unpaid: items.reduce((a, r) => a + r.unpaid, 0),
      },
      owed: {
        open: fromCents(open),
        again: fromCents(again),
        paid: fromCents(open + fees + again - close),
        paidBefore: fromCents(sum((r) => r.paidBefore)),
        close: fromCents(close),
      },
      classes: (scopes.every((s) => !s.classId && !s.sectionId) ? items : await this.items(session, scopes, month, true)).map((r) => ({
        classId: r.classId,
        className: r.className,
        fees: money(r.fees),
        left: money(r.left),
        students: r.students,
        unpaid: r.unpaid,
        owed: money(r.close),
      })),
      corrections,
      letOff: { lateFees: money(lateOff?.lateFees), fees: money(waivers?.fees), discounts: money(counter?.discounts) },
      who: whoRows.map((r) => ({ name: r.name, receipts: r.receipts, cash: money(r.cash), other: money(r.other) })),
    };
  }

  /** The students of one class who had not paid a month's fees when it ended, and what is left of it now. */
  async classStudents(scopes: DataScope[], input: FeeMonthClassInput, includeHistory: boolean): Promise<FeeMonthClass | null> {
    const session = await feesDashboardService.sessionOf(scopes, input.academicYearId, includeHistory);
    if (!session) return null;
    const owing = await this.dueRows(session, scopes, input.month);
    const rows = await db
      .select({
        studentId: students.id,
        firstName: students.firstName,
        middleName: students.middleName,
        lastName: students.lastName,
        sectionName: sections.name,
        rollNumber: studentEnrollments.rollNumber,
        here: sql<boolean>`${inArray(studentEnrollments.enrollmentStatus, [...ENROLLED_STATUSES])}`,
        held: feeHeldSql(sql`${studentEnrollments.classId}`, sql`${studentEnrollments.academicYearId}`),
        fees: sql<string>`sum(due.net) filter (where due.kind = 'fee')::text`,
        left: sql<string>`sum(due.l1) filter (where due.kind = 'fee')::text`,
        leftNow: sql<string>`sum(due.now) filter (where due.kind = 'fee')::text`,
      })
      .from(sql`(${owing}) as due`)
      .innerJoin(students, sql`${students.id} = due.student_id`)
      .innerJoin(
        studentEnrollments,
        and(eq(studentEnrollments.studentId, students.id), eq(studentEnrollments.academicYearId, session.id)),
      )
      .leftJoin(sections, eq(sections.id, studentEnrollments.sectionId))
      .where(
        and(
          sql`due.fee_month = ${input.month}`,
          eq(studentEnrollments.classId, input.classId),
          scopeWhere(scopes, ENROLLMENT_SCOPE),
        ),
      )
      .groupBy(students.id, sections.name, studentEnrollments.id)
      .having(sql`sum(due.l1) filter (where due.kind = 'fee') > 0`)
      .orderBy(desc(sql`sum(due.l1) filter (where due.kind = 'fee')`), asc(students.firstName), asc(students.id));

    const parents = rows.length
      ? await db
          .select({
            studentId: studentGuardians.studentId,
            firstName: guardians.firstName,
            lastName: guardians.lastName,
            phone: guardians.phone,
          })
          .from(studentGuardians)
          .innerJoin(guardians, eq(guardians.id, studentGuardians.guardianId))
          .where(and(inArray(studentGuardians.studentId, rows.map((r) => r.studentId)), isNull(studentGuardians.endedOn)))
          .orderBy(desc(studentGuardians.isPrimary), asc(studentGuardians.createdAt))
      : [];
    const parentOf = new Map<string, (typeof parents)[number]>();
    for (const p of parents) if (!parentOf.has(p.studentId)) parentOf.set(p.studentId, p);

    return {
      students: rows.map((r) => {
        const parent = parentOf.get(r.studentId);
        return {
          studentId: r.studentId,
          studentName: studentName(r),
          sectionName: r.sectionName,
          rollNumber: r.rollNumber,
          leftSchool: !r.here,
          held: r.held,
          fees: money(r.fees),
          left: money(r.left),
          leftNow: money(r.leftNow),
          parentName: parent ? [parent.firstName, parent.lastName].filter(Boolean).join(" ") : null,
          parentPhone: parent?.phone ?? null,
        };
      }),
    };
  }

  /**
   * Which due each refund came off. A refund stores only its amount; the order it
   * takes the receipt's lines in is fixed (`heldLines`), so it is walked again here.
   */
  private async takes(session: Session, scopes: DataScope[]): Promise<Take[]> {
    const refunds = await db
      .select({ paymentId: feePayments.id, receiptNumber: feePayments.receiptNumber, on: feeRefunds.refundDate, amount: feeRefunds.refundAmount })
      .from(feeRefunds)
      .innerJoin(feePayments, eq(feePayments.id, feeRefunds.originalPaymentId))
      .where(
        and(
          eq(feePayments.academicYearId, session.id),
          eq(feeRefunds.reopensDues, true),
          // An undone receipt is out of every date after it, refunds and all; before that they still count.
          scopeWhere(scopes.map(atSchoolLevel), columns(feePayments)),
        ),
      )
      .orderBy(asc(feeRefunds.createdAt), asc(feeRefunds.id));
    if (!refunds.length) return [];
    const [onDues, onOpening] = await Promise.all([
      db
        .select({ paymentId: paymentAllocations.paymentId, id: paymentAllocations.installmentId, amount: paymentAllocations.amountAllocated })
        .from(paymentAllocations)
        .innerJoin(feeInstallments, eq(feeInstallments.id, paymentAllocations.installmentId))
        .where(inArray(paymentAllocations.paymentId, [...new Set(refunds.map((r) => r.paymentId))]))
        // Newest due first, as `heldLines` and the R9 check walk it.
        .orderBy(desc(feeInstallments.dueDate), desc(feeInstallments.id)),
      db
        .select({ receiptNumber: financialTransactions.receiptNumber, id: financialTransactions.referenceId, amount: financialTransactions.amount })
        .from(financialTransactions)
        .where(
          and(
            eq(financialTransactions.schoolId, session.schoolId),
            eq(financialTransactions.academicYearId, session.id),
            eq(financialTransactions.transactionType, "opening_balance_payment"),
            inArray(financialTransactions.receiptNumber, [...new Set(refunds.map((r) => r.receiptNumber))]),
          ),
        )
        .orderBy(asc(financialTransactions.createdAt), asc(financialTransactions.id)),
    ]);
    const lines = new Map<string, { id: string; held: bigint }[]>();
    for (const r of refunds) {
      if (lines.has(r.paymentId)) continue;
      lines.set(r.paymentId, [
        ...onDues.filter((l) => l.paymentId === r.paymentId).map((l) => ({ id: l.id, held: cents(l.amount) })),
        ...onOpening.filter((l) => l.receiptNumber === r.receiptNumber && l.id).map((l) => ({ id: l.id!, held: cents(l.amount) })),
      ]);
    }
    const out: (Take & { paymentId: string })[] = [];
    for (const r of refunds) {
      let left = cents(r.amount);
      for (const line of lines.get(r.paymentId) ?? []) {
        const take = line.held < left ? line.held : left;
        if (take <= 0n) continue;
        line.held -= take;
        left -= take;
        out.push({ paymentId: r.paymentId, id: line.id, on: r.on, cents: take });
      }
    }
    // Once a receipt is undone its whole line goes, so its refunds come back out on that day.
    const undone = await db
      .select({ id: feePayments.id, on: sql<string>`${UNDONE_ON}::text` })
      .from(feePayments)
      .where(
        and(
          inArray(feePayments.id, [...lines.keys()]),
          inArray(feePayments.paymentStatus, ["bounced", "reversed", "cancelled"]),
        ),
      );
    const undoneOn = new Map(undone.map((u) => [u.id, u.on]));
    return out.flatMap((t) => {
      const on = undoneOn.get(t.paymentId);
      return on ? [t, { ...t, on, cents: -t.cents }] : [t];
    });
  }

  /**
   * Every fee and previous due counted by the end of `month`, one row each, with
   * what was left of it when the month began (`l0`), when it ended (`l1`) and now.
   * A waived or cancelled due is owed by nobody, so it is left out of every month.
   */
  private async dueRows(session: Session, scopes: DataScope[], month: string): Promise<SQL> {
    const end = lastDay(month);
    const start = dayBefore(`${month}-01`);
    const school = scopes.map(atSchoolLevel);
    const back = new Map<string, { id: string; b0: bigint; b1: bigint }>();
    for (const t of await this.takes(session, scopes)) {
      const row = back.get(t.id) ?? { id: t.id, b0: 0n, b1: 0n };
      if (t.on <= start) row.b0 += t.cents;
      if (t.on <= end) row.b1 += t.cents;
      back.set(t.id, row);
    }
    const backJson = JSON.stringify([...back.values()].map((r) => ({ id: r.id, b0: fromCents(r.b0), b1: fromCents(r.b1) })));
    const stood = (day: string) => sql`${feePayments.paymentDate} <= ${day} and (${UNDONE_ON} is null or ${UNDONE_ON} > ${day}::date)`;
    const yearPayments = and(eq(feePayments.academicYearId, session.id), scopeWhere(school, columns(feePayments)));

    return sql`
      with back as (select * from jsonb_to_recordset(${backJson}::jsonb) as x(id uuid, b0 numeric, b1 numeric)),
      paid as (
        select ${paymentAllocations.installmentId} as id,
          sum(${paymentAllocations.amountAllocated}) filter (where ${stood(start)}) as p0,
          sum(${paymentAllocations.amountAllocated}) filter (where ${stood(end)}) as p1
        from ${paymentAllocations} inner join ${feePayments} on ${feePayments.id} = ${paymentAllocations.paymentId}
        where ${yearPayments}
        group by 1
        union all
        select ${financialTransactions.referenceId} as id,
          sum(${financialTransactions.amount}) filter (where ${stood(start)}) as p0,
          sum(${financialTransactions.amount}) filter (where ${stood(end)}) as p1
        from ${financialTransactions} inner join ${feePayments}
          on ${feePayments.schoolId} = ${financialTransactions.schoolId} and ${feePayments.receiptNumber} = ${financialTransactions.receiptNumber}
        where ${yearPayments}
          and ${financialTransactions.academicYearId} = ${session.id}
          and ${financialTransactions.transactionType} = 'opening_balance_payment'
        group by 1
      ),
      item as (
        select ${feeInstallments.id} as id, ${feeInstallments.studentId} as student_id, ${FEE_MONTH} as fee_month, 'fee' as kind,
          ${feeInstallments.netAmount} as net,
          ${feeInstallments.concessionAmount} + ${feeInstallments.discountAmount} as discount,
          ${feeInstallments.paidAmount} as paid_now
        from ${feeInstallments}
        where ${feeInstallments.academicYearId} = ${session.id}
          and ${feeInstallments.paymentStatus} not in ('waived', 'cancelled')
          and ${scopeWhere(school, columns(feeInstallments))}
        union all
        -- Last session's dues were owed from the first day; money on a closed session's receipt that fell through, from the day it did.
        select ${openingBalances.id}, ${openingBalances.studentId},
          case when ${openingBalances.sourcePaymentId} is null then ''
            else to_char(${openingBalances.createdAt} at time zone 'Asia/Kolkata', 'YYYY-MM') end,
          'previous', ${openingBalances.amount}, 0, ${openingBalances.paidAmount}
        from ${openingBalances}
        where ${openingBalances.academicYearId} = ${session.id}
          and ${openingBalances.status} not in ('waived', 'cancelled')
          and ${scopeWhere(school, columns(openingBalances))}
      )
      select item.student_id, item.fee_month, item.kind, item.net, item.discount,
        greatest(item.net - coalesce(paid.p0, 0) + coalesce(back.b0, 0), 0) as l0,
        greatest(item.net - coalesce(paid.p1, 0) + coalesce(back.b1, 0), 0) as l1,
        greatest(item.net - item.paid_now, 0) as now
      from item left join paid on paid.id = item.id left join back on back.id = item.id
      where item.fee_month <= ${month}`;
  }

  /** The month's fees and all that was owed, class by class. A student who left stays in their class. */
  private async items(session: Session, scopes: DataScope[], month: string, clipped = false) {
    const due = await this.dueRows(session, scopes, month);
    const own = db
      .select({
        studentId: sql<string>`due.student_id`.as("owing_student"),
        fees: sql<string>`coalesce(sum(due.net) filter (where due.fee_month = ${month} and due.kind = 'fee'), 0)`.as("fees"),
        discounts: sql<string>`coalesce(sum(due.discount) filter (where due.fee_month = ${month} and due.kind = 'fee'), 0)`.as("discounts"),
        left: sql<string>`coalesce(sum(due.l1) filter (where due.fee_month = ${month} and due.kind = 'fee'), 0)`.as("left_over"),
        paidBefore: sql<string>`coalesce(sum(due.net - due.l0) filter (where due.fee_month = ${month} and due.kind = 'fee'), 0)`.as("paid_before"),
        again: sql<string>`coalesce(sum(due.net) filter (where due.fee_month = ${month} and due.kind = 'previous'), 0)`.as("again"),
        open: sql<string>`coalesce(sum(due.l0) filter (where due.fee_month < ${month}), 0)`.as("open_at"),
        close: sql<string>`coalesce(sum(due.l1), 0)`.as("close_at"),
      })
      .from(sql`(${due}) as due`)
      .groupBy(sql`due.student_id`)
      .as("own");
    return db
      .select({
        classId: classes.id,
        className: classes.name,
        fees: sql<string>`sum(${own.fees})::text`,
        discounts: sql<string>`sum(${own.discounts})::text`,
        left: sql<string>`sum(${own.left})::text`,
        paidBefore: sql<string>`sum(${own.paidBefore})::text`,
        again: sql<string>`sum(${own.again})::text`,
        open: sql<string>`sum(${own.open})::text`,
        close: sql<string>`sum(${own.close})::text`,
        students: sql<number>`(count(*) filter (where ${own.fees} > 0))::int`,
        unpaid: sql<number>`(count(*) filter (where ${own.left} > 0))::int`,
      })
      .from(own)
      .leftJoin(
        studentEnrollments,
        and(eq(studentEnrollments.studentId, own.studentId), eq(studentEnrollments.academicYearId, session.id)),
      )
      .leftJoin(classes, eq(classes.id, studentEnrollments.classId))
      .where(clipped ? scopeWhere(scopes, ENROLLMENT_SCOPE) : undefined)
      .groupBy(classes.id, classes.name, classes.numericOrder)
      .orderBy(asc(classes.numericOrder), asc(classes.name));
  }
}

export const feesReportService = new FeesReportService();
