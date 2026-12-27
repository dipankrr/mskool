import { getRedis } from "@repo/authz";
import { db } from "@repo/db";
import {
  feeInstallments,
  feePayments,
  feeRefunds,
  financialTransactions,
  openingBalances,
  paymentAllocations,
  schools,
  studentEnrollments,
  studentFeeAssignments,
  terms,
} from "@repo/db/schema";
import { sql, type AnyColumn, type SQL } from "drizzle-orm";
import { feesAlertService } from "./fees-alert.service";
import { feesSecondLookService } from "./fees-second-look.service";
import { LEFT_STATUSES, todayInIst } from "./enrollment-status";
import { awayRangesOf, fromCents, periodSpanOf, toCents, wholeInsideAway } from "./fees-maths";

/**
 * THE FEE RULES AS CHECKS (`docs/design/fee-rules.md`).
 *
 * Each check reads stored rows only and returns the rows that break a rule, so
 * the same code backs the random-sequence test and the daily production check.
 * A clean school returns an empty list. Nothing here writes.
 */
export interface FeeRuleBreak {
  /** The rule's number on the rules page, e.g. "R1". */
  rule: string;
  studentId: string | null;
  message: string;
}

const LIVE = new Set(["unpaid", "partial", "paid"]);
const STANDING = new Set(["pending", "cleared"]);
/** Rows by a key. A school has tens of thousands of payment lines: never search them per payment. */
function groupBy<T>(rows: T[], keyOf: (row: T) => string): Map<string, T[]> {
  const out = new Map<string, T[]>();
  for (const row of rows) {
    const key = keyOf(row);
    const list = out.get(key);
    if (list) list.push(row);
    else out.set(key, [row]);
  }
  return out;
}

/** Rows of one table as a JSON array, every value as text so money keeps its paise. */
function jsonRows(cols: Record<string, AnyColumn | SQL>, from: SQL, order?: SQL) {
  const pairs = sql.join(
    Object.entries(cols).map(([key, col]) => {
      const isJson = "getSQLType" in col && typeof col.getSQLType === "function" && col.getSQLType() === "jsonb";
      return isJson ? sql`${key}::text, ${col}` : sql`${key}::text, (${col})::text`;
    }),
    sql`, `,
  );
  return sql`(select coalesce(json_agg(json_build_object(${pairs})${order ? sql` order by ${order}` : sql``}), '[]'::json) from ${from})`;
}

type Due = {
  id: string; studentId: string; assignmentId: string | null; academicYearId: string; feeHeadId: string;
  periodKey: string; amount: string; concession: string; discount: string; net: string; paid: string;
  status: string; dueDate: string; away: string; forgiven: string; lateCharged: string; lateWaived: string;
  priceHistory: { to: string }[];
};
type Payment = {
  id: string; studentId: string; academicYearId: string; receiptNumber: string; amount: string;
  lateFee: string; discount: string; status: string;
};
type Balance = { id: string; studentId: string; amount: string; paid: string; status: string };
type Allocation = {
  paymentId: string; dueId: string; amount: string; lateFee: string; lateWaived: string; discount: string;
  dueDate: string; dueStudentId: string;
};
type Refund = { paymentId: string; amount: string; reopensDues: string };
type LedgerRow = {
  studentId: string; academicYearId: string; type: string; direction: string; amount: string;
  receiptNumber: string | null; referenceId: string | null; table: string | null;
};
type FeeRecord = {
  id: string; status: string; leftOn: string | null;
  pauses: { from: string; to: string | null }[]; leavingHistory: { leftOn: string | null; rejoinedOn: string }[];
};
/** Everything the rules read about some students. */
interface Books {
  dues: Due[]; payments: Payment[]; balances: Balance[]; allocations: Allocation[]; refunds: Refund[];
  ledger: LedgerRow[]; records: FeeRecord[]; terms: { id: string; startDate: string; endDate: string }[];
}

const rupees = (cents: bigint) => `₹${fromCents(cents)}`;

/** Ledger types that change what is owed, not cash. */
const NON_CASH = new Set(["concession_applied", "waiver_applied", "opening_balance"]);

type Filter = { schoolId: string; studentIds?: string[]; /** Only inside a transaction. */ giveUpMs?: number };
type Exec = Pick<typeof db, "execute">;
/** Students read in one trip. */
const AT_ONCE = 150;

