import { payKindEnum, payrollEntryKindEnum, salaryPaymentModeEnum } from "@repo/db/schema";
import { z } from "zod";

/**
 * PAYROLL (ADR-088). Money travels as decimal strings, as it does for fees, but
 * payroll only deals in whole rupees, so an input with paise is refused here
 * instead of being rounded somewhere the person can't see.
 */

const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use an ISO date: YYYY-MM-DD.")
  .refine((value) => {
    const parsed = new Date(`${value}T00:00:00Z`);
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
  }, "That date does not exist.");
/** "2026-11" */
export const payMonthSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Use a month: YYYY-MM.");
const wholeRupees = z.string().regex(/^\d{1,7}(\.0{1,2})?$/, "Type whole rupees, like 32000.");
const someRupees = wholeRupees.refine((v) => Number.parseInt(v, 10) > 0, "Type an amount above zero.");
const text = (max: number) => z.string().trim().max(max);
const reason = z.string().trim().min(3, "Type a short reason.").max(255);
/** Days worked, in halves: 19 or 18.5. */
const days = z.number().min(0).max(31).multipleOf(0.5);

export const payKindSchema = z.enum(payKindEnum.enumValues);
export const salaryPaymentModeSchema = z.enum(salaryPaymentModeEnum.enumValues);
export const payrollEntryKindSchema = z.enum(payrollEntryKindEnum.enumValues);
export type SalaryPaymentMode = z.infer<typeof salaryPaymentModeSchema>;
export type PayrollEntryKind = z.infer<typeof payrollEntryKindSchema>;

// ---------------------------------------------------------------------------
// Shared pieces
// ---------------------------------------------------------------------------

export const payrollPersonSchema = z.object({
  staffId: z.uuid(),
  name: z.string(),
  employeeCode: z.string(),
  designation: z.string().nullable(),
  teaching: z.boolean(),
  joinedOn: z.string().nullable(),
  leftOn: z.string().nullable(),
  suspended: z.boolean(),
  /** The signed-in person. They can't change their own pay unless they are the org admin. */
  isMe: z.boolean(),
});
export type PayrollPerson = z.infer<typeof payrollPersonSchema>;

export const salarySlipSchema = z.object({
  id: z.uuid(),
  staffId: z.uuid(),
  month: z.string(),
  payKind: payKindSchema,
  salary: z.string(),
  days: z.number(),
  daysInMonth: z.number().int(),
  earned: z.string(),
  pf: z.string(),
  esi: z.string(),
  professionalTax: z.string(),
  tds: z.string(),
  advance: z.string(),
  /** Signed: added or cut for this month only. */
  change: z.string(),
  changeReason: z.string().nullable(),
  net: z.string(),
  paid: z.string(),
  left: z.string(),
  held: z.boolean(),
  heldReason: z.string().nullable(),
});
export type SalarySlipRow = z.infer<typeof salarySlipSchema>;

export const payrollSettingsSchema = z.object({ firstMonth: z.string(), dueDay: z.number().int() });

/** Salary owed from an earlier month, or from before mskool. */
export const salaryDueSchema = z.object({
  kind: z.enum(["month", "opening"]),
  /** The slip's id, or the old amount's. */
  id: z.uuid(),
  staffId: z.uuid(),
  month: z.string().nullable(),
  amount: z.string(),
  paid: z.string(),
  left: z.string(),
  held: z.boolean(),
  note: z.string().nullable(),
});
export type SalaryDue = z.infer<typeof salaryDueSchema>;

export const salaryPaymentSchema = z.object({
  id: z.uuid(),
  slipId: z.uuid().nullable(),
  openingDueId: z.uuid().nullable(),
  month: z.string().nullable(),
  amount: z.string(),
  paidOn: z.string(),
  mode: salaryPaymentModeSchema,
  reference: z.string().nullable(),
  by: z.string().nullable(),
  cancelled: z.boolean(),
  cancelReason: z.string().nullable(),
});
export type SalaryPaymentRow = z.infer<typeof salaryPaymentSchema>;

