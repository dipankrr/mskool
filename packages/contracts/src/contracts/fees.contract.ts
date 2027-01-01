import {
  feeConcessions,
  feeHeads,
  feeInstallments,
  feePayments,
  feeRefunds,
  feeStructureLines,
  feeStructures,
  financialTransactions,
  financialTransactionTypeEnum,
  feeLinePeriods,
  lateFeeRules,
  openingBalances,
  paymentAllocations,
  studentFeeAssignments,
  studentOptionalFeeSubscriptions,
} from "@repo/db/schema";
import { createInsertSchema, createSelectSchema } from "drizzle-zod";
import { z } from "zod";
import { imageRefSchema, uploadRequestSchema } from "./storage.contract";

/**
 * FEES — Phase 4. This file grows with the phase: F3 owns the configuration
 * vocabulary (heads, structures, lines, late-fee rules, subscriptions, and
 * the concession shape); F4 adds the billing engine's inputs (assignment,
 * generation, late-fee maths), F5 the collection shapes (payments,
 * allocations, refunds, ledger reads).
 *
 * Same derivation as every contract here: schemas come from the Drizzle table
 * via drizzle-zod, so a column change surfaces as a validation-type error
 * rather than drifting silently (the type chain in AGENTS.md).
 */

/**
 * Drizzle's `date()` yields a `string`, not a `Date` — a calendar date has no
 * time or zone to preserve. Validated as ISO `YYYY-MM-DD`, which is what
 * Postgres accepts and what the client sends. (Shared with term.contract.ts,
 * which owns the rationale.)
 */
const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use an ISO date: YYYY-MM-DD.")
  .refine((value) => {
    const parsed = new Date(`${value}T00:00:00Z`);
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
  }, "That date does not exist.");

/**
 * HARD RULE 4's input face: money arrives as a DECIMAL STRING — never a JS
 * number, never a float. `12`, `12.5` and `12.50` are accepted; `1e3`,
 * `12.999` and `NaN` are refused with a field-level message instead of a
 * Postgres one. The database's numeric(10,2) stays the final authority; this
 * only keeps float from ever touching the wire.
 */
const money = z
  .string()
  .regex(/^\d{1,8}(\.\d{1,2})?$/, "Use a decimal amount like 1250.00.");

/** The payment modes, shared with the select-schema shape below. */
export const feePaymentModeSchema = z.enum([
  "cash",
  "upi",
  "cheque",
  "neft_rtgs",
  "card",
  "dd",
  "online_portal",
]);

/**
 * S1 (F4): the counter wire. Staff can record desk collections only —
 * `online_portal` is written exclusively by the webhook's system path via an
 * internal opts parameter, never from the wire contract.
 */
export const feeCounterPaymentModeSchema = z.enum([
  "cash",
  "upi",
  "cheque",
  "neft_rtgs",
  "card",
  "dd",
]);

/** The refund modes — no online_portal (the gateway refunds through itself). */
const feeRefundModeSchema = z.enum(["cash", "upi", "cheque", "neft_rtgs", "dd"]);

// ---------------------------------------------------------------------------
// Fee heads
// ---------------------------------------------------------------------------

export const feeHeadSelectSchema = createSelectSchema(feeHeads);
export type FeeHead = z.infer<typeof feeHeadSelectSchema>;

export const createFeeHeadSchema = createInsertSchema(feeHeads, {
  name: z.string().min(1).max(150),
  shortCode: z.string().min(1).max(20).nullish(),
  description: z.string().min(1).max(255).nullish(),
})
  .omit({
    id: true,
    // Both come from the authenticated scope, never from the payload.
    organizationId: true,
    schoolId: true,
    isActive: true, // new heads are active; retirement is its own act
    createdBy: true, // the caller's identity, not the payload
    createdAt: true,
    updatedAt: true,
  })
  .refine((v) => !v.isTaxable || v.taxPercentage != null, {
    message: "A taxable fee head needs a tax percentage.",
    path: ["taxPercentage"],
  });
export type CreateFeeHeadInput = z.infer<typeof createFeeHeadSchema>;

/** Rename, re-code, re-categorise, re-tax. Nothing structural is patchable. */
export const updateFeeHeadSchema = createInsertSchema(feeHeads, {
  name: z.string().min(1).max(150),
  shortCode: z.string().min(1).max(20).nullish(),
  description: z.string().min(1).max(255).nullish(),
})
  .omit({
    id: true,
    organizationId: true,
    schoolId: true,
    createdBy: true,
    createdAt: true,
    updatedAt: true,
  })
  .partial()
  .refine((v) => !v.isTaxable || v.taxPercentage != null, {
    message: "A taxable fee head needs a tax percentage.",
    path: ["taxPercentage"],
  });
export type UpdateFeeHeadInput = z.infer<typeof updateFeeHeadSchema>;

// ---------------------------------------------------------------------------
// Fee structures
// ---------------------------------------------------------------------------

export const feeStructureSelectSchema = createSelectSchema(feeStructures);
export type FeeStructure = z.infer<typeof feeStructureSelectSchema>;

/**
 * The class-level template for one year. `academicYearId` and `classId` are
 * the parents this create NAMES (the use-branches addressing rule) — the
 * service re-reads both through the caller's scope (the section-service
 * pattern), because a FK proves a row exists, not that it belongs to your
 * tenant.
 */
export const createFeeStructureSchema = createInsertSchema(feeStructures, {
  name: z.string().min(1).max(150),
})
  .omit({
    id: true,
    organizationId: true,
    schoolId: true,
    isActive: true,
    billingStartedAt: true, // set by Start billing, never sent
    createdBy: true,
    createdAt: true,
    updatedAt: true,
  })
  .refine((v) => !v.name || v.name.trim().length > 0, {
    message: "The structure needs a name.",
    path: ["name"],
  });
export type CreateFeeStructureInput = z.infer<typeof createFeeStructureSchema>;

export const updateFeeStructureSchema = createInsertSchema(feeStructures, {
  name: z.string().min(1).max(150),
})
  .omit({
    id: true,
    organizationId: true,
    schoolId: true,
    academicYearId: true, // not patchable — the year is the template's address
    classId: true, // not patchable — moving would orphan resolved assignments
    billingStartedAt: true, // set by Start billing, never sent
    createdBy: true,
    createdAt: true,
    updatedAt: true,
  })
  .partial();
export type UpdateFeeStructureInput = z.infer<typeof updateFeeStructureSchema>;

// ---------------------------------------------------------------------------
// Fee structure lines
// ---------------------------------------------------------------------------

export const feeStructureLineSelectSchema = createSelectSchema(feeStructureLines).omit({ breakups: true });
export type FeeStructureLine = z.infer<typeof feeStructureLineSelectSchema>;

export const feeLineFrequencySchema = z.enum([
  "monthly",
  "quarterly",
  "half_yearly",
  "term_wise",
  "once",
]);
export type FeeLineFrequency = z.infer<typeof feeLineFrequencySchema>;

export const feeWhoPaysSchema = z.enum(["everyone", "new_students"]);

/**
 * What a once-only fee is made of, printed on receipts and admission slips
 * (ADR-133). The parts must add up to the fee's amount; the service checks.
 */
export const feeBreakupSchema = z
  .array(
    z.object({
      name: z.string().trim().min(1, "Every part needs a name.").max(60),
      amount: money.refine((v) => Number(v) > 0, { message: "Every part needs an amount." }),
    }),
  )
  .max(30)
  .refine((parts) => new Set(parts.map((p) => p.name.toLowerCase())).size === parts.length, {
    message: "Two parts have the same name.",
  });
export type FeeBreakup = z.infer<typeof feeBreakupSchema>;

/**
 * One fee inside a structure: how often, how much per period, who pays, and
 * which periods it charges. Leave `periodKeys` out and a new line starts from
 * the months the school charges. Uniqueness (structure, head) is the database's
 * `fee_structure_lines_structure_head_uq` (ADR-022), not pre-checked here.
 */
export const createFeeStructureLineSchema = z.object({
  feeHeadId: z.uuid(),
  frequency: feeLineFrequencySchema,
  amount: money,
  whoPays: feeWhoPaysSchema.optional(),
  periodKeys: z.array(z.string().min(1).max(60)).optional(),
  breakup: feeBreakupSchema.optional(),
});
export type CreateFeeStructureLineInput = z.infer<typeof createFeeStructureLineSchema>;

/** The head is not patchable. A created due keeps its own amount. */
export const updateFeeStructureLineSchema = z.object({
  frequency: feeLineFrequencySchema.optional(),
  amount: money.optional(),
  whoPays: feeWhoPaysSchema.optional(),
  periodKeys: z.array(z.string().min(1).max(60)).optional(),
  /** Left out: no change. Empty: taken off. */
  breakup: feeBreakupSchema.optional(),
});
export type UpdateFeeStructureLineInput = z.infer<typeof updateFeeStructureLineSchema>;

export const feeLinePeriodSelectSchema = createSelectSchema(feeLinePeriods);
export type FeeLinePeriod = z.infer<typeof feeLinePeriodSelectSchema>;

/** A structure line with its schedule, one row per period it charges. */
export const feeStructureLineWithPeriodsSchema = feeStructureLineSelectSchema.extend({
  periods: z.array(feeLinePeriodSelectSchema),
  breakup: z.array(z.object({ name: z.string(), amount: z.string() })),
});

/** Changes one schedule row. */
export const updateLinePeriodSchema = z
  .object({ amount: money.optional(), dueDate: isoDate.optional() })
  .refine((v) => v.amount !== undefined || v.dueDate !== undefined, {
    message: "Change the amount or the due date.",
  });
export type UpdateLinePeriodInput = z.infer<typeof updateLinePeriodSchema>;

/** Several schedule rows changed in one save. */
export const updateLinePeriodsInput = z.object({
  periods: z
    .array(
      z
        .object({ id: z.uuid(), amount: money.optional(), dueDate: isoDate.optional() })
        .refine((v) => v.amount !== undefined || v.dueDate !== undefined, {
          message: "Change the amount or the due date.",
        }),
    )
    .min(1)
    .max(100),
});

