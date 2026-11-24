import {
  annualCardOutputSchema,
  annualClassInput,
  annualGenerateOutputSchema,
  annualOverviewInput,
  annualOverviewOutputSchema,
  annualPolicyOutputSchema,
  annualPublishOutputSchema,
  annualReadinessOutputSchema,
  annualStudentInput,
  annualTableOutputSchema,
  deleteAnnualPolicyInput,
  listAnnualPoliciesInput,
  saveAnnualPolicyInput,
  componentResultSelectSchema,
  createExamSchema,
  createGradingScaleSchema,
  createPassCriteriaSchema,
  createSubjectTypeSchema,
  examClassPublicationSelectSchema,
  examComponentSelectSchema,
  examEligibilitySelectSchema,
  examScheduleSelectSchema,
  examSelectSchema,
  examTransitionInput,
  gradingScaleBandSelectSchema,
  gradingScaleSelectSchema,
  overrideEligibilityInput,
  passCriteriaSelectSchema,
  publishedReportCardSelectSchema,
  publishClassInput,
  publishExamInput,
  revisionWindowInput,
  saveComponentResultInput,
  saveExamComponentsInput,
  saveExamSchedulesInput,
  saveTermAssessmentInput,
  subjectTypeSelectSchema,
  submitRevisionInput,
  termAssessmentSelectSchema,
  updateExamSchema,
  updatePassCriteriaSchema,
  updateSubjectTypeSchema,
  verifyComponentResultsInput,
  entryGridOutputSchema,
  examProgressOutputSchema,
  classResultsOutputSchema,
  classResultV2Input,
  passRuleOutputSchema,
  saveResultRemarksInput,
  holdResultInput,
  releaseResultInput,
  setAdjustmentInput,
  publishResultInput,
  publishResultOutputSchema,
  correctMarkInput,
  unlockExamInput,
  saveMarksBatchInput,
  saveMarksBatchOutputSchema,
  classSubjectSetupInput,
  classSubjectSetupOutputSchema,
  saveCombinedSubjectInput,
  saveSubjectPartsInput,
  saveSubjectScaleInput,
  setStudentStreamInput,
  setStudentSubjectsInput,
  studentSubjectsOutputSchema,
  subjectPartOutputSchema,
  resultSetupOutputSchema,
  classResultDefaultsListSchema,
  classResultDefaultsOutputSchema,
  passRulePresetSchema,
  resultSetupKeySchema,
  saveClassResultDefaultsInput,
  savePassRuleInput,
  saveResultSetupInput,
  classCardsV2OutputSchema,
  classResultV2OutputSchema,
  studentLatestResultInput,
  studentLatestResultSchema,
  publicationRowSchema,
  studentEntriesOutputSchema,
  classSetOutputSchema,
  portalChildInputSchema,
  portalExamDetailInputSchema,
  portalExamDetailSchema,
  portalExamListSchema,
  admitCardDocumentInput,
  admitCardDocumentSchema,
  admitCardListInput,
  admitCardListSchema,
  admitStudentDuesInput,
  admitStudentDuesSchema,
  type AdmitFeeVisibility,
} from "@repo/contracts";
import {
  admitCardService,
  portalExamScheduleService,
  examAnnualService,
  examConfigService,
  examMarksService,
  examResultsService,
  resultsV2Service,
  resultSetupService,
  classSubjectSetupService,
  marksBatchService,
  resultsPublishService,
  resultNotesService,
  setCarriesTermGrades,
} from "@repo/services";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import {
  evaluateSubjectGate,
  resolveStudentOwner,
  router,
  staffListProcedure,
  staffProcedure,
  studentProcedure,
  type OwnerResolver,
} from "../trpc";
import { loadScopeNode, type Permission } from "@repo/authz";

/** How much of the fee picture an admit-card caller sees (ADR-077). */
function admitFees(can: (p: Permission) => boolean): AdmitFeeVisibility {
  if (can("fee_report:read")) return "amounts";
  if (can("fee_payment:read")) return "flag";
  return "none";
}

/**
 * EXAMS — Phase 5 (ADR-032). Namespaced `exam.*` for the staff side and
 * `portalExam.*` for the parents' read-only card door.
 *
 * Routers stay thin: validate, resolve scope, call the service, map empty to
 * NOT_FOUND. The two load-bearing pieces here are ADR-029's SUBJECT GATE —
 * `marks.save` composes `subjectGate: true`, which requires sectionId +
 * subjectId in the input and a live section_teacher_assignments fact AFTER
 * the permission check (check:builders enforces the wiring) — and hard rule
 * 8: the portal sub-router reads `published_report_cards` ONLY, through
 * ownership, never the live tables.
 *
 * Permissions (authz vocabulary, one addition): `exam:*` runs the config and
 * lifecycle, `marks:create/update` the autosave cell (subject-gated),
 * `marks:verify` the review view — deliberately NOT subject-gated: the
 * verifiers are class teachers, VPs and principals, who hold no teaching
 * assignment (the gate fact), while the entering subject teacher is
 * excluded by simply not holding the permission. The service still binds
 * every batch to one paper + section + enrolled students, so a batch can
 * neither wander papers nor verify strangers.
 * `marks:publish` the correction ledger
 * (cache-bypassed sensitive permission), `report_card:read` staff card
 * history. Publication is `exam:publish` — a school-level act.
 *
 * Owner-resolved mutations address the row as `id` (the builder's gate
 * resolves `input.id`): `examId`/`scheduleId`/`componentResultId` never
 * appear as top-level input names on those routes.
 */

const resolveExamOwner: OwnerResolver = async (organizationId, id) => {
  const schoolId = await examConfigService.getExamOwnerId(organizationId, id);
  if (!schoolId) throw new TRPCError({ code: "NOT_FOUND", message: "Exam not found." });
  return { type: "school", id: schoolId };
};

const resolveSubjectTypeOwner: OwnerResolver = async (organizationId, id) => {
  const schoolId = await examConfigService.getSubjectTypeOwnerId(organizationId, id);
  if (!schoolId) throw new TRPCError({ code: "NOT_FOUND", message: "Subject type not found." });
  return { type: "school", id: schoolId };
};

const resolveGradingScaleOwner: OwnerResolver = async (organizationId, id) => {
  const schoolId = await examConfigService.getGradingScaleOwnerId(organizationId, id);
  if (!schoolId) throw new TRPCError({ code: "NOT_FOUND", message: "Grading scale not found." });
  return { type: "school", id: schoolId };
};

const resolveScheduleOwner: OwnerResolver = async (organizationId, id) => {
  const schoolId = await examConfigService.getScheduleOwnerId(organizationId, id);
  if (!schoolId) throw new TRPCError({ code: "NOT_FOUND", message: "Schedule not found." });
  return { type: "school", id: schoolId };
};

const resolveComponentResultOwner: OwnerResolver = async (organizationId, id) => {
  const schoolId = await examMarksService.getComponentResultOwnerId(organizationId, id);
  if (!schoolId) throw new TRPCError({ code: "NOT_FOUND", message: "Entry not found." });
  return { type: "school", id: schoolId };
};

