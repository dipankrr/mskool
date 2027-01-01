import {
  addOpeningDueInput,
  addPayrollLineInput,
  addPayrollMonthInput,
  addToMonthInput,
  cancelSalaryPaymentInput,
  changeOpeningDueInput,
  changeSlipInput,
  closeAdvanceInput,
  closeOpeningDueInput,
  countUnmarkedInput,
  feeDocumentSchema,
  finalisePayrollInput,
  finalisePersonInput,
  giveAdvanceInput,
  holdSlipInput,
  mySalarySchema,
  mySalarySlipInput,
  payrollAccessSchema,
  payrollAdvancesSchema,
  payrollAnswerInput,
  payrollDuesSchema,
  payrollHomeSchema,
  payrollLedgerLinesInput,
  payrollLedgerLinesSchema,
  payrollLedgerPeopleSchema,
  payrollMonthInput,
  payrollMonthSchema,
  payrollPersonPageSchema,
  payrollSalariesSchema,
  payrollSettlementInput,
  payrollSettlementSchema,
  payrollSetupInfoSchema,
  payrollWaitingCountSchema,
  payrollYearInput,
  printPayrollLedgerInput,
  printSlipsInput,
  recordSalaryPaymentsInput,
  removePayrollLineInput,
  reopenPayrollInput,
  returnAdvanceInput,
  salaryPreviewSchema,
  setSalaryInput,
  startPayrollInput,
  updateAdvanceInput,
  updatePayrollSettingsInput,
} from "@repo/contracts";
import { isAssignmentExpired, type UserAuthCache } from "@repo/authz";
import { branchSettingsCopyService, payrollBooksService, payrollMoneyService, payrollRunService, payrollService, type PayActor } from "@repo/services";
import { z } from "zod";
import { branchListSchema, fromBranchInput, otherBranches, requireAt } from "../other-branch";
import { protectedProcedure, router, staffProcedure } from "../trpc";

/**
 * PAYROLL (ADR-088, ADR-091). Thin: gate, validate, call the service.
 *
 * Three permissions, none of them `staff:*`:
 *   payroll:read    see salaries, months, dues and the ledger
 *   payroll:manage  type salaries, advances and a month's amount; prepare a draft
 *   payroll:pay     finalise and reopen a month; record and cancel payments
 *
 * Every call names the branch and uses the STRICT builder, the lists too. The
 * permissive list builder would answer a class-scoped grant with the part of
 * the branch it reaches, and a salary list has no such part: it is the whole
 * branch or nothing. `branchOf` in the service refuses a class or section.
 */
const atSchool = { schoolId: z.uuid() };
const ok = z.object({ ok: z.literal(true) });

const read = () => staffProcedure("payroll:read").input(z.object(atSchool));
const manage = () => staffProcedure("payroll:manage").input(z.object(atSchool));
const pay = () => staffProcedure("payroll:pay").input(z.object(atSchool));

/** The org admin is the one person who may change their own pay (rule W4). */
function actorOf(ctx: { userId: string; organizationId: string; authCache: UserAuthCache }): PayActor {
  const now = new Date();
  return {
    userId: ctx.userId,
    isOrgAdmin: ctx.authCache.assignments.some(
      (a) => a.organizationId === ctx.organizationId && a.roleType === "org_admin" && a.scopeType === "org" && !isAssignmentExpired(a, now),
    ),
  };
}