/** One plan put on other classes that have none. */
export const copyFeeStructureInput = z.object({
  classes: z
    .array(z.object({ classId: z.uuid(), name: z.string().trim().min(1).max(150) }))
    .min(1)
    .max(60),
});

export const periodOptionSchema = z.object({
  key: z.string(),
  label: z.string(),
  startDate: isoDate,
  endDate: isoDate,
  dueDate: isoDate,
  termId: z.uuid().nullable(),
});

/** One school's fee choices for one session. */
export const feeSessionSettingsSchema = z.object({
  chargedMonths: z.array(z.string().regex(/^\d{4}-\d{2}$/)),
  dueDay: z.number().int().min(1).max(31),
  receiptPrefix: z.string().min(1).max(20),
  nextReceiptNumber: z.number().int().min(1),
  /**
   * Fee heads the school already collected before its first day on mskool
   * (ADR-087): their one-time and per-term lines starting before that day are
   * not billed this session, to students who joined before it.
   */
  takenBeforeMskool: z.array(z.uuid()).max(200),
});
export const updateFeeSessionSettingsSchema = feeSessionSettingsSchema.partial().extend({
  receiptPrefix: z
    .string()
    .regex(/^[A-Za-z0-9]{1,20}$/, "Use letters and numbers only.")
    .optional(),
  /**
   * Also bring the session's existing fees in line with new charged months and
   * due day, for periods no due has been created for yet (decision 12). Dues
   * already created never change.
   */
  applyToFees: z.boolean().optional(),
});

/** What saving settings did to existing fees, when asked to. */
export const feeSessionSettingsSavedSchema = feeSessionSettingsSchema.extend({
  applied: z
    .object({
      linesUpdated: z.number().int(),
      /** Periods left as they were because dues already exist for them. */
      periodsKept: z.number().int(),
    })
    .optional(),
});
export type UpdateFeeSessionSettingsInput = z.infer<typeof updateFeeSessionSettingsSchema>;

// ---------------------------------------------------------------------------
// Late fee rules
// ---------------------------------------------------------------------------

export const lateFeeRuleSelectSchema = createSelectSchema(lateFeeRules);
export type LateFeeRule = z.infer<typeof lateFeeRuleSelectSchema>;

/**
 * A school-wide rule when `feeStructureId` is null, or one narrowed to a
 * structure. Precedence is `pickLateFeeRule`'s policy, not a constraint: the
 * rule in effect when the due fell due, the latest start winning and a
 * structure-named rule breaking a tie.
 */
export const createLateFeeRuleSchema = createInsertSchema(lateFeeRules, {
  value: money,
  maxLateFee: money.nullish(),
  gracePeriodDays: z.number().int().min(0).max(365),
  effectiveFrom: isoDate,
  effectiveTo: isoDate.nullish(),
})
  .omit({
    id: true,
    organizationId: true,
    schoolId: true,
    isActive: true,
    createdBy: true,
    createdAt: true,
  })
  .refine((v) => !v.effectiveTo || v.effectiveTo >= v.effectiveFrom, {
    message: "The rule cannot end before it starts.",
    path: ["effectiveTo"],
  });
export type CreateLateFeeRuleInput = z.infer<typeof createLateFeeRuleSchema>;

// ---------------------------------------------------------------------------
// Optional fee subscriptions
// ---------------------------------------------------------------------------

export const studentOptionalFeeSubscriptionSelectSchema = createSelectSchema(
  studentOptionalFeeSubscriptions,
);
export type StudentOptionalFeeSubscription = z.infer<
  typeof studentOptionalFeeSubscriptionSelectSchema
>;

/**
 * An opt-in service priced outside the class structure — transport, hostel,
 * canteen. The service refuses a head whose category is not `optional`: a
 * subscription IS the opt-in, and a `regular` head subscribed to would
 * double-charge what the structure already bills.
 */
export const createSubscriptionSchema = createInsertSchema(
  studentOptionalFeeSubscriptions,
  {
    serviceDetail: z.string().min(1).max(255).nullish(),
    monthlyAmount: money,
    /** Kept for the record only; nothing is billed from it. Worked out when left out. */
    annualAmount: money.optional(),
    subscribedFrom: isoDate,
    subscribedTo: isoDate.nullish(),
  },
)
  .omit({
    id: true,
    organizationId: true,
    schoolId: true,
    status: true, // new subscriptions are active; cancellation is its own act
    createdBy: true,
    createdAt: true,
    updatedAt: true,
  })
  .refine(
    (v) =>
      !v.subscribedTo ||
      !v.subscribedFrom ||
      v.subscribedTo >= v.subscribedFrom,
    {
      message: "The subscription cannot end before it starts.",
      path: ["subscribedTo"],
    },
  );
export type CreateSubscriptionInput = z.infer<typeof createSubscriptionSchema>;

/**
 * A running service, corrected: its price, route and dates. The new price and
 * route hold from `changeFrom` (YYYY-MM) on; a month with money on it keeps
 * what it was billed.
 */
export const updateSubscriptionSchema = z
  .object({
    serviceDetail: z.string().trim().min(1).max(255).nullable(),
    monthlyAmount: money.refine((v) => Number(v) > 0, "Enter an amount above zero."),
    subscribedFrom: isoDate,
    subscribedTo: isoDate.nullable(),
    changeFrom: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
  })
  .refine((v) => !v.subscribedTo || v.subscribedTo >= v.subscribedFrom, {
    message: "The service cannot end before it starts.",
    path: ["subscribedTo"],
  });
export type UpdateSubscriptionInput = z.infer<typeof updateSubscriptionSchema>;

export const updatedSubscriptionSchema = z.object({
  subscription: studentOptionalFeeSubscriptionSelectSchema,
  /** Months from `changeFrom` on that stay at the old price: money is already on them. */
  stayed: z.number().int(),
});

// ---------------------------------------------------------------------------
// Fee concessions
// ---------------------------------------------------------------------------

export const feeConcessionSelectSchema = createSelectSchema(
  feeConcessions,
).extend({
  // The computed rupee amount is a drizzle numeric → string; nothing to add.
});

export type FeeConcession = z.infer<typeof feeConcessionSelectSchema>;

/**
 * A per-student discount on an assignment. `value` is the INPUT; the
 * `concession_amount` is COMPUTED by the service (percentage rounds DOWN —
 * the school never over-discounts) and is never accepted from the wire.
 * `feeHeadId` nullish: omitted/null applies to ALL heads of the assignment.
 *
 * The approval columns are set from the caller's identity by the router —
 * recording WHO approved is the v1 stand-in for the (deferred) approval
 * workflow.
 */
export const createConcessionSchema = createInsertSchema(feeConcessions, {
  value: money.refine((v) => Number(v) > 0, "Enter an amount above zero."),
  reason: z.string().min(1).max(500).nullish(),
  validFrom: isoDate,
  validTo: isoDate.nullish(),
})
  .omit({
    id: true,
    organizationId: true,
    schoolId: true,
    studentFeeAssignmentId: true, // addressed as the explicit parent
    concessionAmount: true, // computed by the service, never sent
    coveredPeriods: true, // fixed by the service when created
    coveredShares: true, // fixed by the service when created (fee rules R6)
    status: true,
    voidedAt: true,
    voidedBy: true,
    voidReason: true,
    approvedBy: true, // the caller's identity
    approvedAt: true,
    createdBy: true,
    createdAt: true,
  })
  .refine((v) => !v.validTo || !v.validFrom || v.validTo >= v.validFrom, {
    message: "The concession cannot end before it starts.",
    path: ["validTo"],
  });
export type CreateConcessionInput = z.infer<typeof createConcessionSchema>;

export const voidConcessionSchema = z.object({
  reason: z.string().min(1).max(500),
});

// ---------------------------------------------------------------------------
// The billing engine (F4)
// ---------------------------------------------------------------------------

/**
 * Resolves a class's structure onto ONE enrollment — the fee shadow of the
 * year anchor. The service finds the (unique) active structure for the
 * enrollment's class+year, snapshots the base/net totals, and stamps
 * `fee_effective_from`: the given date, or the enrollment's own start. A
 * student already assigned for that year is refused by the unique index.
 */
export const assignFeeStructureSchema = z.object({
  enrollmentId: z.uuid(),
  // Needed only when a class has several structures and nothing decides it.
  feeStructureId: z.uuid().optional(),
  // Defaults to the enrollment's effective date in the service.
  feeEffectiveFrom: isoDate.optional(),
  joiningMonthFullCharge: z.boolean().optional(),
});
export type AssignFeeStructureInput = z.infer<typeof assignFeeStructureSchema>;

/**
 * "Bill all students in this class": for every enrollment of the class (and
 * section, when given) in the year that has NO fee assignment yet, assign the
 * class's active structure and generate its installments — one transaction
 * per student. Already-billed students are skipped, so a second run bills
 * nobody. Billing one student (`assignFeeStructureSchema`) stays for
 * mid-year admissions and special cases.
 */
export const billClassSchema = z.object({
  academicYearId: z.uuid(),
  classId: z.uuid(),
  sectionId: z.uuid().optional(),
});
export type BillClassInput = z.infer<typeof billClassSchema>;

const billClassStudentSchema = z.object({
  studentId: z.uuid(),
  enrollmentId: z.uuid(),
  studentName: z.string(),
  admissionNumber: z.string(),
});

/**
 * The outcome per student. `refusal` is set when the class refuses AS A WHOLE
 * (no active fee chart) — then all three lists are empty. Otherwise each
 * enrolled student lands in exactly one list; every refusal carries a
 * plain-English reason.
 */
/**
 * When a school's dues are created (ADR-051): the whole session at billing,
 * or month by month — automatically by the API's daily sweep, or when staff
 * generate them.
 */
export const feeGenerationModeSchema = z.enum(["monthly_auto", "monthly_manual"]);
export type FeeGenerationModeValue = z.infer<typeof feeGenerationModeSchema>;

/** "Generate dues up to {date}" for a session, optionally one class. */
/** A request-level ISO date, exported for routes that take one. */
export const feeIsoDateSchema = isoDate;

