import {
  payDayBasisEnum,
  payKindEnum,
  payrollEntryKindEnum,
  payrollLineKindEnum,
  payrollWayEnum,
  salaryPaymentModeEnum,
  suspendedPayEnum,
  unpaidDaysFromEnum,
} from "@repo/db/schema";
import { z } from "zod";

/**
 * PAYROLL (ADR-088, full payroll ADR-091). Money travels as decimal strings, as it does for fees, but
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
export const payrollWaySchema = z.enum(payrollWayEnum.enumValues);
export const payDayBasisSchema = z.enum(payDayBasisEnum.enumValues);
export const unpaidDaysFromSchema = z.enum(unpaidDaysFromEnum.enumValues);
export const suspendedPaySchema = z.enum(suspendedPayEnum.enumValues);
export type PayrollWay = z.infer<typeof payrollWaySchema>;
export type PayDayBasis = z.infer<typeof payDayBasisSchema>;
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

export const slipLineSchema = z.object({ label: z.string(), note: z.string().nullable(), amount: z.string() });
/** Every line of a full month's slip. Earnings are signed; deductions are what they take away. */
export const slipDetailSchema = z.object({
  /** The month's salary before anything is cut, and the part of it for the days employed. */
  full: z.string(),
  employed: z.string(),
  earnings: z.array(slipLineSchema),
  deductions: z.array(slipLineSchema),
  worked: z.number().nullable(),
  paidLeave: z.number().nullable(),
  late: z.number().nullable(),
  unpaid: z.number(),
  notEmployed: z.number().int(),
  /** One letter a day: P present, T late, D on duty, X worked on a day off, A absent, V/v paid or unpaid leave, H/h half day, O day off, U not marked, F not here yet, N before attendance began, - not employed. */
  strip: z.string().nullable(),
});
export type SlipDetail = z.infer<typeof slipDetailSchema>;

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
  /** How it was worked out. Null for a month the school only tracked. */
  detail: slipDetailSchema.nullable(),
});
export type SalarySlipRow = z.infer<typeof salarySlipSchema>;

export const payrollSettingsSchema = z.object({
  firstMonth: z.string(),
  dueDay: z.number().int(),
  /** How the open month is run, and a change already saved for a later one. */
  way: payrollWaySchema,
  nextWay: z.object({ way: payrollWaySchema, month: z.string() }).nullable(),
  /** The month a change of way would count from. */
  wayChangesFrom: z.string(),
  dayBasis: payDayBasisSchema,
  unpaidFrom: unpaidDaysFromSchema,
  unusedLeaveTypeId: z.uuid().nullable(),
});

/** An amount added to or cut from one month's slip. */
export const payrollLineSchema = z.object({
  id: z.uuid(),
  staffId: z.uuid(),
  month: z.string(),
  kind: z.enum(payrollLineKindEnum.enumValues),
  /** The final month a correction is for. */
  forMonth: z.string().nullable(),
  label: z.string(),
  note: z.string().nullable(),
  amount: z.string(),
});
export type PayrollLine = z.infer<typeof payrollLineSchema>;

/** One person in a month that isn't finalised for them yet. Worked out on every read. */
export const payrollDraftPersonSchema = z.object({
  staffId: z.uuid(),
  /** What stops this person being finalised. */
  problem: z.enum(["no_salary", "needs_days", "suspended", "short", "mismatch"]).nullable(),
  slip: salarySlipSchema.omit({ id: true }).nullable(),
  /** How much the deductions are more than the pay. */
  short: z.string().nullable(),
  /** `mismatch`: every pay is worked out twice, and this is what the second one came to (ADR-112). */
  second: z.string().nullable(),
  /** One day's pay and the most days to type, for someone paid by the day. */
  rate: z.string().nullable(),
  maxDays: z.number().int().nullable(),
  unmarked: z.array(z.string()),
  heldReason: z.string().nullable(),
  typedDays: z.number().nullable(),
  suspendedPay: suspendedPaySchema.nullable(),
  /** Set when this month takes back a different amount than usual. */
  advanceTyped: z.string().nullable(),
  /** All they owe in advances, before this month takes anything back. */
  advanceOwed: z.string(),
  lines: z.array(payrollLineSchema),
});
export type PayrollDraftPerson = z.infer<typeof payrollDraftPersonSchema>;