export const payrollRouter = router({
  // ── My own pay: the login's staff record and nobody else's (W5) ──────────
  my: router({
    slips: protectedProcedure
      .input(z.object({ organizationId: z.uuid() }))
      .output(mySalarySchema.nullable())
      .query(({ ctx, input }) => payrollBooksService.mine(input.organizationId, ctx.session.user.id)),
    print: protectedProcedure
      .input(mySalarySlipInput)
      .output(feeDocumentSchema)
      .query(({ ctx, input }) => payrollBooksService.printMine(input.organizationId, ctx.session.user.id, input.slipId)),
  }),

  // ── Reads ────────────────────────────────────────────────────────────────
  info: read().output(payrollSetupInfoSchema).query(({ ctx }) => payrollBooksService.info(ctx.scope)),
  waitingCount: read().output(payrollWaitingCountSchema).query(({ ctx }) => payrollBooksService.waitingCount(ctx.scope)),
  home: read()
    .input(payrollYearInput)
    .output(payrollHomeSchema)
    .query(({ ctx, input }) => payrollBooksService.home(ctx.scope, ctx.userId, input)),
  month: read()
    .input(payrollMonthInput)
    .output(payrollMonthSchema)
    .query(({ ctx, input }) => payrollBooksService.month(ctx.scope, ctx.userId, input)),
  dues: read().output(payrollDuesSchema).query(({ ctx }) => payrollBooksService.dues(ctx.scope, ctx.userId)),
  salaries: read().output(payrollSalariesSchema).query(({ ctx }) => payrollBooksService.salaries(ctx.scope, ctx.userId)),
  advances: read().output(payrollAdvancesSchema).query(({ ctx }) => payrollBooksService.advances(ctx.scope, ctx.userId)),
  person: read()
    .input(z.object({ staffId: z.uuid() }))
    .output(payrollPersonPageSchema)
    .query(({ ctx, input }) => payrollBooksService.person(ctx.scope, ctx.userId, input.staffId)),
  settlement: read()
    .input(payrollSettlementInput)
    .output(payrollSettlementSchema)
    .query(({ ctx, input }) => payrollBooksService.settlement(ctx.scope, ctx.userId, input.staffId)),
  /** What saving a salary would do to the open month. Sent like the save, and saves nothing. */
  salaryPreview: manage()
    .input(setSalaryInput)
    .output(salaryPreviewSchema)
    .query(({ ctx, input }) => payrollService.previewSalary(ctx.scope, actorOf(ctx), input)),
  access: read().output(payrollAccessSchema).query(({ ctx }) => payrollBooksService.access(ctx.scope)),

  ledger: router({
    people: read()
      .input(payrollYearInput)
      .output(payrollLedgerPeopleSchema)
      .query(({ ctx, input }) => payrollBooksService.ledgerPeople(ctx.scope, ctx.userId, input)),
    lines: read()
      .input(payrollLedgerLinesInput)
      .output(payrollLedgerLinesSchema)
      .query(({ ctx, input }) => payrollBooksService.ledgerLines(ctx.scope, ctx.userId, input)),
  }),

  print: router({
    slips: read()
      .input(printSlipsInput)
      .output(feeDocumentSchema)
      .mutation(({ ctx, input }) => payrollBooksService.printSlips(ctx.scope, ctx.userId, input.slipIds)),
    settlement: read()
      .input(payrollSettlementInput)
      .output(feeDocumentSchema)
      .query(({ ctx, input }) => payrollBooksService.printSettlement(ctx.scope, ctx.userId, input.staffId)),
    ledger: read()
      .input(printPayrollLedgerInput)
      .output(feeDocumentSchema)
      .query(({ ctx, input }) => payrollBooksService.printLedger(ctx.scope, ctx.userId, input)),
  }),

  // ── Setting up, salaries and the month ───────────────────────────────────
  start: manage()
    .input(startPayrollInput)
    .output(ok)
    .mutation(({ ctx, input }) => payrollService.start(ctx.scope, actorOf(ctx), input)),
  updateSettings: manage()
    .input(updatePayrollSettingsInput)
    .output(ok)
    .mutation(({ ctx, input }) => payrollService.updateSettings(ctx.scope, actorOf(ctx), input)),
  /** Pay settings from another branch this person runs too. Never its salaries (G12). */
  copySources: manage()
    .output(branchListSchema)
    .query(async ({ ctx, input }) => branchSettingsCopyService.sources(ctx.organizationId, await otherBranches(ctx, input.schoolId, "payroll:manage"), "payroll")),
  copySettingsFrom: manage()
    .input(fromBranchInput)
    .output(ok)
    .mutation(async ({ ctx, input }) => {
      await requireAt(ctx, input.fromSchoolId, ["payroll:manage"]);
      return branchSettingsCopyService.payroll(ctx.scope, actorOf(ctx), input.fromSchoolId);
    }),
  setSalary: manage()
    .input(setSalaryInput)
    .output(z.object({ keptMonth: z.string().nullable(), addedTo: z.string().nullable(), arrears: salaryPreviewSchema.shape.arrears }))
    .mutation(({ ctx, input }) => payrollService.setSalary(ctx.scope, actorOf(ctx), input)),
  /**
   * What the monthly job does, asked for by the page when the job hasn't run.
   * It only adds months whose day has come, at the saved salaries, so seeing
   * payroll is enough to ask for it.
   */
  addDueMonths: read()
    .output(z.object({ months: z.array(z.string()), people: z.number().int() }))
    .mutation(({ ctx }) => payrollService.addDueMonths(ctx.scope)),
  addMonth: manage()
    .input(addPayrollMonthInput)
    .output(z.object({ people: z.number().int() }))
    .mutation(({ ctx, input }) => payrollService.addMonthNow(ctx.scope, actorOf(ctx), input.month)),
  addToMonth: manage()
    .input(addToMonthInput)
    .output(ok)
    .mutation(({ ctx, input }) => payrollService.addToMonth(ctx.scope, actorOf(ctx), input)),
  changeSlip: manage()
    .input(changeSlipInput)
    .output(ok)
    .mutation(({ ctx, input }) => payrollService.changeSlip(ctx.scope, actorOf(ctx), input)),
  holdSlip: manage()
    .input(holdSlipInput)
    .output(ok)
    .mutation(({ ctx, input }) => payrollService.holdSlip(ctx.scope, actorOf(ctx), input.slipId, input.reason)),

  // ── Full payroll: the draft, and making it final ─────────────────────────
  draft: router({
    answer: manage()
      .input(payrollAnswerInput)
      .output(ok)
      .mutation(({ ctx, input }) => payrollRunService.answer(ctx.scope, actorOf(ctx), input)),
    addLine: manage()
      .input(addPayrollLineInput)
      .output(ok)
      .mutation(({ ctx, input }) => payrollRunService.addLine(ctx.scope, actorOf(ctx), input)),
    removeLine: manage()
      .input(removePayrollLineInput)
      .output(ok)
      .mutation(({ ctx, input }) => payrollRunService.removeLine(ctx.scope, actorOf(ctx), input.lineId)),
    countUnmarked: manage()
      .input(countUnmarkedInput)
      .output(ok)
      .mutation(({ ctx, input }) => payrollRunService.countUnmarked(ctx.scope, input)),
    finalise: pay()
      .input(finalisePayrollInput)
      .output(z.object({ people: z.number().int(), net: z.string() }))
      .mutation(({ ctx, input }) => payrollRunService.finalise(ctx.scope, actorOf(ctx), input)),
    finalisePerson: pay()
      .input(finalisePersonInput)
      .output(ok)
      .mutation(({ ctx, input }) => payrollRunService.finalisePerson(ctx.scope, actorOf(ctx), input)),
    reopen: pay()
      .input(reopenPayrollInput)
      .output(ok)
      .mutation(({ ctx, input }) => payrollRunService.reopen(ctx.scope, actorOf(ctx), input)),
  }),

  // ── Money ────────────────────────────────────────────────────────────────
  recordPayments: pay()
    .input(recordSalaryPaymentsInput)
    .output(z.object({ recorded: z.number().int() }))
    .mutation(({ ctx, input }) => payrollMoneyService.record(ctx.scope, actorOf(ctx), input)),
  cancelPayment: pay()
    .input(cancelSalaryPaymentInput)
    .output(ok)
    .mutation(({ ctx, input }) => payrollMoneyService.cancel(ctx.scope, actorOf(ctx), input.paymentId, input.reason)),

  oldDue: router({
    add: manage()
      .input(addOpeningDueInput)
      .output(ok)
      .mutation(({ ctx, input }) => payrollMoneyService.addOpeningDue(ctx.scope, actorOf(ctx), input)),
    change: manage()
      .input(changeOpeningDueInput)
      .output(ok)
      .mutation(({ ctx, input }) => payrollMoneyService.changeOpeningDue(ctx.scope, actorOf(ctx), input)),
    close: manage()
      .input(closeOpeningDueInput)
      .output(ok)
      .mutation(({ ctx, input }) => payrollMoneyService.closeOpeningDue(ctx.scope, actorOf(ctx), input.openingDueId, input.reason)),
  }),

  advance: router({
    give: manage()
      .input(giveAdvanceInput)
      .output(ok)
      .mutation(({ ctx, input }) => payrollMoneyService.giveAdvance(ctx.scope, actorOf(ctx), input)),
    update: manage()
      .input(updateAdvanceInput)
      .output(ok)
      .mutation(({ ctx, input }) => payrollMoneyService.updateAdvance(ctx.scope, actorOf(ctx), input)),
    returned: manage()
      .input(returnAdvanceInput)
      .output(ok)
      .mutation(({ ctx, input }) => payrollMoneyService.returnAdvance(ctx.scope, actorOf(ctx), input)),
    close: manage()
      .input(closeAdvanceInput)
      .output(ok)
      .mutation(({ ctx, input }) => payrollMoneyService.closeAdvance(ctx.scope, actorOf(ctx), input.advanceId, input.reason)),
  }),
});
