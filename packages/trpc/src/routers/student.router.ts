import {
  admissionSlipDocumentInput,
  admissionSlipDocumentSchema,
  admissionSlipListInput,
  admissionSlipListSchema,
  admissionSlipSummaryInput,
  admissionSlipSummarySchema,
  admissionNumberSettingsOutput,
  admissionNumberSettingsSchema,
  admitStudentInput,
  admitStudentOutput,
  createStudentSchema,
  nextAdmissionNumberOutput,
  parentContactSchema,
  parentContactsInput,
  possibleDuplicatesInput,
  possibleDuplicatesOutput,
  studentRosterInput,
  studentRosterOutput,
  studentRosterSummaryInput,
  studentRosterSummaryOutput,
  studentPhotoCoverageInput,
  studentPhotoCoverageOutput,
  studentSelectSchema,
  studentsByAdmissionsInput,
  studentsByAdmissionsOutput,
  updateStudentSchema,
  imageRefSchema,
  uploadRequestSchema,
  uploadTicketSchema,
} from "@repo/contracts";
import { can, getDataScopes, loadScopeNode, type DataScope, type Permission } from "@repo/authz";
import { admissionService, admissionSlipService, idCardService, studentService } from "@repo/services";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import {
  resolveStudentOwner,
  router,
  staffListProcedure,
  staffProcedure,
} from "../trpc";

/**
 * The web desk list's attendance and dues (2026-12) ride on their own reads,
 * not on `student:read`: attendance on `attendance:read`, dues on
 * `fee_report:read`, the permission the fee matrix and the Fees dashboard's
 * due-now list require. Without one, its figure is null and its filter is
 * ignored.
 */
function rosterFigureScopes(scopesFor: (p: Permission) => DataScope[]) {
  return { attendance: scopesFor("attendance:read"), fees: scopesFor("fee_report:read") };
}

/**
 * STUDENTS — the identity registry (the admission slice).
 *
 * Routers stay thin: validate, resolve the tenancy filter from ctx, call the
 * service, map an empty result to NOT_FOUND. No business logic, no db access.
 *
 * **Permission strings existed from day one** (`student:create/read/update/
 * delete` in RESOURCE_ACTIONS; principal and vice_principal hold the writes,
 * every staff role holds the read except staff_coordinator — pinned by the
 * smoke matrix). `student:delete` is in SENSITIVE_PERMISSIONS, so its gate
 * re-reads assignments fresh instead of trusting the five-minute snapshot —
 * deactivating a child's record is exactly the call a stale cache must not
 * wave through.
 *
 * B6 owner resolution: a student is not a scope node; `resolveStudentOwner`
 * (exported from trpc.ts, shared with the enrollment track) reads her school
 * from the row. Single-resource reads ask overlap (ADR-028); mutations stay
 * on the default cover. A cross-tenant id and a nonexistent one are the same
 * NOT_FOUND.
 *
 * NO `scope_nodes` writes — students are not in the authorization tree. No
 * delete: hard rule 2, the registry's soft delete is `deactivate` (status
 * `inactive`), and the enrollment/TC flow owns the richer departures.
 */