/**
 * A period as dates: a month, a quarter or half-year from its first month, a
 * term. Once-a-year and one-off charges have no span here (R1 is about
 * recurring periods). The same helper billing uses, so the check can't drift
 * from it; unclamped, since overlap doesn't depend on the session's edges.
 */
const UNBOUNDED = { startDate: "0000-01-01", endDate: "9999-12-31" };
function spanOf(
  periodKey: string,
  termSpans: Map<string, { start: string; end: string }>,
): { start: string; end: string } | null {
  if (periodKey === "once") return null;
  if (periodKey.startsWith("term:")) return termSpans.get(periodKey.slice(5)) ?? null;
  const span = periodSpanOf(periodKey, UNBOUNDED, new Map());
  return span ? { start: span.startDate, end: span.endDate } : null;
}

/** How long a daily check may run before another call may take over from it. */
const CHECK_LEASE_SECONDS = 30 * 60;

export class FeesIntegrityService {
  /** Every check, for one school (optionally only some students). */
  async check(filter: Filter, exec: Exec = db): Promise<FeeRuleBreak[]> {
    const ids = filter.studentIds ?? (await this.studentsWithFees(filter.schoolId));
    const out: FeeRuleBreak[] = [];
    for (let i = 0; i < ids.length; i += AT_ONCE) {
      const books = await this.load(exec, filter.schoolId, ids.slice(i, i + AT_ONCE), filter.giveUpMs);
      const spans = new Map(books.terms.map((t) => [t.id, { start: t.startDate, end: t.endDate }]));
      const held = this.heldOf(books);
      out.push(
        ...this.oneChargePerMonth(books.dues, spans),
        ...this.duesAddUp(books.dues),
        ...this.paidMatchesRecords(books, held),
        ...this.paymentsAddUp(books),
        ...this.ledgerCashAgrees(books),
        ...this.givenOffAgrees(books),
        ...this.lateFeeAgrees(books, held),
        ...this.previousDuesAgree(books),
        ...this.nothingForTimeAway(books, spans),
      );
    }
    return out;
  }

  private async studentsWithFees(schoolId: string): Promise<string[]> {
    const rows = await db.execute<{ id: string }>(sql`
      select student_id::text as id from ${feeInstallments} where school_id = ${schoolId}
      union select student_id::text from ${feePayments} where school_id = ${schoolId}
      union select student_id::text from ${openingBalances} where school_id = ${schoolId}
      union select student_id::text from ${financialTransactions} where school_id = ${schoolId} and student_id is not null
      order by 1`);
    return [...rows].map((r) => r.id);
  }