export const generateThroughSchema = z.object({
  academicYearId: z.uuid(),
  through: isoDate,
  classId: z.uuid().nullish(),
});
export type GenerateThroughInput = z.infer<typeof generateThroughSchema>;

export const generateThroughOutputSchema = z.object({
  through: isoDate,
  studentCount: z.number().int().nonnegative(),
  studentsWithNewDues: z.number().int().nonnegative(),
  inserted: z.number().int().nonnegative(),
  failed: z.array(z.object({ assignmentId: z.uuid(), reason: z.string() })),
});
export type GenerateThroughOutput = z.infer<typeof generateThroughOutputSchema>;

export const billClassOutputSchema = z.object({
  feeStructureId: z.uuid().nullable(),
  refusal: z.string().nullable(),
  billedCount: z.number().int(),
  skippedCount: z.number().int(),
  refusedCount: z.number().int(),
  billed: z.array(
    billClassStudentSchema.extend({
      assignmentId: z.uuid(),
      installmentsCreated: z.number().int(),
    }),
  ),
  skipped: z.array(billClassStudentSchema.extend({ assignmentId: z.uuid() })),
  refused: z.array(billClassStudentSchema.extend({ reason: z.string() })),
});
export type BillClassOutput = z.infer<typeof billClassOutputSchema>;

/** Which assignment to (re-)run the idempotent generator for. */
export const generateInstallmentsSchema = z.object({
  studentFeeAssignmentId: z.uuid(),
});
export type GenerateInstallmentsInput = z.infer<typeof generateInstallmentsSchema>;

/**
 * Carries last year's dues into a year, tagged with the year they came from.
 * The service writes the matching `opening_balance` ledger row in the same
 * transaction — every money movement hits the ledger.
 */
export const createOpeningBalanceSchema = z.object({
  studentId: z.uuid(),
  academicYearId: z.uuid(),
  // Left out when the dues predate the school's use of the app.
  originAcademicYearId: z.uuid().nullish(),
  amount: money,
  description: z.string().min(1).max(255).nullish(),
});
export type CreateOpeningBalanceInput = z.infer<typeof createOpeningBalanceSchema>;

/** Previous dues for many students at once: the class list. */
export const createOpeningBalancesInput = z.object({
  academicYearId: z.uuid(),
  rows: z.array(z.object({ studentId: z.uuid(), amount: money })).min(1).max(500),
});
export const createOpeningBalancesOutput = z.object({
  saved: z.array(z.uuid()),
  failed: z.array(z.object({ studentId: z.uuid(), message: z.string() })),
});

export const voidOpeningBalanceSchema = z.object({
  reason: z.string().min(1).max(255),
});
export type VoidOpeningBalanceInput = z.infer<typeof voidOpeningBalanceSchema>;

/** A bill that is not part of any fee structure: a dress, a notebook, a fine. */
export const createOneOffChargeSchema = z.object({
  studentId: z.uuid(),
  academicYearId: z.uuid(),
  // Left out, it goes under the school's hidden one-off charges type.
  feeHeadId: z.uuid().nullish(),
  description: z.string().min(1).max(150),
  amount: money,
  dueDate: isoDate.optional(),
  // One per form opened: sent again after a lost reply, it finds the first charge.
  clientReference: z.string().min(1).max(50).nullish(),
  // Paid on the spot: the charge and its receipt are made together, or neither.
  paid: z
    .object({
      paymentMode: feeCounterPaymentModeSchema,
      // Defaults to today.
      paymentDate: isoDate.optional(),
      transactionReference: z.string().min(1).max(150).nullish(),
      bankName: z.string().min(1).max(100).nullish(),
      chequeDate: isoDate.nullish(),
      clientReference: z.string().min(1).max(150).nullish(),
    })
    .refine(
      (v) => v.paymentMode !== "cheque" || Boolean(v.transactionReference && v.bankName),
      { message: "A cheque needs its number and bank.", path: ["transactionReference"] },
    )
    .optional(),
});
export type CreateOneOffChargeInput = z.infer<typeof createOneOffChargeSchema>;

// ---------------------------------------------------------------------------
// Collection and the ledger (F5)
// ---------------------------------------------------------------------------

/** One installment this payment touches, and how much of it this covers. */
export const paymentAllocationInputSchema = z.object({
  installmentId: z.uuid(),
  amount: money,
});
export type PaymentAllocationInput = z.infer<typeof paymentAllocationInputSchema>;

/**
 * One carried-forward balance (an `opening_balances` row of the payment's
 * year) this payment pays, and how much of it. The link is the append-only
 * `opening_balance_payment` ledger row written per portion — ADR-049.
 */
export const paymentOpeningBalanceAllocationInputSchema = z.object({
  openingBalanceId: z.uuid(),
  amount: money,
});
export type PaymentOpeningBalanceAllocationInput = z.infer<
  typeof paymentOpeningBalanceAllocationInputSchema
>;

/**
 * A counter collection. The payment's `amount` is DERIVED as the sum of its
 * allocations — the cashier cannot type a total that disagrees with what the
 * money is FOR. Allocations may target ANY generated installment with a
 * balance — future-due or not (paying November's fees in October is the
 * normal Indian-school case; the Locked decision is that the ONLY refusal is
 * exceeding a balance). `clientReference` is the idempotency key: a retry
 * with the same key returns the original receipt instead of writing a second.
 * `openingBalanceAllocations` pays carried-forward dues on the same receipt;
 * either list may be empty, but together they must allocate a positive total
 * (the service refuses otherwise).
 */
export const recordPaymentSchema = z.object({
  studentId: z.uuid(),
  academicYearId: z.uuid(),
  paymentDate: isoDate,
  paymentMode: feeCounterPaymentModeSchema,
  allocations: z.array(paymentAllocationInputSchema),
  openingBalanceAllocations: z.array(paymentOpeningBalanceAllocationInputSchema).optional(),
  // Taken off at the counter, per due, with a reason. Needs the concession permission.
  discounts: z.array(paymentAllocationInputSchema).optional(),
  discountReason: z.string().min(1).max(255).nullish(),
  // Forgive the late fee on this payment. Needs the concession permission.
  waiveLateFee: z.boolean().optional(),
  /**
   * The total the screen showed, late fee included. When sent, a payment that
   * would be saved at any other total is refused, so the receipt always says what
   * the family was told.
   */
  expectedTotal: money.nullish(),
  /**
   * Refuse, with a question (`isRepeatQuestion`), when the same amount was taken
   * from this student minutes ago: the reply may have been lost and the page
   * reloaded. A screen that can ask sends it, and leaves it out once the answer
   * is yes.
   */
  askIfRepeated: z.boolean().optional(),
  transactionReference: z.string().min(1).max(150).nullish(),
  bankName: z.string().min(1).max(100).nullish(),
  chequeDate: isoDate.nullish(),
  remarks: z.string().min(1).max(500).nullish(),
  clientReference: z.string().min(1).max(150).nullish(),
}).refine(
  (v) => v.paymentMode !== "cheque" || Boolean(v.transactionReference && v.bankName),
  { message: "A cheque needs its number and bank.", path: ["transactionReference"] },
);
export type RecordPaymentInput = z.infer<typeof recordPaymentSchema>;


/** What a payment would cost before it is recorded. */
export const quotePaymentSchema = z.object({
  studentId: z.uuid(),
  academicYearId: z.uuid(),
  paymentDate: isoDate,
  allocations: z.array(paymentAllocationInputSchema),
});
export type QuotePaymentInput = z.infer<typeof quotePaymentSchema>;

export const paymentTransitionSchema = z.object({
  paymentId: z.uuid(),
  reason: z.string().min(1).max(255),
});
export type PaymentTransitionInput = z.infer<typeof paymentTransitionSchema>;

/**
 * Money going back out against an ORIGINAL payment. The service validates the
 * refund against what that payment actually contributed minus what has
 * already been refunded, and re-opens the installment balances it reduced.
 */
export const recordRefundSchema = z.object({
  originalPaymentId: z.uuid(),
  refundAmount: money,
  refundDate: isoDate,
  refundMode: feeRefundModeSchema,
  transactionReference: z.string().min(1).max(150).nullish(),
  reason: z.string().min(1).max(500),
  /**
   * False is "money back only": the dues it came off stay paid. Only a closed
   * session offers it (decision 11); an open session always reopens them.
   */
  reopensDues: z.boolean().optional(),
  /**
   * What the screen shows as already refunded on this payment. The service
   * refuses when it is no longer true, so a press repeated after a lost reply
   * can't refund twice.
   */
  alreadyRefunded: money.nullish(),
});
export type RecordRefundInput = z.infer<typeof recordRefundSchema>;

/** Which payment's full shape to read (payment + allocations + ledger rows). */
export const paymentDetailSchema = z.object({ paymentId: z.uuid() });
export type PaymentDetailInput = z.infer<typeof paymentDetailSchema>;

// ---------------------------------------------------------------------------
// Row shapes the routers return (drizzle-zod derived like everything here)
// ---------------------------------------------------------------------------

export const feeInstallmentSelectSchema = createSelectSchema(feeInstallments);
export type FeeInstallment = z.infer<typeof feeInstallmentSelectSchema>;

export const feePaymentSelectSchema = createSelectSchema(feePayments);
export type FeePayment = z.infer<typeof feePaymentSelectSchema>;

export const paymentAllocationSelectSchema = createSelectSchema(paymentAllocations);
export type PaymentAllocation = z.infer<typeof paymentAllocationSelectSchema>;

export const feeRefundSelectSchema = createSelectSchema(feeRefunds);
export type FeeRefund = z.infer<typeof feeRefundSelectSchema>;

export const financialTransactionSelectSchema = createSelectSchema(
  financialTransactions,
);
export type FinancialTransaction = z.infer<typeof financialTransactionSelectSchema>;

export const studentFeeAssignmentSelectSchema = createSelectSchema(
  studentFeeAssignments,
);
export type StudentFeeAssignment = z.infer<typeof studentFeeAssignmentSelectSchema>;