export const studentRouter = router({
  // Permissive list (ADR-017): a section teacher does not COVER the school
  // node she addresses to search the registry. Active students only — the
  // service documents why (an admission officer's picker must not surface
  // leaving children). `q` is the front-desk search across name parts and
  // admission number.
  list: staffListProcedure("student:read")
    .meta({
      openapi: {
        method: "GET",
        path: "/students",
        tags: ["students"],
        summary: "Search the school's active students",
        protect: true,
      },
    })
    .input(z.object({ q: z.string().min(1).max(100).optional() }))
    .output(z.array(studentSelectSchema))
    .query(async ({ ctx, input }) => {
      return studentService.listStudents(ctx.scopes, input.q);
    }),

  // The Students tab (ADR-057). Permissive like the list: whole-school staff get
  // the whole register, and the service limits everyone else to their own
  // classes and sections.
  roster: staffListProcedure("student:read")
    .input(studentRosterInput)
    .output(studentRosterOutput)
    .query(({ ctx, input }) =>
      studentService.listRoster(ctx.scopes, input, rosterFigureScopes(ctx.scopesFor)),
    ),

  /** Main parents of the students a screen already lists, for its WhatsApp buttons (ADR-102). */
  parentContacts: staffListProcedure("student:read")
    .input(parentContactsInput)
    .output(z.array(parentContactSchema))
    .query(({ ctx, input }) => studentService.parentContacts(ctx.scopes, input)),

  // The list builder reads `classId` and `sectionId` as the addressed node and
  // clips `ctx.scopes` to it. Here they narrow the attention counts only, so the
  // caller's grants are taken from the whole branch again.
  rosterSummary: staffListProcedure("student:read")
    .input(studentRosterSummaryInput)
    .output(studentRosterSummaryOutput)
    .query(({ ctx, input }) => {
      const scopesFor = (p: Permission) =>
        getDataScopes(ctx.authCache, p, {
          organizationId: ctx.organizationId,
          schoolId: ctx.schoolId,
          classId: null,
          sectionId: null,
        });
      return studentService.rosterSummary(
        scopesFor("student:read"),
        input.academicYearId,
        rosterFigureScopes(scopesFor),
        { classId: input.classId, sectionId: input.sectionId },
      );
    }),

  // The photo workbench's start screen: per section, how many have a photo.
  // Permissive like the roster; the service limits a teacher to her sections.
  photoCoverage: staffListProcedure("student:read")
    .input(studentPhotoCoverageInput)
    .output(studentPhotoCoverageOutput)
    .query(({ ctx, input }) =>
      studentService.photoCoverage(ctx.scopes, input.academicYearId),
    ),

  // The bulk-photo matcher's read: strict cover (the caller addresses the
  // branch whose register the zip claims to match), active students only,
  // school-level clipped. The zip never uploads — the browser matches
  // filenames against this, and each confirmed photo rides photoUpload/setPhoto.
  byAdmissions: staffProcedure("student:read")
    .meta({
      openapi: {
        method: "POST",
        path: "/students/by-admissions",
        tags: ["students"],
        summary: "Active students by admission number (bulk photo matcher)",
        protect: true,
      },
    })
    .input(studentsByAdmissionsInput)
    .output(studentsByAdmissionsOutput)
    .mutation(async ({ ctx, input }) => {
      return studentService.listByAdmissions(
        ctx.scope,
        input.academicYearId,
        input.admissions,
      );
    }),

  // B6: not a scope node, so the owning branch comes from the resolver and
  // the gate asks overlap (ADR-028). A cross-tenant id and a nonexistent one
  // are the same NOT_FOUND.
  byId: staffProcedure("student:read", {
    resolveOwner: resolveStudentOwner,
    gate: "overlap",
  })
    .meta({
      openapi: {
        method: "GET",
        path: "/students/{id}",
        tags: ["students"],
        summary: "Get one student",
        protect: true,
      },
    })
    .input(z.object({ id: z.uuid() }))
    .output(studentSelectSchema)
    .query(async ({ ctx, input }) => {
      const student = await studentService.getStudentById(ctx.scope, input.id);

      if (!student) {
        throw new TRPCError({ code: "NOT_FOUND", message: "Student not found." });
      }

      return student;
    }),

  create: staffProcedure("student:create")
    .meta({
      openapi: {
        method: "POST",
        path: "/students",
        tags: ["students"],
        summary: "Admit a student into the registry",
        protect: true,
      },
    })
    // B5: the parent is named in the endpoint's own input, not inherited as an
    // optional scope field — omitting it is a compile error at the call site,
    // not a runtime 500 from requireSchoolId. The service still re-checks:
    // REST callers are not type-checked against this router.
    .input(z.object({ schoolId: z.uuid(), data: createStudentSchema }))
    .output(studentSelectSchema)
    .mutation(async ({ ctx, input }) => {
      // No scope_nodes row — students are not in the authorization tree. A
      // duplicate admission number is refused by the unique index and worded
      // by translateErrors (ADR-022).
      return studentService.createStudent(ctx.scope, input.data);
    }),

  /**
   * The admit flow's one save: the student, their class for the session and
   * their family in one transaction (`admissionService.admit`), so a refusal
   * saves nothing and a retry starts clean. The class and family parts ask
   * the permissions their own endpoints ask (enrollment:create,
   * student:update) on the same school. A blank admission number is given the
   * next one in the school's sequence.
   */
  admit: staffProcedure("student:create")
    .meta({
      openapi: {
        method: "POST",
        path: "/students/admit",
        tags: ["students"],
        summary: "Admit a student in one save, with class and family",
        protect: true,
      },
    })
    .input(admitStudentInput.extend({ schoolId: z.uuid() }))
    .output(admitStudentOutput)
    .mutation(async ({ ctx, input }) => {
      const node = await loadScopeNode(input.schoolId, ctx.organizationId);
      const allowed = (permission: Permission) =>
        Boolean(
          node &&
            can(ctx.authCache, permission, {
              organizationId: ctx.organizationId,
              nodeId: input.schoolId,
              node,
            }),
        );
      if (input.enrollment && !allowed("enrollment:create")) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "You can't place students in a class. Admit them without a class.",
        });
      }
      if (input.guardians.length > 0 && !allowed("student:update")) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "You can't add family details. Admit the student without them.",
        });
      }
      return admissionService.admit(ctx.scope, ctx.userId, input);
    }),

  /** The admission number the admit form fills in: the next in sequence. */
  nextAdmissionNumber: staffProcedure("student:create")
    .meta({
      openapi: {
        method: "GET",
        path: "/students/next-admission-number",
        tags: ["students"],
        summary: "The next admission number for a school",
        protect: true,
      },
    })
    .input(z.object({ schoolId: z.uuid() }))
    .output(nextAdmissionNumberOutput)
    .query(({ ctx }) => admissionService.nextAdmissionNumber(ctx.scope)),

  /** How this school gives admission numbers, and the next one it would give. */
  admissionNumberSettings: staffProcedure("school_settings:update")
    .meta({
      openapi: {
        method: "GET",
        path: "/students/admission-number-settings",
        tags: ["students"],
        summary: "How a school gives admission numbers",
        protect: true,
      },
    })
    .input(z.object({ schoolId: z.uuid() }))
    .output(admissionNumberSettingsOutput)
    .query(({ ctx }) => admissionService.admissionNumberSettings(ctx.scope)),

  /** Changes how new admission numbers are given; numbers already given never change. */
  setAdmissionNumberSettings: staffProcedure("school_settings:update")
    .meta({
      openapi: {
        method: "PUT",
        path: "/students/admission-number-settings",
        tags: ["students"],
        summary: "Change how a school gives admission numbers",
        protect: true,
      },
    })
    .input(z.object({ schoolId: z.uuid(), settings: admissionNumberSettingsSchema }))
    .output(admissionNumberSettingsOutput)
    .mutation(({ ctx, input }) =>
      admissionService.setAdmissionNumberSettings(ctx.scope, input.settings),
    ),

  /** Active students with the same name and birth date, for the admit warning. */
  possibleDuplicates: staffProcedure("student:read")
    .meta({
      openapi: {
        method: "GET",
        path: "/students/possible-duplicates",
        tags: ["students"],
        summary: "Active students with the same name and birth date",
        protect: true,
      },
    })
    .input(possibleDuplicatesInput.extend({ schoolId: z.uuid() }))
    .output(possibleDuplicatesOutput)
    .query(({ ctx, input }) => admissionService.possibleDuplicates(ctx.scope, input)),

  // Labels and demographics — the contract omits the admission number and the
  // status (identity and life cycle are not PATCHable). Cover gate (ADR-017
  // strict): reads opt into overlap; writes never do.
  update: staffProcedure("student:update", {
    resolveOwner: resolveStudentOwner,
  })
    .meta({
      openapi: {
        method: "PATCH",
        path: "/students/{id}",
        tags: ["students"],
        summary: "Update a student's details",
        protect: true,
      },
    })
    .input(z.object({ id: z.uuid(), data: updateStudentSchema }))
    .output(studentSelectSchema)
    .mutation(async ({ ctx, input }) => {
      const student = await studentService.updateStudent(
        ctx.scope,
        input.id,
        input.data,
      );

      if (!student) {
        throw new TRPCError({ code: "NOT_FOUND", message: "Student not found." });
      }

      return student;
    }),

  /** Corrects a typed admission number; audited, refused when it is taken. */
  changeAdmissionNumber: staffProcedure("student:update", {
    resolveOwner: resolveStudentOwner,
  })
    .meta({
      openapi: {
        method: "POST",
        path: "/students/{id}/admission-number",
        tags: ["students"],
        summary: "Correct a student's admission number",
        protect: true,
      },
    })
    .input(z.object({ id: z.uuid(), admissionNumber: z.string().min(1).max(50) }))
    .output(studentSelectSchema)
    .mutation(async ({ ctx, input }) => {
      const student = await studentService.changeAdmissionNumber(
        ctx.scope,
        ctx.userId,
        input.id,
        input.admissionNumber,
      );
      if (!student) {
        throw new TRPCError({ code: "NOT_FOUND", message: "Student not found." });
      }
      return student;
    }),

  /**
   * The registry's soft delete (hard rule 2): status becomes `inactive`, and
   * every enrollment, fee row, and result keeps pointing at the child. The
   * richer departures — transferred out with a TC — are the enrollment/TC
   * flow's job.
   */
  deactivate: staffProcedure("student:delete", {
    resolveOwner: resolveStudentOwner,
  })
    .meta({
      openapi: {
        method: "POST",
        path: "/students/{id}/deactivate",
        tags: ["students"],
        summary: "Deactivate a student (soft delete)",
        protect: true,
      },
    })
    .input(z.object({ id: z.uuid() }))
    .output(studentSelectSchema)
    .mutation(async ({ ctx, input }) => {
      const student = await studentService.deactivateStudent(
        ctx.scope,
        input.id,
        ctx.userId,
      );

      if (!student) {
        throw new TRPCError({ code: "NOT_FOUND", message: "Student not found." });
      }

      return student;
    }),

  // ── The student's photo (slice 2a, ADR-038) ─────────────────────────────
  // Gated on `student:update` / `student:read` — a photo is part of the
  // student's record, not its own permission surface. Uploads go straight to
  // the bucket (ADR-063): `photoUpload` hands out the link, the client PUTs
  // the file, and `setPhoto` processes and links it.

  /** The current photo, ready to show — the detail page. */
  photo: staffProcedure("student:read", {
    resolveOwner: resolveStudentOwner,
    gate: "overlap",
  })
    .input(z.object({ id: z.uuid() }))
    .output(z.object({ photo: imageRefSchema.nullable() }))
    .query(({ ctx, input }) =>
      idCardService.getStudentPhoto(ctx.scope, input.id).then((photo) => ({ photo })),
    ),

  /**
   * Brings back a student who left (ADR-057): reopens their row when they left
   * in the current session, or places them in the current session when they
   * left in an earlier one. Named toClassId / toSectionId because the base
   * input reads classId / sectionId as the node being addressed.
   */
  rejoin: staffProcedure("student:update", {
    resolveOwner: resolveStudentOwner,
  })
    .meta({
      openapi: {
        method: "POST",
        path: "/students/{id}/rejoin",
        tags: ["students"],
        summary: "Bring back a student who left",
        protect: true,
      },
    })
    .input(
      z.object({
        id: z.uuid(),
        /** The class to join, when their old class has been retired. */
        toClassId: z.uuid().optional(),
        toSectionId: z.uuid().optional(),
      }),
    )
    .output(studentSelectSchema)
    .mutation(async ({ ctx, input }) => {
      const student = await studentService.rejoinStudent(ctx.scope, input.id, ctx.userId, {
        classId: input.toClassId,
        sectionId: input.toSectionId,
      });

      if (!student) {
        throw new TRPCError({ code: "NOT_FOUND", message: "Student not found." });
      }

      return student;
    }),

  /** A link to PUT this student's new photo to (ADR-063). */
  photoUpload: staffProcedure("student:update", {
    resolveOwner: resolveStudentOwner,
  })
    .input(z.object({ id: z.uuid(), file: uploadRequestSchema }))
    .output(uploadTicketSchema)
    .mutation(({ ctx, input }) =>
      idCardService.studentPhotoUpload(ctx.scope, input.id, input.file, ctx.userId),
    ),

  /**
   * Makes an uploaded file the student's photo: processes it if it has just
   * been PUT, links it (only a file uploaded for this student), and lets the
   * replaced one go.
   */
  setPhoto: staffProcedure("student:update", {
    resolveOwner: resolveStudentOwner,
  })
    .meta({
      openapi: {
        method: "PUT",
        path: "/students/{id}/photo",
        tags: ["students"],
        summary: "Set the student's photo to an uploaded file",
        protect: true,
      },
    })
    .input(z.object({ id: z.uuid(), objectId: z.uuid() }))
    .output(z.object({ photo: imageRefSchema.nullable() }))
    .mutation(async ({ ctx, input }) => {
      await idCardService.setStudentPhoto(ctx.scope, input.id, input.objectId, ctx.userId);
      return { photo: await idCardService.getStudentPhoto(ctx.scope, input.id) };
    }),

  removePhoto: staffProcedure("student:update", {
    resolveOwner: resolveStudentOwner,
  })
    .input(z.object({ id: z.uuid() }))
    .output(z.object({ removed: z.boolean() }))
    .mutation(async ({ ctx, input }) => {
      const removed = await idCardService.removeStudentPhoto(
        ctx.scope,
        input.id,
      );
      return { removed };
    }),
  // Admission slips (ADR-083): office work, addressed at the branch (strict
  // cover). Fee amounts only with fee_report:read; without it the slip prints
  // with no fees and the fee choices are refused.
  admissionSlip: router({
    summary: staffProcedure("student:read")
      .meta({ openapi: { method: "GET", path: "/admission-slips/{studentId}", tags: ["students"], summary: "What one student's admission slip will say about fees", protect: true } })
      .input(admissionSlipSummaryInput)
      .output(admissionSlipSummarySchema)
      .query(({ ctx, input }) =>
        admissionSlipService.summary(ctx.scope, input.studentId, ctx.can("fee_report:read")),
      ),

    list: staffProcedure("student:read")
      .meta({ openapi: { method: "GET", path: "/admission-slips", tags: ["students"], summary: "Students admitted between two days, for admission slips", protect: true } })
      .input(admissionSlipListInput)
      .output(admissionSlipListSchema)
      .query(({ ctx, input }) => admissionSlipService.list(ctx.scope, input, ctx.can("fee_report:read"))),

    // A mutation for the transport (200 ids do not fit a GET line), and because
    // a joining code on the slip makes one (ADR-100).
    document: staffProcedure("student:read")
      .input(admissionSlipDocumentInput)
      .output(admissionSlipDocumentSchema)
      .mutation(({ ctx, input }) =>
        admissionSlipService.document(ctx.scope, input, ctx.can("fee_report:read"), {
          userId: ctx.userId,
          canIssueCodes: ctx.can("portal_access:activate"),
        }),
      ),
  }),
});