  /**
   * Everything the rules read, in ONE statement: one trip to the database, so it
   * can run inside a payment, and one snapshot, so a payment saved meanwhile is
   * either wholly in it or not at all.
   */
  private async load(exec: Exec, schoolId: string, studentIds: string[], giveUpMs?: number): Promise<Books> {
    const mine = (school: AnyColumn, student: AnyColumn) =>
      sql`${school} = ${schoolId} and ${student} = any(${sql.param(studentIds)}::uuid[])`;
    const d = feeInstallments;
    const p = feePayments;
    const a = paymentAllocations;
    const f = financialTransactions;
    const theirPayments = sql`select ${p.id} from ${p} where ${mine(p.schoolId, p.studentId)}`;
    const query = sql`select json_build_object(
      'dues', ${jsonRows(
        {
          id: d.id, studentId: d.studentId, assignmentId: d.studentFeeAssignmentId, academicYearId: d.academicYearId,
          feeHeadId: d.feeHeadId, periodKey: d.periodKey, amount: d.amount, concession: d.concessionAmount,
          discount: d.discountAmount, net: d.netAmount, paid: d.paidAmount, status: d.paymentStatus, dueDate: d.dueDate,
          away: d.awayWrittenOff, forgiven: d.forgivenAmount, lateCharged: d.lateFeeCharged, lateWaived: d.lateFeeWaived,
          priceHistory: d.priceHistory,
        },
        sql`${d} where ${mine(d.schoolId, d.studentId)}`,
      )},
      'payments', ${jsonRows(
        {
          id: p.id, studentId: p.studentId, academicYearId: p.academicYearId, receiptNumber: p.receiptNumber,
          amount: p.amount, lateFee: p.lateFeeAmount, discount: p.discountAmount, status: p.paymentStatus,
        },
        sql`${p} where ${mine(p.schoolId, p.studentId)}`,
      )},
      'balances', ${jsonRows(
        { id: openingBalances.id, studentId: openingBalances.studentId, amount: openingBalances.amount, paid: openingBalances.paidAmount, status: openingBalances.status },
        sql`${openingBalances} where ${mine(openingBalances.schoolId, openingBalances.studentId)}`,
      )},
      'allocations', ${jsonRows(
        {
          paymentId: a.paymentId, dueId: a.installmentId, amount: a.amountAllocated, lateFee: a.lateFeeAmount,
          lateWaived: a.lateFeeWaived, discount: a.discountAmount, dueDate: d.dueDate, dueStudentId: d.studentId,
        },
        sql`${a} join ${d} on ${d.id} = ${a.installmentId} where ${a.paymentId} in (${theirPayments})`,
        // The order refunds come off a payment's dues: newest first.
        sql`${d.dueDate} desc, ${a.installmentId} desc`,
      )},
      'refunds', ${jsonRows(
        { paymentId: feeRefunds.originalPaymentId, amount: feeRefunds.refundAmount, reopensDues: feeRefunds.reopensDues },
        sql`${feeRefunds} where ${feeRefunds.originalPaymentId} in (${theirPayments})`,
      )},
      'ledger', ${jsonRows(
        {
          studentId: f.studentId, academicYearId: f.academicYearId, type: f.transactionType, direction: f.direction,
          amount: f.amount, receiptNumber: f.receiptNumber, referenceId: f.referenceId, table: f.referenceTable,
        },
        sql`${f} where ${mine(f.schoolId, f.studentId)}`,
        sql`${f.createdAt}, ${f.id}`,
      )},
      'records', ${jsonRows(
        {
          id: studentFeeAssignments.id, status: studentEnrollments.enrollmentStatus, leftOn: studentEnrollments.leftOn,
          pauses: studentFeeAssignments.pauses, leavingHistory: studentEnrollments.leavingHistory,
        },
        sql`${studentFeeAssignments} join ${studentEnrollments} on ${studentEnrollments.id} = ${studentFeeAssignments.enrollmentId}
          where ${mine(studentFeeAssignments.schoolId, studentFeeAssignments.studentId)}`,
      )},
      'terms', ${jsonRows(
        { id: terms.id, startDate: terms.startDate, endDate: terms.endDate },
        sql`${terms} where ${terms.schoolId} = ${schoolId}`,
      )}
    ) as books`;
    // Sent together, so the limit costs no extra trips.
    const limit = (ms: number) => exec.execute(sql.raw(`set local statement_timeout = ${ms}`));
    const [, [row]] = giveUpMs
      ? await Promise.all([limit(giveUpMs), exec.execute<{ books: Books }>(query), limit(0)])
      : [null, await exec.execute<{ books: Books }>(query)];
    if (!row) throw new Error("The money check read nothing.");
    return row.books;
  }