export const openingBalanceSelectSchema = createSelectSchema(openingBalances);
export type OpeningBalance = z.infer<typeof openingBalanceSelectSchema>;

/** Who a payment or ledger row is about — joined so lists need no lookup. */
const studentLabelShape = {
  studentName: z.string(),
  admissionNumber: z.string(),
  // The student's enrollment in the row's academic year, when there is one.
  className: z.string().nullable(),
  sectionName: z.string().nullable(),
};

/** `payment.list` row: the payment plus its student label. */
export const feePaymentListRowSchema = feePaymentSelectSchema.extend(studentLabelShape);
export type FeePaymentListRow = z.infer<typeof feePaymentListRowSchema>;

/**
 * What a ledger row does to the school's cash (ADR-049). `in` and `out` are
 * money that arrived or left; `none` is a receivable or memo movement
 * (`opening_balance`, `concession_applied`, `waiver_applied`) that changes
 * what is owed, not what was collected. Money in/out totals sum `in`/`out`.
 */
export const ledgerCashEffectSchema = z.enum(["in", "out", "none"]);
export type LedgerCashEffect = z.infer<typeof ledgerCashEffectSchema>;

/** `ledger.list` row. The student label is null on a non-student row. */
export const financialTransactionListRowSchema = financialTransactionSelectSchema.extend({
  cashEffect: ledgerCashEffectSchema,
  studentName: z.string().nullable(),
  admissionNumber: z.string().nullable(),
  className: z.string().nullable(),
  sectionName: z.string().nullable(),
});
export type FinancialTransactionListRow = z.infer<typeof financialTransactionListRowSchema>;

/** One installment line of a receipt, labelled by the server. */
export const paymentDetailAllocationSchema = z.object({
  installmentId: z.uuid(),
  amountAllocated: z.string(),
  feeHeadId: z.uuid(),
  feeHeadName: z.string(),
  description: z.string().nullable(),
  periodKey: z.string(),
  dueDate: z.string(),
  lateFeeAmount: z.string(),
  discountAmount: z.string(),
});
export type PaymentDetailAllocation = z.infer<typeof paymentDetailAllocationSchema>;

/** One carried-forward line of a receipt. */
export const paymentDetailOpeningBalanceAllocationSchema = z.object({
  openingBalanceId: z.uuid(),
  amountAllocated: z.string(),
  description: z.string().nullable(),
  originAcademicYearId: z.uuid().nullable(),
  originAcademicYearName: z.string().nullable(),
});
export type PaymentDetailOpeningBalanceAllocation = z.infer<
  typeof paymentDetailOpeningBalanceAllocationSchema
>;

/** `payment.detail`: the receipt's backing shape. */
export const paymentDetailOutputSchema = z.object({
  payment: feePaymentSelectSchema,
  allocations: z.array(paymentDetailAllocationSchema),
  openingBalanceAllocations: z.array(paymentDetailOpeningBalanceAllocationSchema),
});
export type PaymentDetailOutput = z.infer<typeof paymentDetailOutputSchema>;

/** The accountant's due list — the collection screen's primary query. */
export const duesListSchema = z.object({
  academicYearId: z.uuid(),
  studentId: z.uuid().optional(),
  sectionId: z.uuid().optional(),
  dueOnOrBefore: isoDate.optional(),
});
export type DuesListInput = z.infer<typeof duesListSchema>;

/**
 * THE GATEWAY WEBHOOK PAYLOAD (ADR-009) — what the (future) provider posts,
 * and what the stub posts in tests. The signature is verified over the RAW
 * body BEFORE this is parsed; the gateway's order id becomes the
 * idempotency key, so a replayed webhook returns the original receipt.
 * Allocation is SERVER-side: the gateway knows only a total; the service
 * applies it to the student's outstanding balances oldest-due first, and
 * REFUSES a total exceeding them (no surplus credit in v1 — the recorded
 * deferral).
 */
export const gatewayPaymentSchema = z.object({
  organizationId: z.uuid(),
  studentId: z.uuid(),
  gatewayOrderId: z.string().min(1).max(150),
  amount: money,
  paymentDate: isoDate,
});
export type GatewayPaymentInput = z.infer<typeof gatewayPaymentSchema>;

export const feeMatrixSortSchema = z.enum(["student", "balance", "oldestDue"]);
export type FeeMatrixSort = z.infer<typeof feeMatrixSortSchema>;

export const feeMatrixViewSchema = z.enum([
  "all",
  "attention",
  "unpaid",
  "partial",
  "overdue",
  "paid",
  "notGenerated",
]);
export type FeeMatrixView = z.infer<typeof feeMatrixViewSchema>;

export const feeMatrixInputSchema = z.object({
  academicYearId: z.uuid(),
  classId: z.uuid().optional(),
  sectionId: z.uuid().optional(),
  search: z.string().trim().max(150).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
  sort: feeMatrixSortSchema.default("student"),
  view: feeMatrixViewSchema.default("all"),
});
export type FeeMatrixInput = z.infer<typeof feeMatrixInputSchema>;

export const feeMatrixCellInputSchema = z.object({
  academicYearId: z.uuid(),
  studentId: z.uuid(),
  month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
});
export type FeeMatrixCellInput = z.infer<typeof feeMatrixCellInputSchema>;

export const feeMatrixPaymentStateSchema = z.enum([
  "no_fee",
  "unpaid",
  "partial",
  "paid",
  "conceded",
]);
export type FeeMatrixPaymentState = z.infer<typeof feeMatrixPaymentStateSchema>;

export const feeMatrixTimingStateSchema = z.enum(["none", "upcoming", "due", "overdue"]);
export type FeeMatrixTimingState = z.infer<typeof feeMatrixTimingStateSchema>;

export const feeMatrixAssignmentStateSchema = z.enum([
  "unassigned",
  "active",
  "suspended",
  "cancelled",
]);
export type FeeMatrixAssignmentState = z.infer<typeof feeMatrixAssignmentStateSchema>;

export const feeMatrixGenerationStateSchema = z.enum([
  "not_assigned",
  "not_generated",
  "generated",
]);
export type FeeMatrixGenerationState = z.infer<typeof feeMatrixGenerationStateSchema>;

export const feeMatrixOpeningBalanceStatusSchema = z.enum([
  "none",
  "unpaid",
  "partial",
  "paid",
  "waived",
]);
export type FeeMatrixOpeningBalanceStatus = z.infer<typeof feeMatrixOpeningBalanceStatusSchema>;

export const feeMatrixAmountsSchema = z.object({
  assessedAmount: money,
  concessionAmount: money,
  netAmount: money,
  paidAmount: money,
  balanceAmount: money,
  feeHeadCount: z.number().int().nonnegative(),
  oldestDueDate: isoDate.nullable(),
  paymentState: feeMatrixPaymentStateSchema,
  timingState: feeMatrixTimingStateSchema,
});
export type FeeMatrixAmounts = z.infer<typeof feeMatrixAmountsSchema>;

/**
 * A student's (or the cohort's) year totals. `paidAmount` is installment
 * principal only; `lateFeePaidAmount` is the late fee frozen on the year's
 * payments that still stand (pending or cleared — the same payments whose
 * principal `paidAmount` counts), so "collected incl. late fees" is their sum.
 * Bounced, reversed and cancelled payments are excluded: their late fee is
 * offset in the ledger (ADR-049).
 */
export const feeMatrixTotalsSchema = feeMatrixAmountsSchema.extend({
  // Unpaid up to the end of this month. balanceAmount also holds later months.
  dueNowAmount: money,
  lateFeePaidAmount: money,
});
export type FeeMatrixTotals = z.infer<typeof feeMatrixTotalsSchema>;

export const feeMatrixMonthSchema = z.object({
  key: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
  year: z.number().int(),
  month: z.number().int().min(1).max(12),
  label: z.string(),
  startDate: isoDate,
  endDate: isoDate,
});
export type FeeMatrixMonth = z.infer<typeof feeMatrixMonthSchema>;

export const feeMatrixCellSchema = feeMatrixAmountsSchema.extend({
  month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
});
export type FeeMatrixCell = z.infer<typeof feeMatrixCellSchema>;

export const feeMatrixCellInstallmentSchema = z.object({
  id: z.uuid(),
  description: z.string().nullable(),
  feeHeadId: z.uuid(),
  feeHeadName: z.string(),
  dueDate: isoDate,
  amount: money,
  concessionAmount: money,
  netAmount: money,
  paidAmount: money,
  balanceAmount: money,
  paymentStatus: z.enum(["unpaid", "partial", "paid", "waived"]),
});
export type FeeMatrixCellInstallment = z.infer<typeof feeMatrixCellInstallmentSchema>;

export const feeMatrixCellOutputSchema = feeMatrixCellSchema.extend({
  studentId: z.uuid(),
  installments: z.array(feeMatrixCellInstallmentSchema),
});
export type FeeMatrixCellOutput = z.infer<typeof feeMatrixCellOutputSchema>;

export const feeMatrixOpeningBalanceSchema = z.object({
  amount: money,
  paid: money,
  balance: money,
  status: feeMatrixOpeningBalanceStatusSchema,
  originCount: z.number().int().nonnegative(),
});
export type FeeMatrixOpeningBalance = z.infer<typeof feeMatrixOpeningBalanceSchema>;

export const feeMatrixRowSchema = z.object({
  /** Lets a list mark a student who left but still owes money. */
  enrollmentStatus: z.string(),
  studentId: z.uuid(),
  admissionNumber: z.string(),
  studentName: z.string(),
  classId: z.uuid(),
  className: z.string(),
  sectionId: z.uuid().nullable(),
  sectionName: z.string().nullable(),
  rollNumber: z.string().nullable(),
  assignmentId: z.uuid().nullable(),
  assignmentState: feeMatrixAssignmentStateSchema,
  generationState: feeMatrixGenerationStateSchema,
  generatedInstallmentCount: z.number().int().nonnegative(),
  cells: z.array(feeMatrixCellSchema),
  totals: feeMatrixTotalsSchema,
  openingBalance: feeMatrixOpeningBalanceSchema,
  paymentState: feeMatrixPaymentStateSchema,
  timingState: feeMatrixTimingStateSchema,
  oldestDueDate: isoDate.nullable(),
});
export type FeeMatrixRow = z.infer<typeof feeMatrixRowSchema>;