export const payrollDraftSchema = z.object({
  month: z.string(),
  /** The first day it can be finalised: its last day. */
  opensOn: z.string(),
  open: z.boolean(),
  /** Where unpaid days come from here. Typed when attendance isn't started. */
  unpaidFrom: unpaidDaysFromSchema,
  countUnmarked: z.boolean(),
  /** Working days with someone not marked, oldest first. */
  unmarked: z.array(z.object({ date: z.string(), staffIds: z.array(z.uuid()) })),
  people: z.array(payrollDraftPersonSchema),
  /** Things that stop the finalise. */
  toFix: z.number().int(),
  /** Who would be finalised now and not held, and their total. */
  ready: z.number().int(),
  net: z.string(),
});
export type PayrollDraft = z.infer<typeof payrollDraftSchema>;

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
  reason: z.enum(["no_salary", "needs_days", "suspended", "ready", "mismatch"]),
  /** One day's pay, for someone paid by the day. */
  rate: z.string().nullable(),
  maxDays: z.number().int().nullable(),
  /** What they would get, when it can be worked out. */
  net: z.string().nullable(),
  /** The part of `net` for the days they were suspended. The rest was worked, so it is paid either way. */
  stopped: z.string().nullable(),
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
  nextMonth: z.object({ month: z.string(), dueOn: z.string(), way: payrollWaySchema }).nullable(),
  /** Months whose day has come but which nobody has added yet. */
  overdueMonths: z.array(z.string()),
  /** Salary owed from earlier months: how many people. For the menu. */
  duePeople: z.number().int(),
  /** Staff attendance has started here, so it can be asked for unpaid days. */
  attendanceOn: z.boolean(),
  /** Leave that can be paid out when someone leaves. */
  payOutTypes: z.array(z.object({ id: z.uuid(), name: z.string() })),
});
export type PayrollInfo = z.infer<typeof payrollSetupInfoSchema>;

/**
 * People the newest month is still waiting on, or things to fix in a draft that
 * can be finalised. For the menu, and read on its own: it works out the month.
 */
export const payrollWaitingCountSchema = z.number().int();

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
      way: payrollWaySchema,
      /** Full payroll: people on hold, who aren't in the figures above. */
      held: z.number().int(),
      /** Full payroll: people still without a slip, who aren't on hold. */
      leftOut: z.number().int(),
      waiting: z.array(payrollWaitingSchema),
    })
    .nullable(),
  /** The open month, when full payroll runs it and it has begun. */
  draft: payrollDraftSchema.nullable(),
  /** The month the page is about: the draft from its last day on, the newest added one before that. */
  currentMonth: z.string().nullable(),
  dues: z.array(salaryDueSchema),
  advancesOwed: z.string(),
  advancesPeople: z.number().int(),
  /** People who left and aren't settled yet. */
  leavers: z.array(z.object({ staffId: z.uuid(), toPay: z.string() })),
});

/** Days that changed after a month's pay was fixed: a last day typed late, a joining date put right, a new holiday. */
export const changedPaySchema = z.object({
  staffId: z.uuid(),
  month: z.string(),
  /** Null when that month never paid them. */
  slipId: z.uuid().nullable(),
  /** What the slip earned, and what the days on record come to now. */
  was: z.string(),
  now: z.string(),
  /** Still to be put right, after anything already typed for it. Signed. */
  amount: z.string(),
  /**
   * How: a line on the open month, the slip worked out again, a new amount on
   * the slip, or nothing the app can do because the money is already with them.
   * `missed`: they were entered after that month was done, so it has no pay for them.
   */
  fix: z.enum(["line", "again", "slip", "settle", "missed"]),
});
export type ChangedPay = z.infer<typeof changedPaySchema>;