  /**
   * What each standing payment still holds on each line, after refunds. Refunds
   * come off a payment's lines in a fixed order (dues newest first, then previous
   * dues, then late fee), the same order the service uses, so the split can be
   * worked out again from stored rows.
   */
  private heldOf(books: Books) {
    const allocationsOf = groupBy(books.allocations, (x) => x.paymentId);
    const refundsOf = groupBy(books.refunds, (r) => r.paymentId);
    const portionsOf = groupBy(
      books.ledger.filter((l) => l.type === "opening_balance_payment"),
      (l) => `${l.receiptNumber}|${l.academicYearId}`,
    );
    const due = new Map<string, bigint>();
    const balance = new Map<string, bigint>();
    const late = new Map<string, bigint>();
    const lateWaived = new Map<string, bigint>();
    const add = (map: Map<string, bigint>, key: string, cents: bigint) => map.set(key, (map.get(key) ?? 0n) + cents);
    for (const payment of books.payments) {
      if (!STANDING.has(payment.status)) continue;
      const allocations = allocationsOf.get(payment.id) ?? [];
      const lines = [
        ...allocations.map((x) => ({ map: due, id: x.dueId, cents: toCents(x.amount) })),
        ...(portionsOf.get(`${payment.receiptNumber}|${payment.academicYearId}`) ?? []).flatMap((x) =>
          x.referenceId ? [{ map: balance, id: x.referenceId, cents: toCents(x.amount) }] : [],
        ),
        ...[...allocations]
          .sort((x, y) => (x.dueId < y.dueId ? -1 : 1))
          .map((x) => ({ map: late, id: x.dueId, cents: toCents(x.lateFee) })),
      ];
      let refunded = (refundsOf.get(payment.id) ?? [])
        .filter((r) => r.reopensDues === "true")
        .reduce((acc, r) => acc + toCents(r.amount), 0n);
      for (const line of lines) {
        const take = line.cents < refunded ? line.cents : refunded;
        refunded -= take;
        add(line.map, line.id, line.cents - take);
      }
      for (const x of allocations) add(lateWaived, x.dueId, toCents(x.lateWaived));
    }
    return { due, balance, late, lateWaived };
  }

  /**
   * R1: never two live dues of one fee type covering the same days. By dates,
   * not months: two terms that meet mid-October both touch October, rightly.
   */
  private oneChargePerMonth(dues: Due[], termSpans: Map<string, { start: string; end: string }>) {
    const out: FeeRuleBreak[] = [];
    const groups = new Map<string, { periodKey: string; start: string; end: string; studentId: string }[]>();
    for (const due of dues) {
      if (!LIVE.has(due.status)) continue;
      const span = spanOf(due.periodKey, termSpans);
      if (!span) continue;
      const owner = due.assignmentId ?? `student:${due.studentId}:${due.academicYearId}`;
      const key = `${owner}|${due.feeHeadId}`;
      groups.set(key, [...(groups.get(key) ?? []), { periodKey: due.periodKey, ...span, studentId: due.studentId }]);
    }
    for (const spans of groups.values()) {
      spans.sort((a, b) => a.start.localeCompare(b.start));
      // The span reaching furthest so far: a half-year can overlap more than
      // the period right after it.
      let reach = spans[0];
      for (const cur of spans.slice(1)) {
        if (reach && reach.periodKey !== cur.periodKey && cur.start <= reach.end) {
          out.push({
            rule: "R1",
            studentId: cur.studentId,
            message: `Two live dues of one fee cover the same days: ${reach.periodKey} and ${cur.periodKey}.`,
          });
        }
        if (!reach || cur.end > reach.end) reach = cur;
      }
    }
    return out;
  }

  /** R7, R10, R18, R5: a due's own numbers. */
  private duesAddUp(dues: Due[]) {
    const out: FeeRuleBreak[] = [];
    for (const due of dues) {
      const say = (rule: string, what: string) => out.push({ rule, studentId: due.studentId, message: `Due ${due.periodKey} ${what}` });
      const net = toCents(due.net);
      const paid = toCents(due.paid);
      if (net !== toCents(due.amount) - toCents(due.concession) - toCents(due.discount) || net < 0n) say("R7", "net is wrong.");
      if (LIVE.has(due.status) && paid > net) say("R10", "is overpaid.");
      if (!LIVE.has(due.status) && paid !== 0n) say("R18", `is ${due.status} but has money on it.`);
      const expected = paid === 0n ? "unpaid" : paid >= net ? "paid" : "partial";
      if (LIVE.has(due.status) && due.status !== expected && !(net === 0n && paid === 0n)) {
        say("R10", `says ${due.status}, its money says ${expected}.`);
      }
      const last = due.priceHistory.at(-1);
      if (last && toCents(last.to) !== toCents(due.amount)) {
        say("R5", `is ${rupees(toCents(due.amount))}, but its last recorded price is ${rupees(toCents(last.to))}.`);
      }
    }
    return out;
  }