export const feeMatrixMonthSummarySchema = z.object({
  month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
  studentCount: z.number().int().nonnegative(),
  outstandingStudentCount: z.number().int().nonnegative(),
  assessedAmount: money,
  concessionAmount: money,
  netAmount: money,
  paidAmount: money,
  balanceAmount: money,
  feeHeadCount: z.number().int().nonnegative(),
  oldestDueDate: isoDate.nullable(),
});
export type FeeMatrixMonthSummary = z.infer<typeof feeMatrixMonthSummarySchema>;

export const feeMatrixCohortTotalsSchema = feeMatrixTotalsSchema.extend({
  studentCount: z.number().int().nonnegative(),
  assignedCount: z.number().int().nonnegative(),
  notGeneratedCount: z.number().int().nonnegative(),
  outstandingStudentCount: z.number().int().nonnegative(),
  openingBalance: feeMatrixOpeningBalanceSchema,
});
export type FeeMatrixCohortTotals = z.infer<typeof feeMatrixCohortTotalsSchema>;

export const feeMatrixPageInfoSchema = z.object({
  page: z.number().int().positive(),
  pageSize: z.number().int().positive(),
  total: z.number().int().nonnegative(),
  totalPages: z.number().int().nonnegative(),
  hasPreviousPage: z.boolean(),
  hasNextPage: z.boolean(),
});
export type FeeMatrixPageInfo = z.infer<typeof feeMatrixPageInfoSchema>;

export const feeMatrixOutputSchema = z.object({
  academicYear: z.object({
    id: z.uuid(),
    name: z.string(),
    startDate: isoDate,
    endDate: isoDate,
  }),
  months: z.array(feeMatrixMonthSchema),
  rows: z.array(feeMatrixRowSchema),
  cohortTotals: feeMatrixCohortTotalsSchema,
  monthSummaries: z.array(feeMatrixMonthSummarySchema),
  pageInfo: feeMatrixPageInfoSchema,
});
export type FeeMatrixOutput = z.infer<typeof feeMatrixOutputSchema>;

// ---------------------------------------------------------------------------
// The Fees dashboard and the student fee page
// ---------------------------------------------------------------------------

export const feeDashboardInputSchema = z.object({
  organizationId: z.uuid(),
  academicYearId: z.uuid(),
});
export type FeeDashboardInput = z.infer<typeof feeDashboardInputSchema>;

/**
 * Every figure the top of the dashboard shows, with one definition each:
 *
 * - `dueThisMonth`: still unpaid on dues that fall in this calendar month.
 * - `allTimeDue`: everything still unpaid up to now, with previous dues.
 * - `collectedThisMonth`: cash received this month by payment date, whichever
 *   month it paid for, net of refunds. Pending cheques are apart, in `pending`.
 */
export const feeDashboardOutputSchema = z.object({
  month: z.string(),
  monthLabel: z.string(),
  dueThisMonth: z.string(),
  billedThisMonth: z.string(),
  paidOnThisMonth: z.string(),
  collectedThisMonth: z.string(),
  collectedToday: z.string(),
  receiptsToday: z.number().int(),
  allTimeDue: z.string(),
  laterThisSession: z.string(),
  studentsWithDue: z.number().int(),
  studentsBilled: z.number().int(),
  studentsNotBilled: z.number().int(),
  // Only while automatic is paused: how many dues are waiting to be added.
  paused: z.object({ missingDues: z.number().int() }).nullable(),
  pending: z.object({ count: z.number().int(), amount: z.string() }),
  trend: z.array(z.object({ month: z.string(), label: z.string(), balance: z.string() })),
  setup: z.object({
    hasFeeTypes: z.boolean(),
    structures: z.number().int(),
    structuresNotStarted: z.number().int(),
  }),
});
export type FeeDashboardOutput = z.infer<typeof feeDashboardOutputSchema>;

/**
 * What the web desk's Fees overview adds to `feeDashboardOutputSchema`: the
 * last two weeks day by day, the session month by month, today's counter and
 * each class. Money is cash by payment date (cleared or waiting), net of nothing.
 */
export const feeDeskOverviewSchema = z.object({
  daily: z.array(z.object({ date: isoDate, amount: z.string(), receipts: z.number().int() })),
  lastReceiptAt: z.date().nullable(),
  lastMonth: z.object({ label: z.string(), billed: z.string(), collectedBySameDay: z.string() }).nullable(),
  byMonth: z.array(
    z.object({ month: z.string(), label: z.string(), billed: z.string(), paid: z.string(), owed: z.string(), made: z.boolean() }),
  ),
  /** Last session's dues brought in: `amount` still owed, `paid` already cleared. */
  previous: z.object({
    amount: z.string(),
    paid: z.string(),
    students: z.number().int(),
    fromSession: z.string().nullable(),
  }),
  today: z.object({
    byMode: z.array(z.object({ mode: z.string(), amount: z.string() })),
    recent: z.array(
      z.object({
        id: z.uuid(),
        receiptNumber: z.string(),
        studentId: z.uuid(),
        studentName: z.string(),
        className: z.string().nullable(),
        sectionName: z.string().nullable(),
        amount: z.string(),
        mode: z.string(),
        status: z.string(),
        /** When it was taken. */
        at: z.date(),
        coverMonths: z.array(z.string()),
        coversPrevious: z.boolean(),
      }),
    ),
  }),
  byClass: z.array(
    z.object({
      classId: z.uuid(),
      className: z.string(),
      students: z.number().int(),
      /** Left the school but still billed this session. */
      left: z.number().int(),
      owe: z.number().int(),
      owed: z.string(),
      billed: z.string(),
      paid: z.string(),
      oldest: z.string().nullable(),
    }),
  ),
  pendingOldest: z.string().nullable(),
  /** Classes in this session with students and no fee plan. */
  classesWithoutPlan: z.array(z.object({ id: z.uuid(), name: z.string() })),
  generationMode: z.enum(["monthly_auto", "monthly_manual"]),
});
export type FeeDeskOverview = z.infer<typeof feeDeskOverviewSchema>;

/**
 * The monthly fee report (ADR-117). Money sits in the month it moved, so a past
 * month keeps its figures: a receipt undone later comes off the later month.
 */
const reportMonth = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);
export const feeMonthReportInputSchema = feeDashboardInputSchema.extend({
  /** Left out, or not started yet: the running month (a past session's last). */
  month: reportMonth.optional(),
});
export type FeeMonthReportInput = z.infer<typeof feeMonthReportInputSchema>;
const wayAmount = z.object({ mode: z.string(), amount: z.string() });
export const feeMonthReportSchema = z.object({
  month: z.string(),
  from: isoDate,
  /** Today while the month is running, otherwise its last day. */
  to: isoDate,
  running: z.boolean(),
  /** Every month of the session; `received` is null for one still to come. */
  months: z.array(z.object({ month: z.string(), received: z.string().nullable() })),
  /** `net` = the ways added up, less `back` (refunds, and receipts undone this month). */
  received: z.object({
    net: z.string(),
    back: z.string(),
    ways: z.array(wayAmount),
    /** Cheques and transfers not cleared yet: in no other figure of the report's money. */
    waiting: z.object({ count: z.number().int(), amount: z.string() }),
    /** The month before, up to the same day while this one is running. */
    before: z.object({ month: z.string(), to: isoDate, net: z.string() }).nullable(),
  }),
  /** Days with money, before anything given back. */
  days: z.array(z.object({ date: isoDate, receipts: z.number().int(), ways: z.array(wayAmount) })),
  /** What the money taken was for; each split adds up to the ways. */
  paidFor: z.object({
    thisMonth: z.string(),
    older: z.string(),
    lastSession: z.string(),
    ahead: z.string(),
    lateFees: z.string(),
    /** By fee, without last session's dues and late fees. */
    heads: z.array(z.object({ name: z.string(), amount: z.string() })),
  }),
  /** The month's own fees, after `discounts`, and what was left of them when it ended. */
  fees: z.object({
    billed: z.string(),
    discounts: z.string(),
    left: z.string(),
    students: z.number().int(),
    unpaid: z.number().int(),
  }),
  /** open + fees.billed + again - paid = close. `paidBefore` (inside `paid`) was paid ahead in earlier months. */
  owed: z.object({
    open: z.string(),
    /** Money on a closed session's receipt that fell through this month. */
    again: z.string(),
    paid: z.string(),
    paidBefore: z.string(),
    close: z.string(),
  }),
  classes: z.array(
    z.object({
      classId: z.uuid().nullable(),
      className: z.string().nullable(),
      fees: z.string(),
      left: z.string(),
      students: z.number().int(),
      unpaid: z.number().int(),
      /** Everything owed at the month's end, older dues too. */
      owed: z.string(),
    }),
  ),
  corrections: z.array(
    z.object({
      kind: z.enum(["refund", "bounced", "reversed", "cancelled"]),
      /** False when the money had never been counted, so nothing was taken off. */
      counted: z.boolean(),
      paymentId: z.uuid(),
      receiptNumber: z.string(),
      studentName: z.string(),
      className: z.string().nullable(),
      sectionName: z.string().nullable(),
      amount: z.string(),
      reason: z.string().nullable(),
      by: z.string().nullable(),
      date: isoDate,
    }),
  ),
  /** Not charged this month: late fees let off, dues let off, discounts at the counter. */
  letOff: z.object({ lateFees: z.string(), fees: z.string(), discounts: z.string() }),
  who: z.array(z.object({ name: z.string().nullable(), receipts: z.number().int(), cash: z.string(), other: z.string() })),
});
export type FeeMonthReport = z.infer<typeof feeMonthReportSchema>;