export const payrollMonthInput = z.object({ month: payMonthSchema.optional() });
export const payrollMonthSchema = z.object({
  month: z.string(),
  added: z.boolean(),
  addedOn: z.string().nullable(),
  /** Added on its day with nobody pressing anything. */
  byItself: z.boolean(),
  dueOn: z.string(),
  /** False once a newer month took over, and what's unpaid here counts as salary due. */
  isLatest: z.boolean(),
  way: payrollWaySchema,
  /** Who finalised or added it. */
  by: z.string().nullable(),
  /** Full payroll: everyone while it is a draft, and after that whoever still has no slip. */
  draft: payrollDraftSchema.nullable(),
  /** Whether a finalised month can go back to a draft, and if not, why. */
  reopen: z.enum(["yes", "paid", "later"]).nullable(),
  /** The month a correction goes into, and the lines already waiting for it. */
  next: z.object({ month: z.string(), lines: z.array(payrollLineSchema) }).nullable(),
  months: z.array(z.string()),
  people: z.array(payrollPersonSchema),
  slips: z.array(salarySlipSchema),
  /** What a normal month pays, per person. Null when paid by the day. */
  usual: z.array(z.object({ staffId: z.uuid(), net: z.string().nullable(), raisedOn: z.string().nullable() })),
  waiting: z.array(payrollWaitingSchema),
  /** Full payroll: on the open month for the final ones just before it, and on the newest final one for itself. Tracking: on the month itself. */
  changed: z.array(changedPaySchema),
  payments: z.array(salaryPaymentSchema),
  earlierDue: z.string(),
  earlierPeople: z.number().int(),
  /** The same amount, person by person. */
  earlier: z.array(z.object({ staffId: z.uuid(), left: z.string() })),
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

/** Everything between the school and someone who left, on one page (D7). */
export const payrollSettlementSchema = z.object({
  person: payrollPersonSchema,
  /** Their last month. No slip when it can't be worked out yet. */
  month: z.string(),
  slip: salarySlipSchema.omit({ id: true }).nullable(),
  /** Set once their last month is final, so it can be paid. */
  slipId: z.uuid().nullable(),
  finalised: z.boolean(),
  /** Months before the last one, and old amounts. */
  dues: z.array(salaryDueSchema),
  /** Typed for a month after the last one, and not paid yet. Signed. */
  waiting: z.array(payrollLineSchema),
  /** Months whose pay was fixed before the days changed, and by how much it is out. Signed, and not in the total. */
  changed: z.array(z.object({ month: z.string(), amount: z.string() })),
  /** Still owed to the school after the last pay. */
  advanceOwed: z.string(),
  /** Signed: below zero they owe the school. */
  total: z.string(),
  paysUnusedLeave: z.boolean(),
});
export type PayrollSettlement = z.infer<typeof payrollSettlementSchema>;

/** What saving a salary would change, before it is saved. */
export const salaryPreviewSchema = z.object({
  draft: z.object({ month: z.string(), before: z.string().nullable(), after: z.string().nullable() }).nullable(),
  /** For months that are already final. Signed. */
  arrears: z.object({ month: z.string(), amount: z.string() }).nullable(),
});
export type SalaryPreview = z.infer<typeof salaryPreviewSchema>;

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
  way: payrollWaySchema.default("track"),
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
  /** Counts from the first month that hasn't started. */
  way: payrollWaySchema.optional(),
  dayBasis: payDayBasisSchema.optional(),
  unpaidFrom: unpaidDaysFromSchema.optional(),
  unusedLeaveTypeId: z.uuid().nullable().optional(),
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

const atMonth = { staffId: z.uuid(), month: payMonthSchema };
/** What the office typed about one person's draft. Left out: unchanged. Null: cleared. */
export const payrollAnswerInput = z.object({
  ...atMonth,
  heldReason: reason.nullable().optional(),
  typedDays: days.nullable().optional(),
  suspendedPay: suspendedPaySchema.nullable().optional(),
  advance: wholeRupees.nullable().optional(),
});
export type PayrollAnswerInput = z.infer<typeof payrollAnswerInput>;

/**
 * One id per press of Save, kept while the form is open. A press whose reply
 * was lost is sent again with the same id, and is recorded once.
 */
const pressId = { id: z.uuid().optional() };

export const addPayrollLineInput = z.object({
  ...pressId,
  ...atMonth,
  label: z.string().trim().min(2, "Type what it is for.").max(60),
  direction: z.enum(["add", "cut"]),
  amount: someRupees,
  /** The finalised month this puts right. */
  forMonth: payMonthSchema.optional(),
  /** It is for days that changed after that month was final, so it goes if the month is worked out again. */
  days: z.boolean().optional(),
});
export type AddPayrollLineInput = z.infer<typeof addPayrollLineInput>;
export const removePayrollLineInput = z.object({ lineId: z.uuid() });

export const countUnmarkedInput = z.object({ month: payMonthSchema, on: z.boolean() });
/** The figures on screen when Finalise was pressed. If the draft moved since, it is refused. */
export const finalisePayrollInput = z.object({ month: payMonthSchema, people: z.number().int().min(0), net: z.string() });
export type FinalisePayrollInput = z.infer<typeof finalisePayrollInput>;
/** `again`: work out a finalised, unpaid slip again, for someone who has left (rule C10). */
export const finalisePersonInput = z.object({ ...atMonth, again: z.boolean().optional() });
export const reopenPayrollInput = z.object({ month: payMonthSchema, reason });
export const payrollSettlementInput = z.object({ staffId: z.uuid() });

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

export const addOpeningDueInput = z.object({ ...pressId, staffId: z.uuid(), amount: someRupees, note: text(255).optional() });
export type AddOpeningDueInput = z.infer<typeof addOpeningDueInput>;
export const changeOpeningDueInput = z.object({ openingDueId: z.uuid(), amount: someRupees, note: text(255).optional() });
export type ChangeOpeningDueInput = z.infer<typeof changeOpeningDueInput>;
export const closeOpeningDueInput = z.object({ openingDueId: z.uuid(), reason });

export const giveAdvanceInput = z.object({
  ...pressId,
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
export const returnAdvanceInput = z.object({ ...pressId, advanceId: z.uuid(), amount: someRupees, returnedOn: isoDate, note: text(255).optional() });
export type ReturnAdvanceInput = z.infer<typeof returnAdvanceInput>;
export const closeAdvanceInput = z.object({ advanceId: z.uuid(), reason });

export const printSlipsInput = z.object({ slipIds: z.array(z.uuid()).min(1).max(500) });
export const printPayrollLedgerInput = payrollYearInput.extend({ staffId: z.uuid() });