  /** R9: what each due and previous-dues entry shows as paid is what standing payments hold on it. */
  private paidMatchesRecords(books: Books, held: ReturnType<FeesIntegrityService["heldOf"]>) {
    const out: FeeRuleBreak[] = [];
    for (const due of books.dues) {
      const want = held.due.get(due.id) ?? 0n;
      if (toCents(due.paid) !== want) {
        out.push({
          rule: "R9",
          studentId: due.studentId,
          message: `Due ${due.periodKey} shows ${rupees(toCents(due.paid))} paid; its payments say ${rupees(want)}.`,
        });
      }
    }
    for (const balance of books.balances) {
      const want = held.balance.get(balance.id) ?? 0n;
      if (toCents(balance.paid) !== want) {
        out.push({
          rule: "R9",
          studentId: balance.studentId,
          message: `Previous dues ${balance.id} show ${rupees(toCents(balance.paid))} paid; payments say ${rupees(want)}.`,
        });
      }
    }
    return out;
  }

  /** R11: a payment's amount and late fee are the sums of its lines, all on its own student's dues. */
  private paymentsAddUp(books: Books) {
    const out: FeeRuleBreak[] = [];
    const allocationsOf = groupBy(books.allocations, (a) => a.paymentId);
    const portionsOf = groupBy(
      books.ledger.filter((l) => l.type === "opening_balance_payment"),
      (l) => l.receiptNumber ?? "",
    );
    const sum = (values: string[]) => values.reduce((acc, v) => acc + toCents(v), 0n);
    for (const payment of books.payments) {
      const mine = allocationsOf.get(payment.id) ?? [];
      const say = (what: string) =>
        out.push({ rule: "R11", studentId: payment.studentId, message: `Receipt ${payment.receiptNumber} ${what}` });
      const principal =
        sum(mine.map((a) => a.amount)) + sum((portionsOf.get(payment.receiptNumber) ?? []).map((p) => p.amount));
      if (principal !== toCents(payment.amount)) say(`is ${rupees(toCents(payment.amount))}; its lines add to ${rupees(principal)}.`);
      const late = sum(mine.map((a) => a.lateFee));
      if (late !== toCents(payment.lateFee)) say(`has late fee ${rupees(toCents(payment.lateFee))}; its lines add to ${rupees(late)}.`);
      if (mine.some((a) => a.dueStudentId !== payment.studentId)) say("paid a due of another student.");
    }
    return out;
  }

  /**
   * R20: the ledger's cash for each receipt is what the receipt took in less its
   * refunds while it stands, and nothing once it has been undone.
   * R17: and no more was ever refunded on it than it took in.
   */
  private ledgerCashAgrees(books: Books) {
    const out: FeeRuleBreak[] = [];
    const rowsOf = groupBy(books.ledger, (r) => r.receiptNumber ?? "");
    const refundsOf = groupBy(books.refunds, (r) => r.paymentId);
    const receipts = new Set(books.payments.map((p) => p.receiptNumber));
    for (const payment of books.payments) {
      const cash = (rowsOf.get(payment.receiptNumber) ?? [])
        .filter((r) => !NON_CASH.has(r.type))
        .reduce((acc, r) => acc + (r.direction === "credit" ? 1n : -1n) * toCents(r.amount), 0n);
      const refunded = (refundsOf.get(payment.id) ?? []).reduce((acc, r) => acc + toCents(r.amount), 0n);
      const want = STANDING.has(payment.status) ? toCents(payment.amount) + toCents(payment.lateFee) - refunded : 0n;
      const tookIn = toCents(payment.amount) + toCents(payment.lateFee);
      if (refunded > tookIn) {
        out.push({
          rule: "R17",
          studentId: payment.studentId,
          message: `Receipt ${payment.receiptNumber} took in ${rupees(tookIn)}, but ${rupees(refunded)} was refunded on it.`,
        });
      }
      if (cash !== want) {
        out.push({
          rule: "R20",
          studentId: payment.studentId,
          message: `Receipt ${payment.receiptNumber} (${payment.status}): ledger cash ${rupees(cash)}, should be ${rupees(want)}.`,
        });
      }
    }
    for (const row of books.ledger) {
      if (NON_CASH.has(row.type) || (row.receiptNumber && receipts.has(row.receiptNumber))) continue;
      out.push({
        rule: "R20",
        studentId: row.studentId,
        message: `The ledger has ${rupees(toCents(row.amount))} (${row.type}) with no receipt of this student's: ${row.receiptNumber ?? "none"}.`,
      });
    }
    return out;
  }

