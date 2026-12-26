import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { user } from "./auth";
import { organizations, schools } from "./organization";
import { staff } from "./people";
import { staffLeaveTypes } from "./staff-attendance";

/**
 * PAYROLL (ADR-088): what the school owes its staff, what it paid, and what
 * staff owe back. Kept apart from fees: no row here reaches
 * `financial_transactions`, and no fee report reads this file.
 *
 * Three layers, and they must always agree:
 *
 * - the WORKING rows (`salary_slips`, `salary_opening_dues`, `staff_advances`
 *   and their payments and returns) answer "what is still to pay";
 * - `payroll_ledger_entries` is the append-only story of how it got there
 *   (hard rule 3). Nothing updates or deletes a line;
 * - for every person, the ledger's due column adds up to the unpaid part of
 *   their slips and old amounts, and its advance column to the advances still
 *   out. The integration suite proves that after every kind of write.
 *
 * A pay month is "2026-11". Amounts are whole rupees, stored as numeric.
 *
 * A branch either just TRACKS payments or runs FULL payroll (ADR-091), and may
 * switch from a later month. A full month is a draft until it is finalised. The
 * draft is worked out on every read and never stored; only what a person typed
 * about it is (`payroll_answers`, `payroll_lines`). Finalising copies it into
 * the same `salary_slips` tracking uses, so everything after that is shared.
 */