const resolvePassCriteriaOwner: OwnerResolver = async (organizationId, id) => {
  const schoolId = await examConfigService.getPassCriteriaOwnerId(organizationId, id);
  if (!schoolId) throw new TRPCError({ code: "NOT_FOUND", message: "Pass criteria not found." });
  return { type: "school", id: schoolId };
};

export const examRouter = router({
  // ADR-079: one class's exam, term or final result, worked out when opened.
  resultsV2: router({
    // A teacher scoped to one section reads her class's result, as the old results did (ADR-028 overlap).
    class: staffProcedure("exam:read", { gate: "overlap" })
      .meta({ openapi: { method: "POST", path: "/exam/results-v2/class", tags: ["results"], summary: "One class's exam, term or final result (worked out when opened)", protect: true } })
      .input(classResultV2Input)
      .output(classResultV2OutputSchema)
      .query(({ ctx, input }) => resultsV2Service.classResult(ctx.scope, input)),

    // The class's current cards for one result, to print (frozen snapshots, never the live result).
    cards: staffProcedure("report_card:read", { gate: "overlap" })
      .meta({ openapi: { method: "POST", path: "/exam/results-v2/cards", tags: ["results"], summary: "One class's current cards for a result, to print", protect: true } })
      .input(classResultV2Input)
      .output(classCardsV2OutputSchema)
      .query(({ ctx, input }) => resultsPublishService.currentCards(ctx.scope, input)),

    // How a term or final result is made, and the class defaults.
    setup: staffProcedure("exam:read")
      .meta({ openapi: { method: "POST", path: "/exam/results-v2/setup", tags: ["results"], summary: "A result's saved setup, or null when it uses the default", protect: true } })
      .input(resultSetupKeySchema)
      .output(resultSetupOutputSchema)
      .query(({ ctx, input }) => resultSetupService.getSetup(ctx.scope, input)),

    saveSetup: staffProcedure("exam:update")
      .meta({ openapi: { method: "PUT", path: "/exam/results-v2/setup", tags: ["results"], summary: "Save how a term or final result is made", protect: true } })
      .input(saveResultSetupInput)
      .output(z.object({ id: z.uuid() }))
      .mutation(({ ctx, input }) => resultSetupService.saveSetup(ctx.scope, ctx.userId, input)),

    defaults: staffProcedure("exam:read")
      .meta({ openapi: { method: "GET", path: "/exam/results-v2/defaults", tags: ["results"], summary: "The year's default pass rule and scale, school-wide and per class", protect: true } })
      .input(z.object({ academicYearId: z.uuid() }))
      .output(classResultDefaultsListSchema)
      .query(({ ctx, input }) => resultSetupService.listClassDefaults(ctx.scope, input.academicYearId)),

    saveDefaults: staffProcedure("exam:update")
      .meta({ openapi: { method: "PUT", path: "/exam/results-v2/defaults", tags: ["results"], summary: "A class's (or the school's) default pass rule and grading scale", protect: true } })
      .input(saveClassResultDefaultsInput)
      .output(classResultDefaultsOutputSchema)
      .mutation(({ ctx, input }) => resultSetupService.saveClassDefaults(ctx.scope, ctx.userId, input)),

    // Class subject setup: parts, combined subjects, the subject's scale.
    classSubjects: staffProcedure("subject:read")
      .meta({ openapi: { method: "POST", path: "/exam/results-v2/class-subjects", tags: ["results"], summary: "A class's subjects with their parts and result settings", protect: true } })
      .input(classSubjectSetupInput)
      .output(classSubjectSetupOutputSchema)
      .query(({ ctx, input }) => classSubjectSetupService.classSubjects(ctx.scope, input)),
    saveParts: staffProcedure("subject:update")
      .meta({ openapi: { method: "PUT", path: "/exam/results-v2/parts", tags: ["results"], summary: "Replace a class subject's parts", protect: true } })
      .input(saveSubjectPartsInput)
      .output(z.array(subjectPartOutputSchema))
      .mutation(({ ctx, input }) => classSubjectSetupService.saveParts(ctx.scope, ctx.userId, input)),
    saveCombined: staffProcedure("subject:update")
      .meta({ openapi: { method: "PUT", path: "/exam/results-v2/combined", tags: ["results"], summary: "Make a class subject combined from others, or not", protect: true } })
      .input(saveCombinedSubjectInput)
      .output(z.object({ mappingId: z.uuid() }))
      .mutation(({ ctx, input }) => classSubjectSetupService.saveCombined(ctx.scope, ctx.userId, input)),
    saveSubjectScale: staffProcedure("subject:update")
      .meta({ openapi: { method: "PUT", path: "/exam/results-v2/subject-scale", tags: ["results"], summary: "A class subject's grading scale", protect: true } })
      .input(saveSubjectScaleInput)
      .output(z.object({ mappingId: z.uuid() }))
      .mutation(({ ctx, input }) => classSubjectSetupService.saveSubjectScale(ctx.scope, ctx.userId, input)),

    // Who takes which subject, and stream.
    studentSubjects: staffProcedure("enrollment:read")
      .meta({ openapi: { method: "POST", path: "/exam/results-v2/student-subjects", tags: ["results"], summary: "What each student of a class takes", protect: true } })
      .input(classSubjectSetupInput)
      .output(studentSubjectsOutputSchema)
      .query(({ ctx, input }) => classSubjectSetupService.studentSubjects(ctx.scope, input)),
    setStudentSubjects: staffProcedure("enrollment:update")
      .meta({ openapi: { method: "PUT", path: "/exam/results-v2/student-subjects", tags: ["results"], summary: "Tick or untick subjects for one or many students", protect: true } })
      .input(setStudentSubjectsInput)
      .output(z.object({ changed: z.number() }))
      .mutation(({ ctx, input }) => classSubjectSetupService.setStudentSubjects(ctx.scope, ctx.userId, input)),
    setStudentStream: staffProcedure("enrollment:update")
      .meta({ openapi: { method: "PUT", path: "/exam/results-v2/student-stream", tags: ["results"], summary: "A student's own stream (null follows the section)", protect: true } })
      .input(setStudentStreamInput)
      .output(z.object({ changed: z.number() }))
      .mutation(({ ctx, input }) => classSubjectSetupService.setStudentStream(ctx.scope, input)),

    // Publish freezes cards; publishing again with a reason is the re-issue.
    publish: staffProcedure("exam:publish")
      .meta({ openapi: { method: "POST", path: "/exam/results-v2/publish", tags: ["results"], summary: "Publish (or re-issue) one class's exam, term or final result", protect: true } })
      .input(publishResultInput)
      .output(publishResultOutputSchema)
      .mutation(({ ctx, input }) => resultsPublishService.publish(ctx.scope, ctx.userId, input)),
    correctMark: staffProcedure("marks:publish")
      .meta({ openapi: { method: "POST", path: "/exam/results-v2/correct", tags: ["results"], summary: "Correct a published mark (ledger first); re-issue sends the cards", protect: true } })
      .input(correctMarkInput)
      .output(z.object({ componentResultId: z.uuid() }))
      .mutation(({ ctx, input }) => resultsPublishService.correctMark(ctx.scope, ctx.userId, input)),
    lock: staffProcedure("exam:publish", { resolveOwner: resolveExamOwner })
      .meta({ openapi: { method: "POST", path: "/exam/results-v2/lock/{id}", tags: ["results"], summary: "Lock a published exam", protect: true } })
      .input(z.object({ id: z.uuid() }))
      .output(z.object({ status: z.literal("locked") }))
      .mutation(({ ctx, input }) => resultsPublishService.lock(ctx.scope, ctx.userId, input.id)),
    unlock: staffProcedure("exam:publish", { resolveOwner: resolveExamOwner })
      .meta({ openapi: { method: "POST", path: "/exam/results-v2/unlock/{id}", tags: ["results"], summary: "Unlock a locked exam, with a reason", protect: true } })
      .input(unlockExamInput)
      .output(z.object({ status: z.literal("published") }))
      .mutation(({ ctx, input }) => resultsPublishService.unlock(ctx.scope, ctx.userId, input.id, input.reason)),

    // Per-student notes on a result.
    saveRemarks: staffProcedure("marks:create")
      .meta({ openapi: { method: "PUT", path: "/exam/results-v2/remarks", tags: ["results"], summary: "Class teacher remarks for many students of one result", protect: true } })
      .input(saveResultRemarksInput)
      .output(z.object({ saved: z.number(), cleared: z.number() }))
      .mutation(({ ctx, input }) => resultNotesService.saveRemarks(ctx.scope, ctx.userId, input)),
    hold: staffProcedure("report_card:publish")
      .meta({ openapi: { method: "POST", path: "/exam/results-v2/hold", tags: ["results"], summary: "Withhold students' result from their families", protect: true } })
      .input(holdResultInput)
      .output(z.object({ held: z.number(), alreadyHeld: z.number() }))
      .mutation(({ ctx, input }) => resultNotesService.hold(ctx.scope, ctx.userId, input)),
    release: staffProcedure("report_card:publish")
      .meta({ openapi: { method: "POST", path: "/exam/results-v2/release", tags: ["results"], summary: "Release withheld results", protect: true } })
      .input(releaseResultInput)
      .output(z.object({ released: z.number() }))
      .mutation(({ ctx, input }) => resultNotesService.release(ctx.scope, ctx.userId, input)),
    setAdjustment: staffProcedure("marks:publish")
      .meta({ openapi: { method: "PUT", path: "/exam/results-v2/adjustment", tags: ["results"], summary: "Add or remove marks on one subject of a result, with a reason", protect: true } })
      .input(setAdjustmentInput)
      .output(z.object({ active: z.boolean() }))
      .mutation(({ ctx, input }) => resultNotesService.setAdjustment(ctx.scope, ctx.userId, input)),

    // "Term grades go with this exam".
    setCarriesTermGrades: staffProcedure("exam:update", { resolveOwner: resolveExamOwner })
      .meta({ openapi: { method: "PUT", path: "/exam/results-v2/term-grades/{id}", tags: ["results"], summary: "Whether this exam carries the term's grades", protect: true } })
      .input(z.object({ id: z.uuid(), on: z.boolean() }))
      .output(z.object({ created: z.number() }))
      .mutation(({ ctx, input }) => setCarriesTermGrades(ctx.scope, { examId: input.id, on: input.on })),

    passRules: router({
      list: staffProcedure("exam:read")
        .meta({ openapi: { method: "GET", path: "/exam/pass-rules", tags: ["results"], summary: "The school's named pass rules", protect: true } })
        .input(z.object({}))
        .output(z.array(passRuleOutputSchema))
        .query(({ ctx }) => resultSetupService.listPassRules(ctx.scope)),
      save: staffProcedure("exam:update")
        .meta({ openapi: { method: "PUT", path: "/exam/pass-rules", tags: ["results"], summary: "Create or edit a named pass rule", protect: true } })
        .input(savePassRuleInput)
        .output(passRuleOutputSchema)
        .mutation(({ ctx, input }) => resultSetupService.savePassRule(ctx.scope, ctx.userId, input)),
      deactivate: staffProcedure("exam:update")
        .meta({ openapi: { method: "POST", path: "/exam/pass-rules/{id}/deactivate", tags: ["results"], summary: "Retire a pass rule", protect: true } })
        .input(z.object({ id: z.uuid() }))
        .output(z.object({ id: z.uuid() }))
        .mutation(({ ctx, input }) => resultSetupService.deactivatePassRule(ctx.scope, input.id)),
      applyPreset: staffProcedure("exam:update")
        .meta({ openapi: { method: "POST", path: "/exam/pass-rules/preset", tags: ["results"], summary: "Add a ready-made pass rule", protect: true } })
        .input(z.object({ preset: passRulePresetSchema }))
        .output(passRuleOutputSchema)
        .mutation(({ ctx, input }) => resultSetupService.applyPassRulePreset(ctx.scope, ctx.userId, input.preset)),
    }),
  }),

  subjectTypes: router({
    list: staffListProcedure("exam:read")
      .meta({ openapi: { method: "GET", path: "/exam/subject-types", tags: ["exams"], summary: "List the school's subject types", protect: true } })
      .output(z.array(subjectTypeSelectSchema.extend({ hasAssessmentData: z.boolean() })))
      .query(({ ctx }) => examConfigService.listSubjectTypes(ctx.scopes)),

    byId: staffProcedure("exam:read", { resolveOwner: resolveSubjectTypeOwner, gate: "overlap" })
      .meta({ openapi: { method: "GET", path: "/exam/subject-types/{id}", tags: ["exams"], summary: "One subject type", protect: true } })
      .input(z.object({ id: z.uuid() }))
      .output(subjectTypeSelectSchema.nullable())
      .query(({ ctx, input }) => examConfigService.getSubjectTypeById(ctx.scope, input.id)),

    create: staffProcedure("exam:create")
      .meta({ openapi: { method: "POST", path: "/exam/subject-types", tags: ["exams"], summary: "Create a subject type", protect: true } })
      .input(z.object({ data: createSubjectTypeSchema }))
      .output(subjectTypeSelectSchema.nullable())
      .mutation(({ ctx, input }) => examConfigService.createSubjectType(ctx.scope, input.data)),

    update: staffProcedure("exam:update", { resolveOwner: resolveSubjectTypeOwner })
      .meta({ openapi: { method: "PATCH", path: "/exam/subject-types/{id}", tags: ["exams"], summary: "Edit a subject type", protect: true } })
      .input(z.object({ id: z.uuid(), data: updateSubjectTypeSchema }))
      .output(subjectTypeSelectSchema.nullable())
      .mutation(({ ctx, input }) => examConfigService.updateSubjectType(ctx.scope, input.id, input.data)),

    deactivate: staffProcedure("exam:update", { resolveOwner: resolveSubjectTypeOwner })
      .meta({ openapi: { method: "DELETE", path: "/exam/subject-types/{id}", tags: ["exams"], summary: "Deactivate a subject type", protect: true } })
      .input(z.object({ id: z.uuid() }))
      .output(subjectTypeSelectSchema.nullable())
      .mutation(({ ctx, input }) => examConfigService.deactivateSubjectType(ctx.scope, input.id)),

    makeDefault: staffProcedure("exam:update", { resolveOwner: resolveSubjectTypeOwner })
      .meta({ openapi: { method: "POST", path: "/exam/subject-types/{id}/make-default", tags: ["exams"], summary: "Make this type the school default", protect: true } })
      .input(z.object({ id: z.uuid() }))
      .output(subjectTypeSelectSchema.nullable())
      .mutation(({ ctx, input }) => examConfigService.makeDefaultSubjectType(ctx.scope, input.id)),

    applyPreset: staffProcedure("exam:create")
      .meta({ openapi: { method: "POST", path: "/exam/subject-types/apply-preset", tags: ["exams"], summary: "Seed the standard subject types", protect: true } })
      .output(z.array(subjectTypeSelectSchema))
      .mutation(({ ctx }) => examConfigService.applyCbsePreset(ctx.scope, ctx.userId)),
  }),

  gradingScales: router({
    list: staffListProcedure("exam:read")
      .meta({ openapi: { method: "GET", path: "/exam/grading-scales", tags: ["exams"], summary: "List grading scales with bands", protect: true } })
      .output(z.array(gradingScaleSelectSchema.extend({ bands: z.array(gradingScaleBandSelectSchema) })))
      .query(({ ctx }) => examConfigService.listGradingScales(ctx.scopes)),

    create: staffProcedure("exam:create")
      .meta({ openapi: { method: "POST", path: "/exam/grading-scales", tags: ["exams"], summary: "Create a grading scale with its bands", protect: true } })
      .input(createGradingScaleSchema)
      .output(gradingScaleSelectSchema.extend({ bands: z.array(gradingScaleBandSelectSchema) }).nullable())
      .mutation(({ ctx, input }) => examConfigService.createGradingScale(ctx.scope, input)),

    update: staffProcedure("exam:update", { resolveOwner: resolveGradingScaleOwner })
      .meta({ openapi: { method: "PATCH", path: "/exam/grading-scales/{id}", tags: ["exams"], summary: "Rename or deactivate a grading scale", protect: true } })
      .input(z.object({ id: z.uuid(), data: z.object({ name: z.string().min(1).max(100).optional(), description: z.string().max(255).optional(), isActive: z.boolean().optional() }) }))
      .output(gradingScaleSelectSchema.nullable())
      .mutation(({ ctx, input }) => examConfigService.updateGradingScale(ctx.scope, input.id, input.data)),

    replaceBands: staffProcedure("exam:update", { resolveOwner: resolveGradingScaleOwner })
      .meta({ openapi: { method: "PUT", path: "/exam/grading-scales/{id}/bands", tags: ["exams"], summary: "Replace all bands of an unlocked scale", protect: true } })
      .input(z.object({ id: z.uuid(), bands: createGradingScaleSchema.shape.bands }))
      .output(gradingScaleSelectSchema.extend({ bands: z.array(gradingScaleBandSelectSchema) }).nullable())
      .mutation(({ ctx, input }) =>
        examConfigService.replaceGradingScaleBands(ctx.scope, input.id, { bands: input.bands }),
      ),

    makeDefault: staffProcedure("exam:update", { resolveOwner: resolveGradingScaleOwner })
      .meta({ openapi: { method: "POST", path: "/exam/grading-scales/{id}/make-default", tags: ["exams"], summary: "Make this scale the school default", protect: true } })
      .input(z.object({ id: z.uuid() }))
      .output(gradingScaleSelectSchema.extend({ bands: z.array(gradingScaleBandSelectSchema) }).nullable())
      .mutation(({ ctx, input }) => examConfigService.makeDefaultGradingScale(ctx.scope, input.id)),
  }),

  passCriteria: router({
    list: staffListProcedure("exam:read")
      .meta({ openapi: { method: "GET", path: "/exam/pass-criteria", tags: ["exams"], summary: "One year's pass criteria", protect: true } })
      .input(z.object({ academicYearId: z.uuid() }))
      .output(z.array(passCriteriaSelectSchema))
      .query(({ ctx, input }) => examConfigService.listPassCriteria(ctx.scopes, input.academicYearId)),

    create: staffProcedure("exam:create")
      .meta({ openapi: { method: "POST", path: "/exam/pass-criteria/{academicYearId}", tags: ["exams"], summary: "Create the default or a class override", protect: true } })
      .input(z.object({ academicYearId: z.uuid(), data: createPassCriteriaSchema }))
      .output(passCriteriaSelectSchema.nullable())
      .mutation(({ ctx, input }) =>
        examConfigService.createPassCriteria(ctx.scope, input.academicYearId, input.data),
      ),

    update: staffProcedure("exam:update", { resolveOwner: resolvePassCriteriaOwner })
      .meta({ openapi: { method: "PATCH", path: "/exam/pass-criteria/{id}", tags: ["exams"], summary: "Edit pass criteria", protect: true } })
      .input(z.object({ id: z.uuid(), data: updatePassCriteriaSchema }))
      .output(passCriteriaSelectSchema.nullable())
      .mutation(({ ctx, input }) => examConfigService.updatePassCriteria(ctx.scope, input.id, input.data)),
  }),

  /** ADR-078: school defaults for new exams (the checking switch). */
  defaults: router({
    get: staffProcedure("exam:read")
      .output(z.object({ checkMarksDefault: z.boolean() }))
      .query(({ ctx }) => examConfigService.examDefaults(ctx.scope)),
    setCheckMarks: staffProcedure("exam:create")
      .input(z.object({ enabled: z.boolean() }))
      .output(z.object({ checkMarksDefault: z.boolean() }))
      .mutation(({ ctx, input }) => examConfigService.setCheckMarksDefault(ctx.scope, input.enabled)),
  }),

  exam: router({
    list: staffListProcedure("exam:read")
      .meta({ openapi: { method: "GET", path: "/exams", tags: ["exams"], summary: "List exams", protect: true } })
      .input(z.object({ academicYearId: z.uuid().optional() }))
      .output(
        z.array(
          examSelectSchema.extend({
            termName: z.string(),
            scheduledClasses: z.number().int(),
            scheduledClassIds: z.array(z.uuid()),
            paperCount: z.number().int(),
            firstDate: z.string().nullable(),
            lastDate: z.string().nullable(),
            publishedClasses: z.number().int(),
          }),
        ),
      )
      .query(({ ctx, input }) => examConfigService.listExams(ctx.scopes, input.academicYearId)),

    byId: staffProcedure("exam:read", { resolveOwner: resolveExamOwner, gate: "overlap" })
      .meta({ openapi: { method: "GET", path: "/exams/{id}", tags: ["exams"], summary: "One exam with schedules and components", protect: true } })
      .input(z.object({ id: z.uuid() }))
      .output(
        z.object({
          exam: examSelectSchema,
          termName: z.string().nullable(),
          schedules: z.array(
            examScheduleSelectSchema.extend({ components: z.array(examComponentSelectSchema) }),
          ),
        }).nullable(),
      )
      .query(({ ctx, input }) => examConfigService.getExamById(ctx.scope, input.id)),

    // Counts per paper per section for the whole exam, in one read. Teacher
    // names ride along only for callers who may read staffing.
    progress: staffProcedure("exam:read", { resolveOwner: resolveExamOwner, gate: "overlap" })
      .meta({ openapi: { method: "GET", path: "/exams/{id}/progress", tags: ["exams"], summary: "Marks progress per paper per section", protect: true } })
      .input(z.object({ id: z.uuid() }))
      .output(examProgressOutputSchema.nullable())
      .query(({ ctx, input }) =>
        examMarksService.progress(ctx.scope, input.id, ctx.can("teacher_assignment:read")),
      ),

    create: staffProcedure("exam:create")
      .meta({ openapi: { method: "POST", path: "/exams", tags: ["exams"], summary: "Create an exam", protect: true } })
      .input(z.object({ data: createExamSchema }))
      .output(examSelectSchema.nullable())
      .mutation(({ ctx, input }) => examConfigService.createExam(ctx.scope, input.data)),

    update: staffProcedure("exam:update", { resolveOwner: resolveExamOwner })
      .meta({ openapi: { method: "PATCH", path: "/exams/{id}", tags: ["exams"], summary: "Edit an exam", protect: true } })
      .input(z.object({ id: z.uuid(), data: updateExamSchema }))
      .output(examSelectSchema.nullable())
      .mutation(({ ctx, input }) => examConfigService.updateExam(ctx.scope, input.id, input.data)),

    transition: staffProcedure("exam:update", { resolveOwner: resolveExamOwner })
      .meta({ openapi: { method: "POST", path: "/exams/{id}/transition", tags: ["exams"], summary: "Move the exam through its lifecycle", protect: true } })
      .input(examTransitionInput)
      .output(examSelectSchema.nullable())
      .mutation(({ ctx, input }) => examConfigService.transition(ctx.scope, input)),
  }),

  schedules: router({
    list: staffListProcedure("exam:read")
      .meta({ openapi: { method: "GET", path: "/exams/{examId}/schedules", tags: ["exams"], summary: "One exam's schedules", protect: true } })
      .input(z.object({ examId: z.uuid() }))
      .output(z.array(examScheduleSelectSchema))
      .query(({ ctx, input }) => examConfigService.listSchedules(ctx.scopes, input.examId)),

    save: staffProcedure("exam:update", { resolveOwner: resolveExamOwner })
      .meta({ openapi: { method: "PUT", path: "/exams/{id}/schedules", tags: ["exams"], summary: "Replace a class's schedules", protect: true } })
      .input(saveExamSchedulesInput)
      .output(z.array(examScheduleSelectSchema).nullable())
      .mutation(({ ctx, input }) => examConfigService.saveSchedules(ctx.scope, input)),
  }),

  components: router({
    list: staffProcedure("exam:read", { resolveOwner: resolveScheduleOwner, gate: "overlap" })
      .meta({ openapi: { method: "GET", path: "/exam/schedules/{id}/components", tags: ["exams"], summary: "One schedule's components", protect: true } })
      .input(z.object({ id: z.uuid() }))
      .output(z.array(examComponentSelectSchema))
      .query(({ ctx, input }) => examConfigService.listComponents([ctx.scope], input.id)),

    save: staffProcedure("exam:update", { resolveOwner: resolveScheduleOwner })
      .meta({ openapi: { method: "PUT", path: "/exam/schedules/{id}/components", tags: ["exams"], summary: "Replace a schedule's components", protect: true } })
      .input(saveExamComponentsInput)
      .output(z.array(examComponentSelectSchema).nullable())
      .mutation(({ ctx, input }) => examConfigService.saveComponents(ctx.scope, input)),
  }),

  eligibility: router({
    list: staffListProcedure("exam:read")
      .meta({ openapi: { method: "GET", path: "/exams/{examId}/eligibility", tags: ["exams"], summary: "The exam's advisory eligibility list", protect: true } })
      .input(z.object({ examId: z.uuid() }))
      .output(z.array(examEligibilitySelectSchema))
      .query(({ ctx, input }) => examMarksService.listEligibility(ctx.scopes, input.examId)),

    recompute: staffProcedure("exam:update", { resolveOwner: resolveExamOwner })
      .meta({ openapi: { method: "POST", path: "/exams/{id}/eligibility/recompute", tags: ["exams"], summary: "Recompute eligibility for the cohort", protect: true } })
      .input(z.object({ id: z.uuid() }))
      .output(z.array(z.object({ studentId: z.uuid(), isEligible: z.boolean() })).nullable())
      .mutation(({ ctx, input }) => examMarksService.recomputeEligibility(ctx.scope, input.id)),

    // No resolveOwner: the input names (examId, studentId), not one row id,
    // and reshaping it would break the dialog's payload. The service binds
    // the student to the exam's own cohort in its school — a foreign pair
    // is a miss, never an override.
    override: staffProcedure("exam:update")
      .meta({ openapi: { method: "POST", path: "/exams/eligibility/override", tags: ["exams"], summary: "Allow a below-bar student, with a reason", protect: true } })
      .input(overrideEligibilityInput)
      .output(examEligibilitySelectSchema.nullable())
      .mutation(({ ctx, input }) => examMarksService.overrideEligibility(ctx.scope, ctx.userId, input)),

    readiness: staffProcedure("exam:read", { resolveOwner: resolveExamOwner, gate: "overlap" })
      .meta({ openapi: { method: "GET", path: "/exams/{id}/readiness/{classId}", tags: ["exams"], summary: "The publish-readiness panel for one class", protect: true } })
      .input(z.object({ id: z.uuid(), classId: z.uuid() }))
      .output(
        z.object({
          expectedEntries: z.number().int(),
          enteredEntries: z.number().int(),
          verifiedEntries: z.number().int(),
          staleCompute: z.boolean(),
          belowBar: z.array(
            z.object({
              studentId: z.uuid(),
              attendancePercentage: z.string(),
              minRequiredPct: z.string(),
              isOverridden: z.boolean(),
            }),
          ),
        }).nullable(),
      )
      .query(({ ctx, input }) => examMarksService.readiness(ctx.scope, input.id, input.classId)),
  }),

  marks: router({
    entry: staffProcedure("marks:read", { resolveOwner: resolveScheduleOwner, gate: "overlap" })
      .meta({ openapi: { method: "GET", path: "/exam/marks/entry/{id}", tags: ["marks"], summary: "The marks entry grid for one paper (id = schedule id)", protect: true } })
      .input(z.object({ examId: z.uuid(), id: z.uuid(), sectionId: z.uuid().optional() }))
      .output(entryGridOutputSchema)
      .query(async ({ ctx, input }) => {
        const grid = await examMarksService.entryGrid(
          ctx.scope,
          input.examId,
          input.id,
        );
        if (!grid) return null;
        // ADR-029 (amended): the same verdict the save's gate will reach,
        // computed up front so the UI never shows editable cells a save
        // would refuse. The advisory sectionId only feeds this — the roster
        // follows the paper's scope (BUG-9).
        if (!input.sectionId) {
          return { ...grid, canEnter: null, canEnterReason: null };
        }
        const sectionNode = await loadScopeNode(
          input.sectionId,
          ctx.organizationId,
        );
        if (!sectionNode) {
          return { ...grid, canEnter: null, canEnterReason: null };
        }
        const verdict = await evaluateSubjectGate({
          authCache: ctx.authCache,
          organizationId: ctx.organizationId,
          userId: ctx.userId,
          sectionNode,
          sectionId: input.sectionId,
          subjectId: grid.subjectId,
          permission: "marks:create",
        });
        return {
          ...grid,
          canEnter: verdict === "pass",
          canEnterReason:
            verdict === "pass"
              ? null
              : verdict === "no-permission"
                ? ("no-permission" as const)
                : ("not-assigned" as const),
        };
      }),

    studentEntries: staffProcedure("marks:read", { resolveOwner: resolveExamOwner, gate: "overlap" })
      .meta({ openapi: { method: "GET", path: "/exams/{id}/students/{studentId}/entries", tags: ["marks"], summary: "One student's component entries (id = exam id)", protect: true } })
      .input(z.object({ id: z.uuid(), studentId: z.uuid() }))
      .output(studentEntriesOutputSchema)
      .query(({ ctx, input }) =>
        examMarksService.listStudentEntries(ctx.scope, input.id, input.studentId),
      ),

    // ADR-079: the cells typed in the last moment, one call, a fixed number of queries.
    saveBatch: staffProcedure("marks:create", { subjectGate: true })
      .meta({ openapi: { method: "PUT", path: "/exam/marks/batch", tags: ["marks"], summary: "Save several marks cells of one paper and section", protect: true } })
      .input(saveMarksBatchInput)
      .output(saveMarksBatchOutputSchema)
      .mutation(({ ctx, input }) => marksBatchService.saveBatch(ctx.scope, ctx.userId, input)),

    save: staffProcedure("marks:create", { subjectGate: true })
      .meta({ openapi: { method: "PUT", path: "/exam/marks", tags: ["marks"], summary: "Autosave one marks cell", protect: true } })
      .input(
        saveComponentResultInput.extend({
          sectionId: z.uuid(),
          subjectId: z.uuid(),
        }),
      )
      .output(
        z.object({
          id: z.uuid(),
          resultStatus: z.string(),
          marksObtained: z.string().nullable(),
          gradeObtained: z.string().nullable(),
          isAbsent: z.boolean(),
          isExempted: z.boolean(),
          updatedAt: z.date(),
        }).nullable(),
      )
      .mutation(({ ctx, input }) =>
        examMarksService.saveComponentResult(ctx.scope, ctx.userId, input),
      ),

    // No resolveOwner by design: the batch carries result ids, not one row,
    // and the verifiers hold no teaching assignment for a subjectGate fact.
    // Containment is the service's (single-paper batch, same-school rows,
    // stated subject/section, enrolled students) — a foreign batch is
    // refused or misses, never verified. Unverify shares the permission
    // and the binding: reviewers own both directions of the review.
    unverify: staffProcedure("marks:verify")
      .meta({ openapi: { method: "POST", path: "/exam/marks/unverify", tags: ["marks"], summary: "Reopen verified entries for correction", protect: true } })
      .input(verifyComponentResultsInput)
      .output(z.array(componentResultSelectSchema))
      .mutation(({ ctx, input }) =>
        examMarksService.unverifyComponentResults(ctx.scope, ctx.userId, input),
      ),

    verify: staffProcedure("marks:verify")
      .meta({ openapi: { method: "POST", path: "/exam/marks/verify", tags: ["marks"], summary: "Verify a batch of entries", protect: true } })
      .input(verifyComponentResultsInput)
      .output(z.array(componentResultSelectSchema))
      .mutation(({ ctx, input }) =>
        examMarksService.verifyComponentResults(ctx.scope, ctx.userId, input),
      ),
  }),

  results: router({
    table: staffProcedure("exam:read", { resolveOwner: resolveExamOwner, gate: "overlap" })
      .meta({ openapi: { method: "GET", path: "/exams/{id}/results/{classId}", tags: ["results"], summary: "One class's results table (id = exam id)", protect: true } })
      .input(z.object({ id: z.uuid(), classId: z.uuid() }))
      .output(classResultsOutputSchema)
      .query(({ ctx, input }) =>
        examResultsService.classResults(ctx.scope, input.id, input.classId),
      ),

    compute: staffProcedure("exam:update", { resolveOwner: resolveExamOwner })
      .meta({ openapi: { method: "POST", path: "/exams/{id}/results/compute", tags: ["results"], summary: "Compute one class's results", protect: true } })
      .input(z.object({ id: z.uuid(), classId: z.uuid() }))
      .output(z.array(z.object({ studentId: z.uuid() })).nullable())
      .mutation(({ ctx, input }) =>
        examResultsService.computeClassResults(ctx.scope, input.id, input.classId),
      ),

    // Permissive list procedure: the student's enrollment that year carries the
    // scope (school, class, section) inside the service, so a section teacher reads
    // only their own children and anything else is null, never a 403.
    studentLatest: staffListProcedure("exam:read")
      .meta({ openapi: { method: "GET", path: "/exam/results/students/{studentId}/latest", tags: ["results"], summary: "One student's latest published term result", protect: true } })
      .input(studentLatestResultInput)
      .output(studentLatestResultSchema)
      .query(({ ctx, input }) => examResultsService.studentLatest(ctx.scopes, input)),

    // No resolveOwner: a term/year is not a scope node and the builder only
    // reads input.id. Tenancy lives in the services (both filter term/year
    // rows by the caller's school), so a foreign id computes nothing and
    // returns empty — never another branch's rows.
    computeTermRanks: staffProcedure("exam:update")
      .meta({ openapi: { method: "POST", path: "/exam/terms/{termId}/ranks", tags: ["results"], summary: "Compute one term's ranks", protect: true } })
      .input(z.object({ termId: z.uuid() }))
      .output(z.object({ updated: z.number().int() }))
      .mutation(({ ctx, input }) => examResultsService.computeTermRanks(ctx.scope, input.termId)),
  }),

  // THE ANNUAL RESULT (ADR-053). Class-scoped: the year, the class and the
  // caller's school are checked in the service (a term/year/class is not a
  // scope node, the same stance as computeTermRanks). Publishing is the
  // school-level act `exam:publish`; the policy is configuration
  // (`exam:create`), generating is a compute (`exam:update`).
  annual: router({
    policies: router({
      list: staffListProcedure("exam:read")
        .meta({ openapi: { method: "GET", path: "/exam/annual/policies", tags: ["annual"], summary: "One year's annual result policies", protect: true } })
        .input(listAnnualPoliciesInput)
        .output(z.array(annualPolicyOutputSchema))
        .query(({ ctx, input }) => examAnnualService.listPolicies(ctx.scopes, input.academicYearId)),

      save: staffProcedure("exam:create")
        .meta({ openapi: { method: "PUT", path: "/exam/annual/policies", tags: ["annual"], summary: "Create or edit an annual result policy", protect: true } })
        .input(saveAnnualPolicyInput)
        .output(annualPolicyOutputSchema)
        .mutation(({ ctx, input }) => examAnnualService.savePolicy(ctx.scope, ctx.userId, input)),

      delete: staffProcedure("exam:update")
        .meta({ openapi: { method: "DELETE", path: "/exam/annual/policies/{id}", tags: ["annual"], summary: "Delete an unused annual result policy", protect: true } })
        .input(deleteAnnualPolicyInput)
        .output(z.object({ deleted: z.boolean() }))
        .mutation(async ({ ctx, input }) => ({
          deleted: await examAnnualService.deletePolicy(ctx.scope, input.id),
        })),
    }),

    overview: staffListProcedure("exam:read")
      .meta({ openapi: { method: "GET", path: "/exam/annual/overview", tags: ["annual"], summary: "Which classes have a generated year", protect: true } })
      .input(annualOverviewInput)
      .output(annualOverviewOutputSchema)
      .query(({ ctx, input }) => examAnnualService.overview(ctx.scopes, input.academicYearId)),

    readiness: staffProcedure("exam:read")
      .meta({ openapi: { method: "GET", path: "/exam/annual/readiness", tags: ["annual"], summary: "Can this class's year be generated and published?", protect: true } })
      .input(annualClassInput)
      .output(annualReadinessOutputSchema.nullable())
      .query(({ ctx, input }) =>
        examAnnualService.readiness(ctx.scope, input.academicYearId, input.classId),
      ),

    generate: staffProcedure("exam:update")
      .meta({ openapi: { method: "POST", path: "/exam/annual/generate", tags: ["annual"], summary: "Generate one class's annual results (a draft)", protect: true } })
      .input(annualClassInput)
      .output(annualGenerateOutputSchema.nullable())
      .mutation(({ ctx, input }) =>
        examAnnualService.generate(ctx.scope, input.academicYearId, input.classId),
      ),

    table: staffProcedure("exam:read")
      .meta({ openapi: { method: "GET", path: "/exam/annual/table", tags: ["annual"], summary: "One class's annual results", protect: true } })
      .input(annualClassInput)
      .output(annualTableOutputSchema.nullable())
      .query(({ ctx, input }) =>
        examAnnualService.table(ctx.scope, input.academicYearId, input.classId),
      ),

    card: staffProcedure("report_card:read")
      .meta({ openapi: { method: "GET", path: "/exam/annual/card", tags: ["annual"], summary: "One student's annual card (draft preview or published)", protect: true } })
      .input(annualStudentInput)
      .output(annualCardOutputSchema)
      .query(({ ctx, input }) =>
        examAnnualService.card(ctx.scope, input.academicYearId, input.classId, input.studentId),
      ),

    publishClass: staffProcedure("exam:publish")
      .meta({ openapi: { method: "POST", path: "/exam/annual/publish", tags: ["annual"], summary: "Publish one class's annual cards", protect: true } })
      .input(annualClassInput)
      .output(annualPublishOutputSchema.nullable())
      .mutation(({ ctx, input }) =>
        examAnnualService.publishClass(ctx.scope, ctx.userId, input.academicYearId, input.classId),
      ),
  }),

  publication: router({
    list: staffProcedure("exam:read", { resolveOwner: resolveExamOwner, gate: "overlap" })
      .meta({ openapi: { method: "GET", path: "/exams/{id}/publications", tags: ["publication"], summary: "The exam's per-class publication records (id = exam id)", protect: true } })
      .input(z.object({ id: z.uuid() }))
      .output(z.array(publicationRowSchema).nullable())
      .query(({ ctx, input }) => examResultsService.listPublications(ctx.scope, input.id)),

    publishClass: staffProcedure("exam:publish", { resolveOwner: resolveExamOwner })
      .meta({ openapi: { method: "POST", path: "/exams/{id}/publish-class", tags: ["publication"], summary: "Publish one class's results", protect: true } })
      .input(publishClassInput)
      .output(z.object({ examId: z.uuid(), classId: z.uuid(), published: z.boolean() }).nullable())
      .mutation(({ ctx, input }) =>
        examResultsService.publishClass(ctx.scope, ctx.userId, input.id, input.classId),
      ),

    publishExam: staffProcedure("exam:publish", { resolveOwner: resolveExamOwner })
      .meta({ openapi: { method: "POST", path: "/exams/{id}/publish", tags: ["publication"], summary: "Publish every class of the exam", protect: true } })
      .input(publishExamInput)
      .output(
        z.object({
          publishedClasses: z.number().int(),
          failedClassIds: z.array(z.uuid()),
          // The worded refusal each failed class returned, so the operator
          // can fix readiness without reopening every readiness panel.
          failedClasses: z.array(z.object({ classId: z.uuid(), reason: z.string() })),
        }),
      )
      .mutation(({ ctx, input }) => examResultsService.publishExam(ctx.scope, ctx.userId, input.id)),

    openRevisionWindow: staffProcedure("marks:publish", { resolveOwner: resolveExamOwner })
      .meta({ openapi: { method: "POST", path: "/exams/{id}/revision-window/open", tags: ["publication"], summary: "Open a correction window for one class", protect: true } })
      .input(revisionWindowInput)
      .output(examClassPublicationSelectSchema.nullable())
      .mutation(({ ctx, input }) =>
        examResultsService.openRevisionWindow(ctx.scope, ctx.userId, input.id, input.classId),
      ),

    closeRevisionWindow: staffProcedure("marks:publish", { resolveOwner: resolveExamOwner })
      .meta({ openapi: { method: "POST", path: "/exams/{id}/revision-window/close", tags: ["publication"], summary: "Close the window: recompute and re-issue affected cards", protect: true } })
      .input(revisionWindowInput)
      .output(z.object({ reIssued: z.number().int() }).nullable())
      .mutation(({ ctx, input }) =>
        examResultsService.closeRevisionWindow(ctx.scope, ctx.userId, input.id, input.classId),
      ),

    /** ADR-078: corrections waiting in a class's open window. */
    pendingRevisions: staffProcedure("exam:read", { resolveOwner: resolveExamOwner, gate: "overlap" })
      .meta({ openapi: { method: "GET", path: "/exams/{id}/revision-window/{classId}/changes", tags: ["publication"], summary: "Corrections waiting in a class's open correction window", protect: true } })
      .input(z.object({ id: z.uuid(), classId: z.uuid() }))
      .output(
        z.array(
          z.object({
            id: z.uuid(),
            componentResultId: z.uuid(),
            studentId: z.uuid(),
            firstName: z.string(),
            lastName: z.string(),
            subjectName: z.string(),
            componentName: z.string(),
            previousMarks: z.string().nullable(),
            revisedMarks: z.string().nullable(),
            previousGrade: z.string().nullable(),
            revisedGrade: z.string().nullable(),
            previousStatus: z.string(),
            revisionType: z.string(),
            reason: z.string(),
            byName: z.string().nullable(),
            revisedAt: z.date(),
          }),
        ),
      )
      .query(({ ctx, input }) => examResultsService.pendingRevisions(ctx.scope, input.id, input.classId)),

    applyRevision: staffProcedure("marks:publish", { resolveOwner: resolveComponentResultOwner })
      .meta({ openapi: { method: "POST", path: "/exam/marks/revisions", tags: ["publication"], summary: "Apply a post-publication correction (ledger first)", protect: true } })
      .input(submitRevisionInput)
      .output(z.object({ componentResultId: z.uuid(), applied: z.boolean() }).nullable())
      .mutation(({ ctx, input }) =>
        examResultsService.applyRevision(ctx.scope, ctx.userId, input),
      ),
  }),

  // Admit cards (ADR-077): addressed at the class or the section, so a class
  // teacher prints their own section. Fee amounts follow the caller's fee grants.
  admitCards: router({
    list: staffProcedure("exam:read")
      .meta({ openapi: { method: "GET", path: "/exams/{examId}/admit-cards", tags: ["exams"], summary: "Students of one class or section for admit cards, with dues as of a day", protect: true } })
      .input(admitCardListInput.extend({ schoolId: z.uuid(), classId: z.uuid(), sectionId: z.uuid().optional() }))
      .output(admitCardListSchema)
      .query(({ ctx, input }) =>
        admitCardService.list(ctx.scope, { examId: input.examId, duesAsOf: input.duesAsOf }, admitFees(ctx.can)),
      ),

    studentDues: staffProcedure("fee_report:read", { resolveOwner: resolveStudentOwner, gate: "overlap" })
      .meta({ openapi: { method: "GET", path: "/exam/students/{id}/admit-dues", tags: ["exams"], summary: "One student's dues by line as of a day", protect: true } })
      .input(admitStudentDuesInput)
      .output(admitStudentDuesSchema)
      .query(({ ctx, input }) => admitCardService.studentDues(ctx.scope, input)),

    // A mutation only for the transport: a ticked list of 500 ids does not fit a
    // GET line. Printing writes nothing.
    document: staffProcedure("exam:read")
      .input(admitCardDocumentInput.extend({ schoolId: z.uuid(), classId: z.uuid(), sectionId: z.uuid().optional() }))
      .output(admitCardDocumentSchema)
      .mutation(({ ctx, input }) => admitCardService.document(ctx.scope, input, admitFees(ctx.can))),
  }),

  cards: router({
    // B6 like student.byId: a student is not a scope node, so the owning
    // branch comes from the resolver and the gate asks overlap (ADR-028).
    // A cross-tenant id and a nonexistent one are the same NOT_FOUND.
    versions: staffProcedure("report_card:read", {
      resolveOwner: resolveStudentOwner,
      gate: "overlap",
    })
      .meta({ openapi: { method: "GET", path: "/exam/students/{id}/cards", tags: ["publication"], summary: "A student's report card versions", protect: true } })
      .input(
        z.object({
          id: z.uuid(),
          // Version numbers run per card kind (term vs annual — the annual's
          // termId is null), so an unfiltered read interleaves two histories
          // under one ordering. Pass a kind to diff within one.
          kind: z.enum(["term", "annual"]).optional(),
        }),
      )
      .output(z.array(publishedReportCardSelectSchema))
      .query(({ ctx, input }) =>
        examResultsService.listCardVersions(ctx.scope, input.id, input.kind),
      ),

    classSet: staffProcedure("report_card:read", { resolveOwner: resolveExamOwner, gate: "overlap" })
      .meta({ openapi: { method: "GET", path: "/exams/{id}/cards/{classId}", tags: ["publication"], summary: "The class's current cards for the exam's term (id = exam id)", protect: true } })
      .input(z.object({ id: z.uuid(), classId: z.uuid() }))
      .output(classSetOutputSchema)
      .query(({ ctx, input }) =>
        examResultsService.listClassCards(ctx.scope, input.id, input.classId),
      ),
  }),

  // The term_grade pipeline: areas and graded subjects that never sit a
  // paper. Entry is a subject-content write, so it rides the same gate
  // pair as the marks grid (ADR-029/029a) — the input carries sectionId +
  // subjectId for the fact check; the service verifies the mapping's type
  // really is term_grade.
  termGrades: router({
    list: staffListProcedure("exam:read")
      .meta({ openapi: { method: "GET", path: "/exam/term-grades", tags: ["exams"], summary: "One term's term-grade entries", protect: true } })
      .input(z.object({ termId: z.uuid() }))
      .output(z.array(termAssessmentSelectSchema))
      .query(({ ctx, input }) => examMarksService.listTermAssessments(ctx.scopes, input.termId)),

    save: staffProcedure("marks:create", { subjectGate: true })
      .meta({ openapi: { method: "PUT", path: "/exam/term-grades", tags: ["exams"], summary: "Save one student's term grade for one subject", protect: true } })
      .input(saveTermAssessmentInput)
      .output(termAssessmentSelectSchema.nullable())
      .mutation(({ ctx, input }) =>
        examMarksService.saveTermAssessment(ctx.scope, ctx.userId, input),
      ),
  }),
});