  /**
   * R31: what was given off adds up three ways. A due's discount is what standing
   * receipts gave it (plus what was written off for time away or forgiven); and
   * the ledger's discounts, concessions and waivers are what receipts and dues say.
   */
  private givenOffAgrees(books: Books) {
    const out: FeeRuleBreak[] = [];
    const add = (map: Map<string, bigint>, key: string, cents: bigint) => map.set(key, (map.get(key) ?? 0n) + cents);
    const standing = new Set(books.payments.filter((p) => STANDING.has(p.status)).map((p) => p.id));
    const onDue = new Map<string, bigint>();
    for (const row of books.allocations) if (standing.has(row.paymentId)) add(onDue, row.dueId, toCents(row.discount));
    for (const due of books.dues) {
      const given = toCents(due.discount) - toCents(due.away) - toCents(due.forgiven);
      const want = onDue.get(due.id) ?? 0n;
      if (given !== want) {
        out.push({
          rule: "R31",
          studentId: due.studentId,
          message: `Due ${due.periodKey} has ${rupees(given)} off; its receipts gave ${rupees(want)}.`,
        });
      }
    }

    const discounts = new Map<string, bigint>();
    for (const p of books.payments) if (standing.has(p.id)) add(discounts, p.studentId, toCents(p.discount));
    const concessions = new Map<string, bigint>();
    const waivers = new Map<string, bigint>();
    for (const due of books.dues) {
      if (due.status !== "cancelled" && due.assignmentId) add(concessions, due.studentId, toCents(due.concession));
      add(waivers, due.studentId, toCents(due.away) + toCents(due.forgiven));
      if (due.status === "waived") add(waivers, due.studentId, toCents(due.net));
    }
    const posted = { discounts: new Map<string, bigint>(), concessions: new Map<string, bigint>(), waivers: new Map<string, bigint>() };
    for (const row of books.ledger) {
      if (row.type !== "concession_applied" && row.type !== "waiver_applied") continue;
      const kind =
        row.type === "waiver_applied" ? "waivers" : row.table === "student_fee_assignments" ? "concessions" : "discounts";
      add(posted[kind], row.studentId, (row.direction === "debit" ? 1n : -1n) * toCents(row.amount));
    }
    for (const [kind, want] of [
      ["discounts", discounts],
      ["concessions", concessions],
      ["waivers", waivers],
    ] as const) {
      for (const studentId of new Set([...want.keys(), ...posted[kind].keys()])) {
        const a = posted[kind].get(studentId) ?? 0n;
        const b = want.get(studentId) ?? 0n;
        if (a !== b) {
          out.push({ rule: "R31", studentId, message: `The ledger has ${rupees(a)} of ${kind}; the fees say ${rupees(b)}.` });
        }
      }
    }
    return out;
  }

  /** R14: the late fee a due remembers is what standing payments charged and forgave on it. */
  private lateFeeAgrees(books: Books, held: ReturnType<FeesIntegrityService["heldOf"]>) {
    return books.dues.flatMap((due): FeeRuleBreak[] => {
      const charged = held.late.get(due.id) ?? 0n;
      const waived = held.lateWaived.get(due.id) ?? 0n;
      if (toCents(due.lateCharged) === charged && toCents(due.lateWaived) === waived) return [];
      return [
        {
          rule: "R14",
          studentId: due.studentId,
          message: `Due ${due.periodKey} remembers late fee ${rupees(toCents(due.lateCharged))} charged, ${rupees(toCents(due.lateWaived))} forgiven; its payments say ${rupees(charged)} and ${rupees(waived)}.`,
        },
      ];
    });
  }

  /** R32: previous dues in the ledger are the entries that stand. */
  private previousDuesAgree(books: Books) {
    const net = new Map<string, bigint>();
    for (const row of books.ledger) {
      if (row.type !== "opening_balance" || !row.referenceId) continue;
      net.set(row.referenceId, (net.get(row.referenceId) ?? 0n) + (row.direction === "credit" ? 1n : -1n) * toCents(row.amount));
    }
    return books.balances.flatMap((b): FeeRuleBreak[] => {
      const want = b.status === "cancelled" ? 0n : toCents(b.amount);
      const got = net.get(b.id) ?? 0n;
      return got === want
        ? []
        : [{ rule: "R32", studentId: b.studentId, message: `Previous dues ${b.id} are ${rupees(want)}; the ledger says ${rupees(got)}.` }];
    });
  }