const money = () => numeric({ precision: 12, scale: 2 });
const payMonth = () => varchar({ length: 7 });
const stamps = {
  createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp({ withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
};
const tenant = {
  id: uuid().primaryKey().default(sql`uuidv7()`),
  organizationId: uuid()
    .notNull()
    .references(() => organizations.id),
  schoolId: uuid()
    .notNull()
    .references(() => schools.id),
};

/** Monthly salary, a rate for each day worked, or not paid by the school. */
export const payKindEnum = pgEnum("pay_kind", ["monthly", "daily", "none"]);
export const salaryPaymentModeEnum = pgEnum("salary_payment_mode", ["bank_transfer", "cash", "upi", "cheque"]);

/** `track`: salaries are added by themselves. `full`: attendance changes pay, and each month is finalised. */
export const payrollWayEnum = pgEnum("payroll_way", ["track", "full"]);
/** What one day's pay is the salary divided by (rule P1). */
export const payDayBasisEnum = pgEnum("pay_day_basis", ["month", "fixed_30", "fixed_26"]);
export const unpaidDaysFromEnum = pgEnum("unpaid_days_from", ["attendance", "typed"]);

/** One row per branch once payroll is started. No row means not set up. */
export const payrollSettings = pgTable(
  "payroll_settings",
  {
    ...tenant,
    /** The first pay month mskool tracks. */
    firstMonth: payMonth().notNull(),
    /** A month's pay becomes due on this day of the NEXT month. */
    dueDay: integer().notNull().default(1),
    // Full payroll only. They apply to the open draft; finalised months keep their figures.
    dayBasis: payDayBasisEnum().notNull().default("month"),
    unpaidFrom: unpaidDaysFromEnum().notNull().default("attendance"),
    /** Leave paid out to someone who leaves (rule S11). Null: unused leave isn't paid. */
    unusedLeaveTypeId: uuid().references(() => staffLeaveTypes.id),
    /** The one month whose unmarked days the office agreed to count as worked (rule P3). */
    countUnmarkedIn: payMonth(),
    startedBy: text().references(() => user.id),
    ...stamps,
  },
  (t) => [
    uniqueIndex("payroll_settings_school_uq").on(t.schoolId),
    index("payroll_settings_org_idx").on(t.organizationId),
    check("payroll_settings_due_day_range", sql`"due_day" BETWEEN 1 AND 28`),
    check("payroll_settings_first_month_shape", sql`"first_month" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'`),
  ],
);

/** Which way the branch runs payroll, from a month on. No row: it just tracks. */
export const payrollWays = pgTable(
  "payroll_ways",
  {
    ...tenant,
    fromMonth: payMonth().notNull(),
    way: payrollWayEnum().notNull(),
    createdBy: text().references(() => user.id),
    ...stamps,
  },
  (t) => [uniqueIndex("payroll_ways_school_from_uq").on(t.schoolId, t.fromMonth), index("payroll_ways_org_idx").on(t.organizationId)],
);

/**
 * A person's salary over time. A raise is a new row with a later start; typing
 * the same start date again replaces that row (`replaced_at`), so what was
 * typed first is still on record.
 */
export const staffSalaries = pgTable(
  "staff_salaries",
  {
    ...tenant,
    staffId: uuid()
      .notNull()
      .references(() => staff.id),
    payKind: payKindEnum().notNull(),
    /** A month's salary, or one day's pay for `daily`. */
    amount: money().notNull(),
    // Typed by the school and cut every month. mskool never works these out.
    pf: money().notNull().default("0"),
    esi: money().notNull().default("0"),
    professionalTax: money().notNull().default("0"),
    tds: money().notNull().default("0"),
    effectiveFrom: date().notNull(),
    note: varchar({ length: 255 }),
    createdBy: text().references(() => user.id),
    replacedAt: timestamp({ withTimezone: true }),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("staff_salaries_staff_from_uq")
      .on(t.staffId, t.effectiveFrom)
      .where(sql`${t.replacedAt} IS NULL`),
    index("staff_salaries_school_idx").on(t.schoolId),
    index("staff_salaries_org_idx").on(t.organizationId),
    check(
      "staff_salaries_amounts_valid",
      sql`"amount" >= 0 AND "pf" >= 0 AND "esi" >= 0 AND "professional_tax" >= 0 AND "tds" >= 0 AND ("pay_kind" = 'none' OR "amount" > 0)`,
    ),
  ],
);

/**
 * A pay month whose salaries have been added as due: by itself when the branch
 * tracks, by finalising when it runs full payroll. A reopened month keeps its
 * row and reason; finalising it again makes a new one.
 */
export const payrollMonths = pgTable(
  "payroll_months",
  {
    ...tenant,
    month: payMonth().notNull(),
    addedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    /** Null when the month was added by itself on its due day. */
    addedBy: text().references(() => user.id),
    way: payrollWayEnum().notNull().default("track"),
    reopenedAt: timestamp({ withTimezone: true }),
    reopenedBy: text().references(() => user.id),
    reopenReason: varchar({ length: 255 }),
  },
  (t) => [
    uniqueIndex("payroll_months_school_month_uq").on(t.schoolId, t.month).where(sql`${t.reopenedAt} IS NULL`),
    index("payroll_months_org_idx").on(t.organizationId),
  ],
);

/** One line of a slip. Money is a decimal string, and cuts from the salary are negative. */
export type SlipLine = { label: string; note: string | null; amount: string };
/** How a full month's pay was worked out, kept with the slip so it can always be explained. */
export type SlipDetail = {
  /** The month's salary before anything is cut, and the part of it for the days employed. */
  full: string;
  employed: string;
  earnings: SlipLine[];
  deductions: SlipLine[];
  /** Null where attendance wasn't used. */
  worked: number | null;
  paidLeave: number | null;
  late: number | null;
  unpaid: number;
  /** Days of the month before joining or after leaving. */
  notEmployed: number;
  /** One letter per day of the month, for the small strip on screen. */
  strip: string | null;
};

/**
 * One person's pay for one month. The figures are copied in when the month is
 * added, so a later raise never changes an old month.
 *
 *   net = earned - PF - ESI - professional tax - TDS - advance + change
 *
 * Reopening a full month voids its slips; every read asks for live ones.
 */
export const salarySlips = pgTable(
  "salary_slips",
  {
    ...tenant,
    staffId: uuid()
      .notNull()
      .references(() => staff.id),
    month: payMonth().notNull(),
    payKind: payKindEnum().notNull(),
    /** The monthly salary or day rate in force at the end of the month. */
    salary: money().notNull(),
    /** Calendar days employed in the month, or days worked when paid by the day. */
    days: numeric({ precision: 4, scale: 1 }).notNull(),
    daysInMonth: integer().notNull(),
    earned: money().notNull(),
    pf: money().notNull().default("0"),
    esi: money().notNull().default("0"),
    professionalTax: money().notNull().default("0"),
    tds: money().notNull().default("0"),
    advance: money().notNull().default("0"),
    /** Signed: what the office added or cut for this month only. */
    change: money().notNull().default("0"),
    changeReason: varchar({ length: 255 }),
    net: money().notNull(),
    paid: money().notNull().default("0"),
    heldAt: timestamp({ withTimezone: true }),
    heldReason: varchar({ length: 255 }),
    /** Set for full payroll only. */
    detail: jsonb().$type<SlipDetail>(),
    voidedAt: timestamp({ withTimezone: true }),
    createdBy: text().references(() => user.id),
    ...stamps,
  },
  (t) => [
    // One slip per person per month, across branches: a person who moved is
    // paid by one of them.
    uniqueIndex("salary_slips_staff_month_uq").on(t.staffId, t.month).where(sql`${t.voidedAt} IS NULL`),
    check("salary_slips_voided_unpaid", sql`"voided_at" IS NULL OR "paid" = 0`),
    index("salary_slips_school_month_idx").on(t.schoolId, t.month),
    index("salary_slips_org_idx").on(t.organizationId),
    check("salary_slips_paid_capped", sql`"paid" >= 0 AND "paid" <= "net"`),
    check(
      "salary_slips_adds_up",
      sql`"net" = "earned" - "pf" - "esi" - "professional_tax" - "tds" - "advance" + "change"`,
    ),
  ],
);

export const suspendedPayEnum = pgEnum("suspended_pay", ["full", "half", "none"]);

/** What the office typed about one person's draft month. Nothing typed, no row. */
export const payrollAnswers = pgTable(
  "payroll_answers",
  {
    ...tenant,
    staffId: uuid()
      .notNull()
      .references(() => staff.id),
    month: payMonth().notNull(),
    heldReason: varchar({ length: 255 }),
    /** Unpaid days, or days worked for someone paid by the day. Used where attendance doesn't say. */
    typedDays: numeric({ precision: 4, scale: 1 }),
    suspendedPay: suspendedPayEnum(),
    /** Advance to take back this month, instead of the usual amount. */
    advance: money(),
    updatedBy: text().references(() => user.id),
    ...stamps,
  },
  (t) => [
    uniqueIndex("payroll_answers_staff_month_uq").on(t.staffId, t.month),
    index("payroll_answers_school_month_idx").on(t.schoolId, t.month),
    index("payroll_answers_org_idx").on(t.organizationId),
    check("payroll_answers_valid", sql`"typed_days" BETWEEN 0 AND 31 AND "advance" >= 0`),
  ],
);

export const payrollLineKindEnum = pgEnum("payroll_line_kind", ["one_time", "arrears", "correction", "days"]);

/**
 * An amount added to or cut from one month's slip (rules S3, S7, P7). Removed,
 * never deleted. `arrears` and `days` put a final month right for a raise or
 * for days that changed; if that month is worked out again they go.
 */
export const payrollLines = pgTable(
  "payroll_lines",
  {
    ...tenant,
    staffId: uuid()
      .notNull()
      .references(() => staff.id),
    month: payMonth().notNull(),
    kind: payrollLineKindEnum().notNull(),
    /** The finalised month it puts right. Null for a one-time amount. */
    forMonth: payMonth(),
    label: varchar({ length: 60 }).notNull(),
    note: varchar({ length: 120 }),
    /** Signed. */
    amount: money().notNull(),
    createdBy: text().references(() => user.id),
    removedAt: timestamp({ withTimezone: true }),
    removedBy: text().references(() => user.id),
    ...stamps,
  },
  (t) => [
    index("payroll_lines_school_month_idx").on(t.schoolId, t.month),
    index("payroll_lines_staff_idx").on(t.staffId),
    index("payroll_lines_org_idx").on(t.organizationId),
    check("payroll_lines_amount_set", sql`"amount" <> 0`),
  ],
);

/** Salary the school owed someone from before mskool. Never pay earned this year. */
export const salaryOpeningDues = pgTable(
  "salary_opening_dues",
  {
    ...tenant,
    staffId: uuid()
      .notNull()
      .references(() => staff.id),
    amount: money().notNull(),
    paid: money().notNull().default("0"),
    note: varchar({ length: 255 }),
    closedAt: timestamp({ withTimezone: true }),
    closedReason: varchar({ length: 255 }),
    createdBy: text().references(() => user.id),
    ...stamps,
  },
  (t) => [
    index("salary_opening_dues_school_idx").on(t.schoolId),
    index("salary_opening_dues_staff_idx").on(t.staffId),
    index("salary_opening_dues_org_idx").on(t.organizationId),
    check("salary_opening_dues_paid_capped", sql`"amount" > 0 AND "paid" >= 0 AND "paid" <= "amount"`),
  ],
);

/** A payment against ONE month or ONE old amount. Cancelled, never deleted. */
export const salaryPayments = pgTable(
  "salary_payments",
  {
    ...tenant,
    staffId: uuid()
      .notNull()
      .references(() => staff.id),
    slipId: uuid().references(() => salarySlips.id),
    openingDueId: uuid().references(() => salaryOpeningDues.id),
    amount: money().notNull(),
    paidOn: date().notNull(),
    mode: salaryPaymentModeEnum().notNull(),
    reference: varchar({ length: 100 }),
    /** One id per press of Save: sending it twice records it once. */
    batchId: uuid().notNull(),
    createdBy: text().references(() => user.id),
    cancelledAt: timestamp({ withTimezone: true }),
    cancelledBy: text().references(() => user.id),
    cancelReason: varchar({ length: 255 }),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("salary_payments_batch_slip_uq").on(t.batchId, t.slipId),
    uniqueIndex("salary_payments_batch_opening_uq").on(t.batchId, t.openingDueId),
    index("salary_payments_slip_idx").on(t.slipId),
    index("salary_payments_opening_idx").on(t.openingDueId),
    index("salary_payments_staff_idx").on(t.staffId),
    index("salary_payments_school_date_idx").on(t.schoolId, t.paidOn),
    index("salary_payments_org_idx").on(t.organizationId),
    check("salary_payments_amount_positive", sql`"amount" > 0`),
    check("salary_payments_one_target", sql`num_nonnulls("slip_id", "opening_due_id") = 1`),
  ],
);

/** Money given ahead of pay. What is still owed is amount - live returns. */
export const staffAdvances = pgTable(
  "staff_advances",
  {
    ...tenant,
    staffId: uuid()
      .notNull()
      .references(() => staff.id),
    amount: money().notNull(),
    givenOn: date().notNull(),
    /** Taken back from each month's pay, starting with `takeBackFrom`. */
    monthly: money().notNull(),
    takeBackFrom: payMonth().notNull(),
    reason: varchar({ length: 255 }),
    /** Given before mskool: the amount is what was still owed at the start. */
    beforeMskool: boolean().notNull().default(false),
    closedAt: timestamp({ withTimezone: true }),
    closedReason: varchar({ length: 255 }),
    createdBy: text().references(() => user.id),
    ...stamps,
  },
  (t) => [
    index("staff_advances_school_idx").on(t.schoolId),
    index("staff_advances_staff_idx").on(t.staffId),
    index("staff_advances_org_idx").on(t.organizationId),
    check("staff_advances_amounts_valid", sql`"amount" > 0 AND "monthly" > 0`),
  ],
);

/** Part of an advance that came back: out of a month's pay, or in cash. */
export const staffAdvanceReturns = pgTable(
  "staff_advance_returns",
  {
    ...tenant,
    advanceId: uuid()
      .notNull()
      .references(() => staffAdvances.id),
    slipId: uuid().references(() => salarySlips.id),
    amount: money().notNull(),
    returnedOn: date().notNull(),
    note: varchar({ length: 255 }),
    createdBy: text().references(() => user.id),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("staff_advance_returns_advance_slip_uq").on(t.advanceId, t.slipId),
    index("staff_advance_returns_slip_idx").on(t.slipId),
    index("staff_advance_returns_org_idx").on(t.organizationId),
    check("staff_advance_returns_amount_valid", sql`"amount" >= 0`),
  ],
);

export const payrollEntryKindEnum = pgEnum("payroll_entry_kind", [
  "opening_due",
  "opening_due_changed",
  "opening_due_closed",
  "month_added",
  "month_changed",
  "month_reopened",
  "payment",
  "payment_cancelled",
  "advance_opening",
  "advance_given",
  "advance_taken_back",
  "advance_returned",
  "advance_closed",
]);

/**
 * THE PAYROLL LEDGER. Append-only: `payroll_ledger_append_only_trg` (hand-written
 * in this table's migration) refuses UPDATE and DELETE, as the fee ledger's does.
 * A mistake is put right by a new line. No `updated_at`, on purpose.
 *
 * `due_change` moves what the school owes the person; `advance_change` moves
 * what the person owes the school. They are never set against each other.
 */
export const payrollLedgerEntries = pgTable(
  "payroll_ledger_entries",
  {
    ...tenant,
    staffId: uuid()
      .notNull()
      .references(() => staff.id),
    kind: payrollEntryKindEnum().notNull(),
    dueChange: money().notNull().default("0"),
    advanceChange: money().notNull().default("0"),
    /** The pay month the line is about, when it is about one. */
    month: payMonth(),
    entryDate: date().notNull(),
    note: varchar({ length: 500 }),
    slipId: uuid().references(() => salarySlips.id),
    paymentId: uuid().references(() => salaryPayments.id),
    advanceId: uuid().references(() => staffAdvances.id),
    openingDueId: uuid().references(() => salaryOpeningDues.id),
    createdBy: text().references(() => user.id),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("payroll_ledger_school_date_idx").on(t.schoolId, t.entryDate),
    index("payroll_ledger_staff_date_idx").on(t.staffId, t.entryDate),
    index("payroll_ledger_org_idx").on(t.organizationId),
  ],
);