export const feeMonthClassInputSchema = feeDashboardInputSchema.extend({ month: reportMonth, classId: z.uuid() });
export type FeeMonthClassInput = z.infer<typeof feeMonthClassInputSchema>;
export const feeMonthClassSchema = z.object({
  students: z.array(
    z.object({
      studentId: z.uuid(),
      studentName: z.string(),
      sectionName: z.string().nullable(),
      rollNumber: z.string().nullable(),
      leftSchool: z.boolean(),
      /** Their class's earlier payments are still being added, so nobody asks yet (ADR-113). */
      held: z.boolean(),
      fees: z.string(),
      /** Not paid when the month ended, and what is still not paid today. */
      left: z.string(),
      leftNow: z.string(),
      parentName: z.string().nullable(),
      parentPhone: z.string().nullable(),
    }),
  ),
});
export type FeeMonthClass = z.infer<typeof feeMonthClassSchema>;

/**
 * Fees check: things that aren't errors but quietly lose money, in the order
 * they matter. Every kind is worked out fresh; nothing is stored but what the
 * school marked as intended.
 */
export const feeCheckKindSchema = z.enum([
  "class_no_plan",
  "not_started",
  "plan_unclear",
  "not_billed",
  "no_class",
  "record_cancelled",
  "wrong_plan",
  "periods_missing",
  "dues_missing",
  "retired_type",
  "same_child",
  "no_phone",
]);
export type FeeCheckKind = z.infer<typeof feeCheckKindSchema>;
export const feeCheckItemSchema = z.object({
  /** The student, plan, class or fee line it is about. */
  id: z.uuid(),
  fingerprint: z.string(),
  name: z.string(),
  /** The class and section, or the plan. */
  place: z.string().nullable(),
  /** Months left out, admission numbers, or the other plan's name. */
  details: z.array(z.string()),
  /** Students (or dues) it touches, when it isn't one student. */
  count: z.number().int().nullable(),
  studentId: z.uuid().nullable(),
  classId: z.uuid().nullable(),
  structureId: z.uuid().nullable(),
});
export type FeeCheckItem = z.infer<typeof feeCheckItemSchema>;
export const feeCheckSchema = z.object({
  groups: z.array(z.object({ kind: feeCheckKindSchema, count: z.number().int(), items: z.array(feeCheckItemSchema) })),
  /** Marked as intended, still true. */
  intended: z.array(feeCheckItemSchema.extend({ kind: feeCheckKindSchema })),
});
export type FeeCheck = z.infer<typeof feeCheckSchema>;
export const feeCheckMarkSchema = z.object({
  kind: feeCheckKindSchema.exclude(["dues_missing"]),
  id: z.uuid(),
  fingerprint: z.string().max(2000),
});
export type FeeCheckMark = z.infer<typeof feeCheckMarkSchema>;

/** Dues made before their plan's price was changed (fee rules R5). */
export const oldPricesSchema = z.object({
  fees: z.array(
    z.object({
      feeHeadId: z.uuid(),
      name: z.string(),
      periods: z.array(
        z.object({
          periodKey: z.string(),
          label: z.string(),
          dues: z.number().int(),
          students: z.number().int(),
          /** What families owe for these dues in all, now and corrected. */
          before: z.string(),
          after: z.string(),
        }),
      ),
    }),
  ),
  /** Not changed by the correction: a person has to look. */
  left: z.array(
    z.object({
      studentId: z.uuid(),
      name: z.string(),
      place: z.string(),
      fee: z.string(),
      period: z.string(),
      why: z.enum(["paid", "paid_more", "discount", "waived"]),
      paid: z.string(),
      was: z.string(),
      now: z.string(),
    }),
  ),
  leftCount: z.number().int(),
});
export type OldPrices = z.infer<typeof oldPricesSchema>;

export const correctPricesSchema = z.object({
  periods: z.array(z.object({ feeHeadId: z.uuid(), periodKey: z.string().max(60) })).min(1).max(1000),
  /** What the screen showed, so nobody confirms one thing and saves another. */
  expected: z.object({ dues: z.number().int(), after: z.string() }),
});
export type CorrectPricesInput = z.infer<typeof correctPricesSchema>;

/** Where a student's fees could move to, and from which day. */
export const planChoicesSchema = z.object({
  /** Null when the student has no live fee record. */
  current: z.object({ id: z.uuid(), name: z.string() }).nullable(),
  /** The plan the class and section say, when one does. */
  suggestedId: z.uuid().nullable(),
  plans: z.array(z.object({ id: z.uuid(), name: z.string(), started: z.boolean() })),
});
export type PlanChoices = z.infer<typeof planChoicesSchema>;

export const movePlanSchema = z.object({
  feeStructureId: z.uuid(),
  /** The first day the new plan prices; null for the whole session. */
  startsOn: z.iso.date().nullable(),
  /** One-time fees of the new plan this student shouldn't pay. */
  skipHeads: z.array(z.uuid()).max(100).default([]),
});
export type MovePlanInput = z.infer<typeof movePlanSchema>;

export const movePlanPreviewSchema = z.object({
  from: z.object({ id: z.uuid(), name: z.string() }),
  to: z.object({ id: z.uuid(), name: z.string() }),
  /** Days both plans begin a period on. The first one is the whole session (null). */
  starts: z.array(z.object({ startsOn: z.iso.date().nullable(), day: z.iso.date() })),
  /** The start this preview is for. */
  startsOn: z.iso.date().nullable(),
  /** Unpaid now, and after, over the dues made so far. */
  dueBefore: z.string(),
  dueAfter: z.string(),
  /** The whole session, made or not. */
  sessionBefore: z.string(),
  sessionAfter: z.string(),
  changes: z.array(
    z.object({
      name: z.string(),
      kind: z.enum(["cancelled", "price", "new", "kept"]),
      was: z.string().nullable(),
      now: z.string().nullable(),
      paid: z.string(),
    }),
  ),
  /** One-time fees only the new plan has: staff can leave them out. */
  oneTime: z.array(z.object({ feeHeadId: z.uuid(), name: z.string(), amount: z.string(), skipped: z.boolean() })),
  /** Concessions that give less on the new plan. */
  concessionsLost: z.array(z.object({ name: z.string(), amount: z.string().nullable() })),
});
export type MovePlanPreview = z.infer<typeof movePlanPreviewSchema>;

/** An edit about to be saved that can quietly move money. */
export const feeEditSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("admission_date"), studentId: z.uuid(), admissionDate: z.iso.date().nullable() }),
  /** Every rule going at once: asked one by one, each looks covered by the others. */
  z.object({ kind: z.literal("late_fee_rule"), ruleIds: z.array(z.uuid()).min(1).max(50) }),
  z.object({ kind: z.literal("retire_fee"), feeHeadId: z.uuid() }),
  /** `keep`: the periods still ticked. */
  z.object({ kind: z.literal("drop_months"), lineId: z.uuid(), keep: z.array(z.string().max(60)).max(60) }),
]);
export type FeeEdit = z.infer<typeof feeEditSchema>;
/** Whom it touches and for how much: fees added, late fees forgiven, or dues that stay owed. */
export const feeEditWarningSchema = z.object({
  students: z.number().int(),
  amount: z.string(),
  /** The fees added, the plans still charging, or the months. */
  names: z.array(z.string()),
});
export type FeeEditWarning = z.infer<typeof feeEditWarningSchema>;

/** What the Fee setup screen shows, in one read. */
export const feeSetupStatusSchema = z.object({
  classes: z.array(
    z.object({
      id: z.uuid(),
      name: z.string(),
      hasStructure: z.boolean(),
      billedStudents: z.number().int(),
    }),
  ),
  structures: z.array(
    z.object({
      id: z.uuid(),
      name: z.string(),
      className: z.string(),
      started: z.boolean(),
      lineCount: z.number().int(),
      waitingStudents: z.number().int(),
    }),
  ),
  previousDuesStudents: z.number().int(),
});
export type FeeSetupStatus = z.infer<typeof feeSetupStatusSchema>;
/**
 * The web Fee setup desk's extra read, on top of `feeSetupStatusSchema`: which
 * sections each class has and each plan covers, a plan's year total, how often
 * each fee type is used, the services and last session's dues with names, and
 * how many students have dues made for each fee month.
 */
export const feeSetupDeskSchema = z.object({
  classes: z.array(
    z.object({
      id: z.uuid(),
      students: z.number().int(),
      sections: z.array(z.object({ id: z.uuid(), name: z.string() })),
    }),
  ),
  structures: z.array(
    z.object({
      id: z.uuid(),
      classId: z.uuid(),
      sectionIds: z.array(z.uuid()),
      startedAt: z.date().nullable(),
      billedStudents: z.number().int(),
      /** What a returning student pays in the year, before concessions. */
      yearTotal: z.string(),
      /** What only a new student pays on top. */
      newStudentExtra: z.string(),
    }),
  ),
  headUse: z.array(
    z.object({ feeHeadId: z.uuid(), structures: z.number().int(), services: z.number().int() }),
  ),
  services: z.array(
    z.object({
      id: z.uuid(),
      studentId: z.uuid(),
      studentName: z.string(),
      photo: imageRefSchema.nullable(),
      className: z.string().nullable(),
      sectionName: z.string().nullable(),
      feeHeadId: z.uuid(),
      headName: z.string(),
      serviceDetail: z.string().nullable(),
      monthlyAmount: z.string(),
      subscribedFrom: isoDate,
      subscribedTo: isoDate.nullable(),
    }),
  ),
  previous: z.array(
    z.object({
      id: z.uuid(),
      studentId: z.uuid(),
      studentName: z.string(),
      className: z.string().nullable(),
      sectionName: z.string().nullable(),
      fromSession: z.string().nullable(),
      description: z.string().nullable(),
      amount: z.string(),
      paid: z.string(),
      balance: z.string(),
      status: z.string(),
    }),
  ),
  /** `made`: the school billed it, not just a family or two paying ahead. */
  months: z.array(z.object({ month: z.string(), students: z.number().int(), made: z.boolean() })),
});
export type FeeSetupDesk = z.infer<typeof feeSetupDeskSchema>;

/**
 * The web Receipts desk: one page of a session's payments, filtered on the
 * server, with the counts and totals the page heads with.
 */