/**
 * THE PORTAL DOOR — `portalExam.results.*`. studentProcedure (ownership
 * only, no can()); the queries touch `published_report_cards` and NOTHING
 * else (hard rule 8). No live marks, no drafts, nothing unpublished.
 */
export const portalExamRouter = router({
  // The family date sheet (ADR-062): exams from scheduled onward, the
  // child's own papers, never marks (those come only as published cards).
  schedule: router({
    list: studentProcedure
      .meta({ openapi: { method: "GET", path: "/portal/exam/schedule", tags: ["portal"], summary: "The child's exams for the session", protect: true } })
      .input(portalChildInputSchema)
      .output(portalExamListSchema)
      .query(({ ctx, input }) => portalExamScheduleService.list(ctx.studentIds, input)),

    detail: studentProcedure
      .meta({ openapi: { method: "GET", path: "/portal/exam/schedule/{examId}", tags: ["portal"], summary: "The child's date sheet for one exam", protect: true } })
      .input(portalExamDetailInputSchema)
      .output(portalExamDetailSchema)
      .query(({ ctx, input }) => portalExamScheduleService.detail(ctx.studentIds, input)),
  }),

  results: router({
    list: studentProcedure
      .meta({ openapi: { method: "GET", path: "/portal/exam/results", tags: ["portal"], summary: "The family's current report cards", protect: true } })
      .input(z.object({ academicYearId: z.uuid().optional() }))
      .output(z.array(publishedReportCardSelectSchema))
      .query(({ ctx, input }) =>
        examResultsService.listOwnedCards(ctx.studentIds, input.academicYearId),
      ),

    card: studentProcedure
      .meta({ openapi: { method: "GET", path: "/portal/exam/results/{cardId}", tags: ["portal"], summary: "One published report card", protect: true } })
      .input(z.object({ cardId: z.uuid() }))
      .output(publishedReportCardSelectSchema.nullable())
      .query(({ ctx, input }) => examResultsService.getOwnedCard(ctx.studentIds, input.cardId)),
  }),
});