/** Why someone isn't in an added month yet. `ready` needs only a press of Add. */
export const payrollWaitingSchema = z.object({
  staffId: z.uuid(),
  reason: z.enum(["no_salary", "needs_days", "suspended", "ready"]),
  /** One day's pay, for someone paid by the day. */
  rate: z.string().nullable(),
  maxDays: z.number().int().nullable(),
  /** What they would get, when it can be worked out. */
  net: z.string().nullable(),
});
export type PayrollWaiting = z.infer<typeof payrollWaitingSchema>;

// ---------------------------------------------------------------------------
// Reads
// ---------------------------------------------------------------------------

export const payrollSetupInfoSchema = z.object({
  today: z.string(),
  settings: payrollSettingsSchema.nullable(),
  /** The newest month with salaries added. */
  latestMonth: z.string().nullable(),
  /** The month that comes next, and the day its salaries are added. */
  nextMonth: z.object({ month: z.string(), dueOn: z.string() }).nullable(),
  /** Months whose day has come but which nobody has added yet. */
  overdueMonths: z.array(z.string()),
  /** Salary owed from earlier months: how many people. For the menu. */
  duePeople: z.number().int(),
  /** People the newest month is still waiting on. For the menu. */
  waiting: z.number().int(),
});
export type PayrollInfo = z.infer<typeof payrollSetupInfoSchema>;

export const payrollYearInput = z.object({
  /** The year April starts in: 2026 is April 2026 to March 2027. */
  year: z.number().int().min(2000).max(2100).optional(),
});

export const payrollHomeSchema = z.object({
  year: z.number().int(),
  years: z.array(z.number().int()),
  people: z.array(payrollPersonSchema),
  slips: z.array(salarySlipSchema),
  /** The newest month, whichever year is on screen. */
  latest: z
    .object({
      month: z.string(),
      net: z.string(),
      paid: z.string(),
      people: z.number().int(),
      paidPeople: z.number().int(),
      waiting: z.array(payrollWaitingSchema),
    })
    .nullable(),
  dues: z.array(salaryDueSchema),
  advancesOwed: z.string(),
  advancesPeople: z.number().int(),
});

export const payrollMonthInput = z.object({ month: payMonthSchema.optional() });
export const payrollMonthSchema = z.object({
  month: z.string(),
  added: z.boolean(),
  addedOn: z.string().nullable(),
  /** Added on its day with nobody pressing anything. */
  byItself: z.boolean(),
  dueOn: z.string(),
  /** A newer month has been added, so what's unpaid here counts as salary due. */
  isLatest: z.boolean(),
  months: z.array(z.string()),
  people: z.array(payrollPersonSchema),
  slips: z.array(salarySlipSchema),
  /** What a normal month pays, per person. Null when paid by the day. */
  usual: z.array(z.object({ staffId: z.uuid(), net: z.string().nullable(), raisedOn: z.string().nullable() })),
  waiting: z.array(payrollWaitingSchema),
  payments: z.array(salaryPaymentSchema),
  earlierDue: z.string(),
  earlierPeople: z.number().int(),
});
export type PayrollMonth = z.infer<typeof payrollMonthSchema>;

export const payrollDuesSchema = z.object({
  people: z.array(payrollPersonSchema),
  dues: z.array(salaryDueSchema),
  advancesOwed: z.string(),
});

export const salaryRowSchema = z.object({
  id: z.uuid(),
  staffId: z.uuid(),
  payKind: payKindSchema,
  amount: z.string(),
  pf: z.string(),
  esi: z.string(),
  professionalTax: z.string(),
  tds: z.string(),
  effectiveFrom: z.string(),
  note: z.string().nullable(),
  by: z.string().nullable(),
});
export type SalaryHistoryRow = z.infer<typeof salaryRowSchema>;

export const payrollSalariesSchema = z.object({
  people: z.array(payrollPersonSchema),
  /** The salary in force today, per person. */
  current: z.array(salaryRowSchema),
  /** A raise typed ahead of time, per person. */
  upcoming: z.array(salaryRowSchema),
});

export const staffAdvanceSchema = z.object({
  id: z.uuid(),
  staffId: z.uuid(),
  amount: z.string(),
  givenOn: z.string(),
  monthly: z.string(),
  takeBackFrom: z.string(),
  reason: z.string().nullable(),
  beforeMskool: z.boolean(),
  owed: z.string(),
  returns: z.array(z.object({ id: z.uuid(), amount: z.string(), month: z.string().nullable(), returnedOn: z.string(), note: z.string().nullable() })),
  closedReason: z.string().nullable(),
});
export type StaffAdvanceRow = z.infer<typeof staffAdvanceSchema>;