export const feeReceiptSearchInputSchema = feeDashboardInputSchema.extend({
  from: isoDate.optional(),
  to: isoDate.optional(),
  /** `undone` is bounced, reversed and cancelled together. */
  status: z.enum(["all", "pending", "cleared", "undone"]).default("all"),
  mode: feePaymentModeSchema.optional(),
  /** Any of these ways of paying, for a filter that takes several. */
  modes: z.array(feePaymentModeSchema).max(10).optional(),
  search: z.string().trim().max(100).optional(),
  page: z.number().int().min(1).default(1),
  /** The page to load, for a list that keeps scrolling. Wins over `page`. */
  cursor: z.number().int().min(1).nullish(),
  pageSize: z.number().int().min(5).max(100).default(25),
  /** Adds `byDay`, for a list that heads each day with its own total. */
  days: z.boolean().optional(),
});
export type FeeReceiptSearchInput = z.infer<typeof feeReceiptSearchInputSchema>;

export const feeReceiptSearchSchema = z.object({
  rows: z.array(
    z.object({
      id: z.uuid(),
      receiptNumber: z.string(),
      paymentDate: z.string(),
      createdAt: z.date(),
      studentId: z.uuid(),
      studentName: z.string(),
      photo: imageRefSchema.nullable(),
      admissionNumber: z.string(),
      className: z.string().nullable(),
      sectionName: z.string().nullable(),
      amount: z.string(),
      lateFeeAmount: z.string(),
      discountAmount: z.string(),
      totalAmount: z.string(),
      refundedAmount: z.string(),
      mode: z.string(),
      reference: z.string().nullable(),
      bankName: z.string().nullable(),
      chequeDate: z.string().nullable(),
      status: z.string(),
      statusReason: z.string().nullable(),
      remarks: z.string().nullable(),
      collectedByName: z.string().nullable(),
      coverMonths: z.array(z.string()),
      coversPrevious: z.boolean(),
    }),
  ),
  total: z.number().int(),
  /** Across the date, mode and search filters, before the status tab. */
  tabs: z.object({ all: z.number().int(), pending: z.number().int(), cleared: z.number().int(), undone: z.number().int() }),
  /** Money taken in the filtered receipts: cleared and pending, before refunds. */
  taken: z.string(),
  pendingAmount: z.string(),
  refunded: z.string(),
  byMode: z.array(z.object({ mode: z.string(), amount: z.string(), receipts: z.number().int() })),
  /**
   * Each day's money by way of paying, before the status tab and before
   * refunds; empty unless `days` was asked for. `lateFees` is the part of
   * `cleared` that is late fees.
   */
  byDay: z.array(
    z.object({
      date: z.string(),
      mode: z.string(),
      cleared: z.string(),
      lateFees: z.string(),
      pending: z.string(),
      undone: z.string(),
    }),
  ),
});
export type FeeReceiptSearch = z.infer<typeof feeReceiptSearchSchema>;

/** The web Ledger desk: one page of the session's money book. */
export const feeLedgerSearchInputSchema = feeDashboardInputSchema.extend({
  from: isoDate.optional(),
  to: isoDate.optional(),
  /** `cash` is money that came in or went out; `adjust` is the rest. */
  kind: z.enum(["all", "cash", "adjust"]).default("all"),
  /** Only these entry types. The totals count the same entries. */
  types: z.array(z.enum(financialTransactionTypeEnum.enumValues)).max(20).optional(),
  /** One student's entries. */
  studentId: z.uuid().optional(),
  /** Adds `dayTypes`, for a list of days that open one at a time. */
  days: z.boolean().optional(),
  search: z.string().trim().max(100).optional(),
  page: z.number().int().min(1).default(1),
  /** The page to load, for a list that keeps scrolling. Wins over `page`. */
  cursor: z.number().int().min(1).nullish(),
  pageSize: z.number().int().min(5).max(200).default(50),
});
export type FeeLedgerSearchInput = z.infer<typeof feeLedgerSearchInputSchema>;

export const feeLedgerSearchSchema = z.object({
  rows: z.array(
    z.object({
      id: z.uuid(),
      date: z.string(),
      createdAt: z.date(),
      type: z.string(),
      cashEffect: ledgerCashEffectSchema,
      direction: z.enum(["credit", "debit"]),
      amount: z.string(),
      receiptNumber: z.string().nullable(),
      /** The payment behind `receiptNumber`, so a row can open it. */
      paymentId: z.uuid().nullable(),
      description: z.string().nullable(),
      feeHeadName: z.string().nullable(),
      studentId: z.uuid().nullable(),
      studentName: z.string().nullable(),
      className: z.string().nullable(),
      sectionName: z.string().nullable(),
    }),
  ),
  total: z.number().int(),
  /** Across the date and search filters, before the kind filter. */
  moneyIn: z.string(),
  moneyOut: z.string(),
  /** Non-cash rows by type: what changed what's owed without money moving. */
  adjustments: z.array(z.object({ type: z.string(), direction: z.enum(["credit", "debit"]), amount: z.string(), rows: z.number().int() })),
  byDay: z.array(z.object({ date: z.string(), moneyIn: z.string(), moneyOut: z.string() })),
  /** Each day's entries by type, after the kind filter; empty unless `days` was asked for. Newest day first. */
  dayTypes: z.array(
    z.object({
      date: z.string(),
      type: z.string(),
      cashEffect: ledgerCashEffectSchema,
      direction: z.enum(["credit", "debit"]),
      amount: z.string(),
      rows: z.number().int(),
    }),
  ),
});
export type FeeLedgerSearch = z.infer<typeof feeLedgerSearchSchema>;



/** A background "create these dues now". `rest` is the whole remaining session. */
export const startFeeDuesRunSchema = z.object({
  academicYearId: z.uuid(),
  upTo: z.enum(["this_month", "rest"]),
  classId: z.uuid().nullish(),
});
export type StartFeeDuesRunInput = z.infer<typeof startFeeDuesRunSchema>;

export const feeDuesRunSchema = z.object({
  id: z.uuid(),
  status: z.enum(["running", "done", "failed"]),
  through: isoDate,
  studentCount: z.number().int(),
  studentsWithNewDues: z.number().int(),
  insertedCount: z.number().int(),
  failedCount: z.number().int(),
  startedAt: z.date(),
  finishedAt: z.date().nullable(),
});
export type FeeDuesRun = z.infer<typeof feeDuesRunSchema>;

export const feeDashboardListInputSchema = feeDashboardInputSchema.extend({
  search: z.string().trim().max(100).optional(),
  classId: z.uuid().optional(),
  sectionId: z.uuid().optional(),
  show: z.enum(["owes", "paid", "not_billed", "all"]).default("owes"),
  /** `class` is class order, then section, then roll number. */
  sort: z.enum(["oldest", "highest", "name", "class"]).default("oldest"),
  page: z.coerce.number().int().min(1).default(1),
  /** The page to load, for a list that keeps scrolling. Wins over `page`. */
  cursor: z.coerce.number().int().min(1).nullish(),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
  /** "year" adds each student's months, for the year view. The list itself is unchanged. */
  view: z.enum(["list", "year"]).default("list"),
  /**
   * How late, among those who owe: only this month, one month, two or three,
   * four or more (last session's dues count as four or more).
   */
  late: z.enum(["this_month", "one", "two_three", "four_plus"]).optional(),
  /**
   * Only students who still owe for this month ("YYYY-MM", the month the due
   * charges for), or for last session ("previous"). Rows then carry `monthDue`,
   * and `total`, `totalDue` and the highest-first order count that money only.
   */
  month: z.union([z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/), z.literal("previous")]).optional(),
});
export type FeeDashboardListInput = z.infer<typeof feeDashboardListInputSchema>;

/**
 * One student's month in the year view. paid: nothing left; due: nothing paid
 * and owed by now; upcoming: created for a later month, nothing paid; partial:
 * some paid and some left, in any month (the month's place says whether the
 * rest is owed yet); none: no due in that month.
 */
export const feeYearMonthStateSchema = z.enum(["paid", "due", "partial", "upcoming", "none"]);
export type FeeYearMonthState = z.infer<typeof feeYearMonthStateSchema>;

export const feeDashboardRowSchema = z.object({
  studentId: z.uuid(),
  studentName: z.string(),
  admissionNumber: z.string(),
  className: z.string(),
  sectionName: z.string().nullable(),
  rollNumber: z.string().nullable(),
  enrollmentStatus: z.string(),
  billed: z.boolean(),
  /** Their class's earlier payments are still being added, so nobody asks for `dueNow` yet (ADR-113). */
  held: z.boolean(),
  dueNow: z.string(),
  thisMonth: z.string(),
  overdue: z.string(),
  previousDues: z.string(),
  later: z.string(),
  overdueMonths: z.number().int(),
  oldestDueDate: z.string().nullable(),
  lastPaymentDate: z.string().nullable(),
  lastPaymentAmount: z.string().nullable(),
  /** The student's main parent, when one is on record. */
  parentName: z.string().nullable(),
  parentPhone: z.string().nullable(),
  /** The ten digits to WhatsApp the parent on, or null (ADR-096). */
  parentWhatsapp: z.string().nullable(),
  /** With a `month` filter only: what is still owed for that month. */
  monthDue: z.string().optional(),
  /** Year view only: one state per month in `months`, in the same order. */
  monthStates: z.array(feeYearMonthStateSchema).optional(),
  /** Year view only: how much of each month is paid, 0 to 100, same order as `monthStates`. */
  monthPaid: z.array(z.number().int().min(0).max(100)).optional(),
});
export type FeeDashboardRow = z.infer<typeof feeDashboardRowSchema>;