  /** R3: nothing is owed for a period the student was wholly away for, or has left before. */
  private nothingForTimeAway(books: Books, termSpans: Map<string, { start: string; end: string }>) {
    const awayOf = new Map(
      books.records.map((r) => {
        const away = awayRangesOf(r.leavingHistory, r.pauses);
        if (r.leftOn && (LEFT_STATUSES as readonly string[]).includes(r.status)) away.push({ from: r.leftOn, to: null });
        return [r.id, away] as const;
      }),
    );
    return books.dues.flatMap((due): FeeRuleBreak[] => {
      if ((due.status !== "unpaid" && due.status !== "partial") || !due.assignmentId || toCents(due.net) <= toCents(due.paid)) return [];
      const away = awayOf.get(due.assignmentId) ?? [];
      const span = away.length > 0 ? spanOf(due.periodKey, termSpans) : null;
      return span && wholeInsideAway({ startDate: span.start, endDate: span.end }, away)
        ? [{ rule: "R3", studentId: due.studentId, message: `Due ${due.periodKey} is owed for time away.` }]
        : [];
    });
  }

  /** Every school with any dues or payments, for the daily check. */
  async schoolsToCheck(): Promise<string[]> {
    const rows = await db.execute<{ id: string }>(sql`
      select id::text as id from ${schools}
      where exists (select 1 from ${feeInstallments} where ${feeInstallments.schoolId} = ${schools.id})
         or exists (select 1 from ${feePayments} where ${feePayments.schoolId} = ${schools.id})
         or exists (select 1 from ${openingBalances} where ${openingBalances.schoolId} = ${schools.id})`);
    return [...rows].map((r) => r.id);
  }

  /**
   * `checkAll`, the first time it is asked each day (India), else null: the
   * fees job runs hourly and reading every school's money that often is waste.
   * If Redis can't say, it checks. The day counts as done only once the check
   * has finished: one that failed, or whose server was stopped halfway, is run
   * again by a later call.
   */
  async checkAllDaily() {
    const done = `fees-check:day:${todayInIst()}`;
    const running = `${done}:running`;
    let claimed = false;
    try {
      if (await getRedis().get(done)) return null;
      claimed = (await getRedis().set(running, "1", "EX", CHECK_LEASE_SECONDS, "NX")) === "OK";
      if (!claimed) return null;
    } catch {
      // Not knowing is no reason to skip a money check.
    }
    try {
      const result = await this.checkAll();
      await getRedis().set(done, "1", "EX", 2 * 86_400).catch(() => undefined);
      return result;
    } finally {
      if (claimed) await getRedis().del(running).catch(() => undefined);
    }
  }

  /** The daily check across every school. Returns the breaks, worst first. */
  async checkAll(): Promise<{ schools: number; breaks: (FeeRuleBreak & { schoolId: string })[] }> {
    const schoolIds = await this.schoolsToCheck();
    const breaks: (FeeRuleBreak & { schoolId: string })[] = [];
    for (const schoolId of schoolIds) {
      // Do the books agree, and are they the right books. One failing must not
      // hide what the other found, nor stop the next school's check.
      const found: FeeRuleBreak[] = [];
      let whole = true;
      for (const look of [() => this.check({ schoolId }), () => feesSecondLookService.check(schoolId)]) {
        try {
          found.push(...(await look()));
        } catch (error) {
          whole = false;
          console.error(`[fees-check] school ${schoolId}:`, error);
          found.push({ rule: "CHECK", studentId: null, message: "The daily money check could not finish for this school. See the server log." });
        }
      }
      try {
        await feesAlertService.record(schoolId, "daily check", found, { complete: whole });
      } catch (error) {
        // The caller still hears of it: every break is returned below.
        console.error(`[fees-check] could not keep the alerts of school ${schoolId}:`, error);
        found.push({ rule: "CHECK", studentId: null, message: "The daily money check could not save what it found. See the server log." });
      }
      breaks.push(...found.map((b) => ({ ...b, schoolId })));
    }
    return { schools: schoolIds.length, breaks };
  }
}

export const feesIntegrityService = new FeesIntegrityService();