export const payrollAdvancesSchema = z.object({
  people: z.array(payrollPersonSchema),
  advances: z.array(staffAdvanceSchema),
  /** The first month an advance given now can come out of. */
  nextMonth: z.string(),
});

export const payrollPersonPageSchema = z.object({
  person: payrollPersonSchema,
  salaries: z.array(salaryRowSchema),
  usual: z.string().nullable(),
  slips: z.array(salarySlipSchema),
  dues: z.array(salaryDueSchema),
  payments: z.array(salaryPaymentSchema),
  advances: z.array(staffAdvanceSchema),
});

export const payrollLedgerTotalsSchema = z.object({
  start: z.string(),
  added: z.string(),
  paid: z.string(),
  due: z.string(),
  advance: z.string(),
});

export const payrollLedgerPeopleSchema = z.object({
  year: z.number().int(),
  years: z.array(z.number().int()),
  people: z.array(payrollPersonSchema),
  totals: payrollLedgerTotalsSchema,
  rows: z.array(payrollLedgerTotalsSchema.extend({ staffId: z.uuid() })),
});

export const payrollLedgerLineSchema = z.object({
  id: z.uuid(),
  staffId: z.uuid(),
  kind: payrollEntryKindSchema,
  date: z.string(),
  month: z.string().nullable(),
  /** Signed. Plus: the school owes more. Minus: it owes less. */
  dueChange: z.string(),
  /** Signed. Plus: the person owes more. */
  advanceChange: z.string(),
  note: z.string().nullable(),
  slipId: z.uuid().nullable(),
  by: z.string().nullable(),
  /** The balances after this line. Only on one person's ledger. */
  due: z.string().nullable(),
  advance: z.string().nullable(),
});
export type PayrollLedgerLine = z.infer<typeof payrollLedgerLineSchema>;

export const payrollLedgerLinesInput = payrollYearInput.extend({
  staffId: z.uuid().optional(),
  show: z.enum(["all", "pay", "payments", "advances"]).default("all"),
  page: z.number().int().min(1).default(1),
  pageSize: z.number().int().min(1).max(500).default(50),
});
export type PayrollLedgerLinesInput = z.infer<typeof payrollLedgerLinesInput>;

export const payrollLedgerLinesSchema = z.object({
  year: z.number().int(),
  years: z.array(z.number().int()),
  people: z.array(payrollPersonSchema),
  totals: payrollLedgerTotalsSchema,
  /** One person's balances when the year opened. */
  opening: z.object({ due: z.string(), advance: z.string() }).nullable(),
  total: z.number().int(),
  lines: z.array(payrollLedgerLineSchema),
});

/** A person's own pay, newest month first (W5, W8). On hold it isn't ready, and no reason is given. */
export const mySalarySchema = z.object({
  months: z.array(z.object({ month: z.string(), slip: salarySlipSchema.nullable(), payments: z.array(salaryPaymentSchema) })),
  advanceOwed: z.string(),
  /** Owed to them from before mskool, and not paid yet. */
  oldDue: z.string(),
});
export type MySalary = z.infer<typeof mySalarySchema>;

export const payrollAccessSchema = z.array(
  z.object({ name: z.string(), role: z.string(), read: z.boolean(), manage: z.boolean(), pay: z.boolean() }),
);

// ---------------------------------------------------------------------------
// Writes
// ---------------------------------------------------------------------------

const salaryFigures = z.object({
  staffId: z.uuid(),
  payKind: payKindSchema,
  /** The month's salary or one day's pay. "0" only when the school doesn't pay them. */
  amount: wholeRupees,
  pf: wholeRupees.default("0"),
  esi: wholeRupees.default("0"),
  professionalTax: wholeRupees.default("0"),
  tds: wholeRupees.default("0"),
});
const realSalary = (v: { payKind: string; amount: string }) => v.payKind === "none" || Number.parseInt(v.amount, 10) > 0;
const realSalaryError = { message: "Type an amount above zero.", path: ["amount"] };