export const feeDashboardListOutputSchema = z.object({
  rows: z.array(feeDashboardRowSchema),
  total: z.number().int(),
  totalDue: z.string(),
  page: z.number().int(),
  totalPages: z.number().int(),
  /** The next `cursor`, or null on the last page. */
  nextCursor: z.number().int().nullable(),
  /** How many students each tab holds, under the same class, section and search. */
  tabs: z.object({ owes: z.number().int(), paid: z.number().int(), notBilled: z.number().int(), all: z.number().int() }),
  /** Those who owe, by how late, under the same class, section and search. */
  aging: z.array(
    z.object({ key: z.enum(["this_month", "one", "two_three", "four_plus"]), students: z.number().int(), amount: z.string() }),
  ),
  /**
   * Year view only: the session's months, leaving out a month up to now that
   * has no dues anywhere in the school (a month without fees). `current` is
   * the month "due now" counts up to.
   */
  months: z
    .array(z.object({ key: z.string(), label: z.string(), current: z.boolean() }))
    .optional(),
});
export type FeeDashboardListOutput = z.infer<typeof feeDashboardListOutputSchema>;

export const feeStudentSummaryInputSchema = feeDashboardInputSchema.extend({
  studentId: z.uuid(),
});
export type FeeStudentSummaryInput = z.infer<typeof feeStudentSummaryInputSchema>;

/** Everything the student fee page shows, in one call. */
export const feeStudentSummarySchema = z.object({
  student: z.object({
    id: z.uuid(),
    name: z.string(),
    admissionNumber: z.string(),
    className: z.string().nullable(),
    sectionName: z.string().nullable(),
    rollNumber: z.string().nullable(),
    enrollmentId: z.uuid().nullable(),
    enrollmentStatus: z.string().nullable(),
  }),
  /** Their class's earlier payments are still being added, so nobody asks for the amount yet (ADR-113). */
  held: z.boolean(),
  feeRecord: z
    .object({
      id: z.uuid(),
      status: z.string(),
      structureId: z.uuid(),
      structureName: z.string(),
      effectiveFrom: z.string(),
      isNewStudent: z.boolean(),
    })
    .nullable(),
  structureChoices: z.array(z.object({ id: z.uuid(), name: z.string() })),
  totals: z.object({
    dueNow: z.string(),
    thisMonth: z.string(),
    overdue: z.string(),
    previousDues: z.string(),
    later: z.string(),
    /** The plan's dues not billed yet (after concessions): the rest of the session. */
    notBilled: z.string(),
    paid: z.string(),
    concession: z.string(),
    discount: z.string(),
  }),
  months: z.array(
    z.object({
      month: z.string(),
      label: z.string(),
      net: z.string(),
      paid: z.string(),
      balance: z.string(),
      /** What the plan will bill in this month that is not billed yet. */
      planned: z.string(),
      /** "planned": nothing billed in this month yet, but the plan charges it. */
      state: z.enum(["overdue", "due", "upcoming", "paid", "planned", "none"]),
    }),
  ),
  dues: z.array(feeInstallmentSelectSchema.extend({ feeHeadName: z.string() })),
  /** Dues staff cancelled by hand this session, newest first. They can be charged again. */
  cancelledDues: z.array(feeInstallmentSelectSchema.extend({ feeHeadName: z.string() })),
  previousDues: z.array(openingBalanceSelectSchema),
  concessions: z.array(
    z.object({
      id: z.uuid(),
      concessionType: z.string(),
      calculationType: z.string(),
      value: z.string(),
      concessionAmount: z.string(),
      reason: z.string().nullable(),
      feeHeadName: z.string().nullable(),
      validFrom: z.string(),
      validTo: z.string().nullable(),
      createdAt: z.date(),
      createdByName: z.string().nullable(),
    }),
  ),
  recentPayments: z.array(feePaymentSelectSchema.extend({ refundedAmount: z.string() })),
  /**
   * Brothers and sisters in this session: other children who share a live
   * parent record with this one. `parentName` is that shared parent.
   */
  siblings: z.array(
    z.object({
      id: z.uuid(),
      name: z.string(),
      className: z.string(),
      sectionName: z.string().nullable(),
      parentName: z.string(),
      dueNow: z.string(),
    }),
  ),
  /**
   * Every receipt this session, newest first. `coverMonths` are the fee months
   * (YYYY-MM) its money went to; `coversPrevious` says some went to last
   * session's dues.
   */
  payments: z.array(
    feePaymentSelectSchema.extend({
      refundedAmount: z.string(),
      // The part given back without owing the dues again (a closed session only).
      moneyBackAmount: z.string(),
      coverMonths: z.array(z.string()),
      coversPrevious: z.boolean(),
    }),
  ),
});
export type FeeStudentSummary = z.infer<typeof feeStudentSummarySchema>;

// ---------------------------------------------------------------------------
// Printed documents
// ---------------------------------------------------------------------------

export const FEE_DOCUMENT_KINDS = [
  "receipt",
  "statement",
  "dueNotice",
  "defaulters",
  "dayBook",
  "chequeList",
  "noDues",
  "structureSheet",
] as const;
export type FeeDocumentKind = (typeof FEE_DOCUMENT_KINDS)[number];

/** Receipt-roll paper: 58mm and 80mm (ADR-132). */
export const thermalPaperSchema = z.enum(["thermal_58", "thermal_80"]);
export type ThermalPaper = z.infer<typeof thermalPaperSchema>;

export const feeReceiptLayoutSchema = z.enum([
  "a4_full",
  "a4_half_two",
  "a4_half_top",
  "a4_half_bottom",
  "thermal_58",
  "thermal_80",
]);
export type FeeReceiptLayout = z.infer<typeof feeReceiptLayoutSchema>;

/** Finished HTML, plus the page size the phone needs to turn it into a PDF. */
export const feeDocumentSchema = z.object({
  html: z.string(),
  fileName: z.string(),
  width: z.number(),
  height: z.number(),
});
export type FeeDocument = z.infer<typeof feeDocumentSchema>;

export const feeDocumentNoticesSchema = z.object({
  academicYearId: z.uuid(),
  classId: z.uuid().optional(),
  sectionId: z.uuid().optional(),
  perPage: z.union([z.literal(1), z.literal(2), z.literal(4)]).default(2),
  /** On a receipt roll, one notice a strip, whatever `perPage` says. */
  paper: thermalPaperSchema.optional(),
  /** Only these students (ticked on the Dues list, or one fee page). */
  studentIds: z.array(z.uuid()).min(1).max(500).optional(),
});
export type FeeDocumentNoticesInput = z.infer<typeof feeDocumentNoticesSchema>;

export const feeDocumentDefaultersSchema = z.object({
  academicYearId: z.uuid(),
  classId: z.uuid().optional(),
  sectionId: z.uuid().optional(),
});
export type FeeDocumentDefaultersInput = z.infer<typeof feeDocumentDefaultersSchema>;

export const feeDocumentDayBookSchema = z.object({
  academicYearId: z.uuid(),
  date: isoDate,
  /** On a receipt roll only the day's totals print; left out, the whole book on A4. */
  paper: thermalPaperSchema.optional(),
});
export type FeeDocumentDayBookInput = z.infer<typeof feeDocumentDayBookSchema>;

export const feeDocumentMonthSchema = z.object({ academicYearId: z.uuid(), month: reportMonth });
export type FeeDocumentMonthInput = z.infer<typeof feeDocumentMonthSchema>;
/** The Payments or Ledger list as the screen shows it, on paper: its filters, never a page of it. */
export const feeDocumentPaymentsSchema = feeReceiptSearchInputSchema
  .omit({ organizationId: true, page: true, cursor: true, pageSize: true, days: true });
export type FeeDocumentPaymentsInput = z.infer<typeof feeDocumentPaymentsSchema>;
export const feeDocumentEntriesSchema = feeLedgerSearchInputSchema
  .omit({ organizationId: true, page: true, cursor: true, pageSize: true, days: true });
export type FeeDocumentEntriesInput = z.infer<typeof feeDocumentEntriesSchema>;
/** An Excel file. */
export const feeDocumentFileSchema = z.object({ fileName: z.string(), base64: z.string() });
export type FeeDocumentFile = z.infer<typeof feeDocumentFileSchema>;

const printLines = z
  .string()
  .max(300)
  .refine((value) => value.split("\n").length <= 3, "Keep this to three lines.")
  .refine(
    (value) => value.split("\n").every((line) => line.length <= 80),
    "Keep each line to 80 characters.",
  );

export const feePrintUpiModeSchema = z.enum(["off", "upi_id", "image"]);

export const feePrintSettingsSchema = z.object({
  headerText: z.string(),
  subText: z.string(),
  footerText: z.string(),
  signatureLabel: z.string(),
  titles: z.record(z.string(), z.string()),
  showAmountInWords: z.boolean(),
  receiptLayout: feeReceiptLayoutSchema,
  upiMode: feePrintUpiModeSchema,
  upiId: z.string().nullable(),
  upiPayeeName: z.string().nullable(),
  logoObjectId: z.uuid().nullable(),
  upiImageObjectId: z.uuid().nullable(),
});
export type FeePrintSettings = z.infer<typeof feePrintSettingsSchema>;

export const updateFeePrintSettingsSchema = z
  .object({
    headerText: printLines,
    subText: printLines,
    footerText: printLines,
    signatureLabel: z.string().trim().max(60),
    titles: z.partialRecord(z.enum(FEE_DOCUMENT_KINDS), z.string().trim().max(60)),
    showAmountInWords: z.boolean(),
    receiptLayout: feeReceiptLayoutSchema,
    upiMode: feePrintUpiModeSchema,
    upiId: z
      .string()
      .trim()
      .regex(/^[\w.\-+]+@[\w.\-]+$/, "Enter a UPI ID like school@bank.")
      .nullish(),
    upiPayeeName: z.string().trim().max(100).nullish(),
    logoObjectId: z.uuid().nullish(),
    upiImageObjectId: z.uuid().nullish(),
  })
  .partial();
export type UpdateFeePrintSettingsInput = z.infer<typeof updateFeePrintSettingsSchema>;

/**
 * An upload link for a printing image (ADR-063). Which slot it is for decides
 * how it is stored: a QR is never lossy-compressed.
 */
export const feePrintImageUploadSchema = z.object({
  kind: z.enum(["logo", "upi_qr"]),
  file: uploadRequestSchema,
});
export type FeePrintImageUploadInput = z.infer<typeof feePrintImageUploadSchema>;