export const startPayrollInput = z.object({
  firstMonth: payMonthSchema,
  dueDay: z.number().int().min(1).max(28).default(1),
  people: z
    .array(
      salaryFigures
        .extend({
          /** From before mskool: what they still owe, and what the school owes them. */
          advanceOwed: wholeRupees.default("0"),
          /** How much of that advance comes out of each month's pay. Left out, all of it at once. */
          advanceMonthly: wholeRupees.optional(),
          salaryOwed: wholeRupees.default("0"),
        })
        .refine(realSalary, realSalaryError),
    )
    .max(1000),
});
export type StartPayrollInput = z.infer<typeof startPayrollInput>;

export const updatePayrollSettingsInput = z.object({
  dueDay: z.number().int().min(1).max(28).optional(),
  /** Only before any month has been added. */
  firstMonth: payMonthSchema.optional(),
});
export type UpdatePayrollSettingsInput = z.infer<typeof updatePayrollSettingsInput>;

export const setSalaryInput = salaryFigures
  .extend({ effectiveFrom: isoDate, note: text(255).optional() })
  .refine(realSalary, realSalaryError);
export type SetSalaryInput = z.infer<typeof setSalaryInput>;

export const addPayrollMonthInput = z.object({ month: payMonthSchema });

export const addToMonthInput = z.object({
  staffId: z.uuid(),
  month: payMonthSchema,
  days: days.optional(),
  /** Pay a different amount this month. Needs a reason. */
  amount: wholeRupees.optional(),
  reason: text(255).optional(),
});
export type AddToMonthInput = z.infer<typeof addToMonthInput>;

export const changeSlipInput = z.object({
  slipId: z.uuid(),
  /** What they get this month. Left out, the figure follows the days and advance. */
  amount: wholeRupees.optional(),
  days: days.optional(),
  /** Advance taken back this month. */
  advance: wholeRupees.optional(),
  reason: text(255).optional(),
});
export type ChangeSlipInput = z.infer<typeof changeSlipInput>;

export const holdSlipInput = z.object({ slipId: z.uuid(), reason: reason.nullable() });

export const recordSalaryPaymentsInput = z.object({
  /** One id per press of Save, so a retry on a bad network records it once. */
  batchId: z.uuid(),
  paidOn: isoDate,
  mode: salaryPaymentModeSchema,
  reference: text(100).optional(),
  targets: z
    .array(z.object({ kind: z.enum(["month", "opening"]), id: z.uuid(), amount: someRupees }))
    .min(1)
    .max(1000),
});
export type RecordSalaryPaymentsInput = z.infer<typeof recordSalaryPaymentsInput>;

export const cancelSalaryPaymentInput = z.object({ paymentId: z.uuid(), reason });

export const addOpeningDueInput = z.object({ staffId: z.uuid(), amount: someRupees, note: text(255).optional() });
export type AddOpeningDueInput = z.infer<typeof addOpeningDueInput>;
export const changeOpeningDueInput = z.object({ openingDueId: z.uuid(), amount: someRupees, note: text(255).optional() });
export type ChangeOpeningDueInput = z.infer<typeof changeOpeningDueInput>;
export const closeOpeningDueInput = z.object({ openingDueId: z.uuid(), reason });

export const giveAdvanceInput = z.object({
  staffId: z.uuid(),
  amount: someRupees,
  givenOn: isoDate,
  monthly: someRupees,
  takeBackFrom: payMonthSchema,
  reason: text(255).optional(),
});
export type GiveAdvanceInput = z.infer<typeof giveAdvanceInput>;
export const updateAdvanceInput = z.object({ advanceId: z.uuid(), monthly: someRupees, takeBackFrom: payMonthSchema });
export type UpdateAdvanceInput = z.infer<typeof updateAdvanceInput>;
export const returnAdvanceInput = z.object({ advanceId: z.uuid(), amount: someRupees, returnedOn: isoDate, note: text(255).optional() });
export type ReturnAdvanceInput = z.infer<typeof returnAdvanceInput>;
export const closeAdvanceInput = z.object({ advanceId: z.uuid(), reason });

export const printSlipsInput = z.object({ slipIds: z.array(z.uuid()).min(1).max(500) });
export const printPayrollLedgerInput = payrollYearInput.extend({ staffId: z.uuid() });
