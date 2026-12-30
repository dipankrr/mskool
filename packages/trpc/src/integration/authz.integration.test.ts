import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The integration suite: the authorization gates and the services they feed,
 * against REAL Postgres — the layer no mock can vouch for. This is where
 * "the right rows reach the caller" stops being a code-reading claim:
 *
 *   - the SQL-level filters the unit mocks deliberately ignore (revokedAt
 *     IS NULL, isActive = true) are pinned here by rows that exist and must
 *     be invisible;
 *   - exact-count assertions on CLIPPED roles are themselves the tenancy
 *     property: a class teacher listing sections sees exactly her class's
 *     sections — not one fewer (broken filter), not one more (leak);
 *   - a second ORG exists so cross-TENANT denial is asserted directly.
 *
 * The fixture (world.ts) is a dedicated org pair, tenancy-isolated from dev
 * drift. Redis is mocked at the socket; Postgres is not mocked at all.
 */

vi.mock("ioredis", () => {
  const store = new Map<string, string>();
  return {
    default: class FakeRedis {
      get = async (key: string) => store.get(key) ?? null;
      set = async (key: string, value: string) => {
        store.set(key, value);
        return "OK";
      };
      del = async (...keys: string[]) => {
        for (const key of keys) store.delete(key);
        return keys.length;
      };
      constructor(_url: string) {}
    },
  };
});

import { TRPCError } from "@trpc/server";
import type { Permission } from "@repo/authz";
import {
  createAcademicYearSchema,
  createClassSubjectMappingSchema,
  createEnrollmentSchema,
  createSectionSchema,
  createSectionTeacherAssignmentSchema,
  createStudentSchema,
  createSubjectSchema,
  createTermSchema,
  getDailyStatusSchema,
  listSummariesSchema,
  markAttendanceSchema,
  upsertPolicySchema,
} from "@repo/contracts";
import {
  academicService,
  countingStart,
  assignmentService,
  attendanceService,
  enrollmentService,
  homeworkService,
  organizationService,
  studentService,
  subjectService,
  termService,
} from "@repo/services";
import { getOwnedStudentIds } from "@repo/authz";
import { db } from "@repo/db";
import {
  attendanceRecords,
  dailyAttendanceStatus,
  classes,
  sections,
  studentEnrollments,
  students,
  subjects,
} from "@repo/db/schema";
import { and, eq, min } from "drizzle-orm";
import { z } from "zod";
import { router as makeRouter } from "../trpc";
import type { OwnerResolver } from "../trpc";
import {
  orgListProcedure,
  resolveStudentOwner,
  staffListProcedure,
  staffProcedure,
  studentProcedure,
} from "../trpc";
import { buildWorld, ensureStaffFor, type IntegrationWorld } from "./world";

const HISTORY = "academic_year:read_history";

/**
 * The gate extends its input schema AT RUNTIME for id-addressed procedures
 * (ADR-027), so the static type does not know about `id`. Handlers read it
 * through this one documented cast instead of scattering blind accesses.
 */
const rowId = (input: unknown): string => (input as { id: string }).id;

// --- probes: each mirrors its real router's builder options ------------------

const schoolListRouter = makeRouter({
  probe: orgListProcedure("school:read").query(({ ctx }) =>
    organizationService.listSchools(ctx.scopes),
  ),
});

const schoolByIdRouter = makeRouter({
  probe: staffProcedure("school:read", { addressedBy: "id", gate: "overlap" }).query(
    async ({ ctx, input }) => {
      // Await EVERYTHING: an un-awaited service promise is truthy, so a null
      // check against it never fires and null leaks past the NOT_FOUND guard.
      const school = await organizationService.getSchoolById(ctx.scope, rowId(input));
      if (!school) {
        throw new TRPCError({ code: "NOT_FOUND", message: "School not found." });
      }
      return school;
    },
  ),
});

const classListRouter = makeRouter({
  probe: staffListProcedure("class:read").query(({ ctx }) =>
    academicService.listClasses(ctx.scopes),
  ),
});

const classByIdRouter = makeRouter({
  probe: staffProcedure("class:read", { addressedBy: "id", gate: "overlap" }).query(
    async ({ ctx, input }) => {
      const cls = await academicService.getClassById(ctx.scope, rowId(input));
      if (!cls) {
        throw new TRPCError({ code: "NOT_FOUND", message: "Class not found." });
      }
      return cls;
    },
  ),
});

const sectionListRouter = makeRouter({
  probe: staffListProcedure("section:read")
    .input(z.object({ academicYearId: z.uuid() }))
    .query(({ ctx, input }) =>
      academicService.listSections(ctx.scopes, input.academicYearId, ctx.canWithin(HISTORY)),
    ),
});

const sectionByIdRouter = makeRouter({
  probe: staffProcedure("section:read", { addressedBy: "id", gate: "overlap" }).query(
    async ({ ctx, input }) => {
      const section = await academicService.getSectionById(
        ctx.scope,
        rowId(input),
        ctx.can(HISTORY),
      );
      if (!section) {
        throw new TRPCError({ code: "NOT_FOUND", message: "Section not found." });
      }
      return section;
    },
  ),
});

const yearOwner: OwnerResolver = async (organizationId, id) => {
  const schoolId = await academicService.getAcademicYearOwnerId(organizationId, id);
  return schoolId ? { type: "school", id: schoolId } : null;
};

const yearListRouter = makeRouter({
  probe: staffListProcedure("academic_year:read").query(({ ctx }) =>
    academicService.listAcademicYears(ctx.scopes, ctx.canWithin(HISTORY)),
  ),
});

/** Mirrors year.byId: owner-resolved, overlap-gated read, service history pin. */
const yearByIdRouter = makeRouter({
  probe: staffProcedure("academic_year:read", {
    resolveOwner: yearOwner,
    gate: "overlap",
  }).query(async ({ ctx, input }) => {
    const history = ctx.can(HISTORY);
    const year = await academicService.getAcademicYearById(ctx.scope, rowId(input), history);
    if (!year) {
      throw new TRPCError({ code: "NOT_FOUND", message: "Academic year not found." });
    }
    return year;
  }),
});

const createYearRouter = makeRouter({
  probe: staffProcedure("academic_year:create")
    // The REAL contract schema: every create denial below validates through
    // what the client actually sends, so an input-shape drift between the
    // contract and the routers surfaces here and not in production.
    .input(z.object({ data: createAcademicYearSchema }))
    .mutation(({ ctx, input }) =>
      academicService.createAcademicYear(ctx.scope as never, input.data),
    ),
});

const createSectionRouter = makeRouter({
  probe: staffProcedure("section:create")
    // Parents arrive nested under `data`, exactly as the real contract ships
    // them — a top-level classId would be mistaken by the builder for SCOPE
    // addressing (addressedNodeId takes the most specific id present).
    .input(z.object({ data: createSectionSchema }))
    .mutation(({ ctx, input }) =>
      academicService.createSection(ctx.scope as never, input.data),
    ),
});

const deactivateClassRouter = makeRouter({
  probe: staffProcedure("class:delete", { addressedBy: "id" }).mutation(({ ctx, input }) =>
    academicService.deactivateClass(ctx.scope, rowId(input)),
  ),
});

const studentProbeRouter = makeRouter({
  probe: studentProcedure
    .input(z.object({ studentId: z.uuid() }))
    .query(({ ctx, input }) => {
      ctx.assertOwnsStudent(input.studentId);
      return { owned: true };
    }),
});

const subjectListRouter = makeRouter({
  probe: staffListProcedure("subject:read").query(({ ctx }) =>
    subjectService.listSubjects(ctx.scopes),
  ),
});

const subjectOwner: OwnerResolver = async (organizationId, id) => {
  const schoolId = await subjectService.getSubjectOwnerId(organizationId, id);
  return schoolId ? { type: "school", id: schoolId } : null;
};

/** Mirrors subject.byId: owner-resolved overlap read; no history pin (not year-scoped). */
const subjectByIdRouter = makeRouter({
  probe: staffProcedure("subject:read", {
    resolveOwner: subjectOwner,
    gate: "overlap",
  }).query(async ({ ctx, input }) => {
    const subject = await subjectService.getSubjectById(ctx.scope, rowId(input));
    if (!subject) {
      throw new TRPCError({ code: "NOT_FOUND", message: "Subject not found." });
    }
    return subject;
  }),
});

// --- probes: the teaching-assignment layer ------------------------------------
// Each mirrors its real router in assignment.router.ts, including the resolver
// messages — a resolver null and a gate overlap-miss answer with DIFFERENT
// NOT_FOUND wordings, and the tests below pin both.

const mappingOwner: OwnerResolver = async (organizationId, id) => {
  const schoolId = await assignmentService.getClassSubjectMappingOwnerId(organizationId, id);
  if (!schoolId) {
    throw new TRPCError({ code: "NOT_FOUND", message: "Subject mapping not found." });
  }
  return { type: "school", id: schoolId };
};

const mappingListRouter = makeRouter({
  probe: staffListProcedure("subject:read")
    .input(z.object({ academicYearId: z.uuid(), classId: z.uuid() }))
    .query(({ ctx, input }) =>
      assignmentService.listClassSubjectMappings(
        ctx.scopes,
        input.academicYearId,
        input.classId,
      ),
    ),
});

const mappingByIdRouter = makeRouter({
  probe: staffProcedure("subject:read", {
    resolveOwner: mappingOwner,
    gate: "overlap",
  }).query(async ({ ctx, input }) => {
    const mapping = await assignmentService.getClassSubjectMappingById(
      ctx.scope,
      rowId(input),
    );
    if (!mapping) {
      throw new TRPCError({ code: "NOT_FOUND", message: "Subject mapping not found." });
    }
    return mapping;
  }),
});

const createMappingRouter = makeRouter({
  probe: staffProcedure("subject:create")
    .input(
      z.object({
        academicYearId: z.uuid(),
        classId: z.uuid(),
        subjectId: z.uuid(),
        // The gate and the parent checks are under test, and both refuse
        // before the type is read, so the probe doesn't need a real one.
        data: createClassSubjectMappingSchema.partial({ subjectTypeId: true }),
      }),
    )
    .mutation(({ ctx, input }) =>
      assignmentService.createClassSubjectMapping(ctx.scope as never, {
        ...input.data,
        subjectTypeId:
          input.data.subjectTypeId ?? "00000000-0000-4000-8000-000000000000",
        academicYearId: input.academicYearId,
        classId: input.classId,
        subjectId: input.subjectId,
      }),
    ),
});

const staOwner: OwnerResolver = async (organizationId, id) => {
  const owner = await assignmentService.getSectionTeacherAssignmentOwnerId(
    organizationId,
    id,
  );
  const schoolId = owner?.schoolId;
  if (!schoolId) {
    throw new TRPCError({ code: "NOT_FOUND", message: "Teacher assignment not found." });
  }
  return { type: "school", id: schoolId };
};

const staListRouter = makeRouter({
  probe: staffListProcedure("teacher_assignment:read")
    .input(z.object({ sectionId: z.uuid() }))
    .query(({ ctx, input }) =>
      assignmentService.listSectionTeacherAssignments(ctx.scopes, input.sectionId),
    ),
});

const staByIdRouter = makeRouter({
  probe: staffProcedure("teacher_assignment:read", {
    resolveOwner: staOwner,
    gate: "overlap",
  }).query(async ({ ctx, input }) => {
    const sta = await assignmentService.getSectionTeacherAssignmentById(
      ctx.scope,
      rowId(input),
    );
    if (!sta) {
      throw new TRPCError({ code: "NOT_FOUND", message: "Teacher assignment not found." });
    }
    return sta;
  }),
});

const staRoles = z.enum([
  "class_teacher",
  "subject_teacher",
]);

const createStaRouter = makeRouter({
  probe: staffProcedure("teacher_assignment:create")
    // The real router's own input IS the contract schema (the builder extends
    // it at runtime with the school addresser) — the probe mirrors that.
    .input(createSectionTeacherAssignmentSchema)
    .mutation(({ ctx, input }) =>
      assignmentService.createSectionTeacherAssignment(ctx.scope as never, input),
    ),
});

const endStaRouter = makeRouter({
  probe: staffProcedure("teacher_assignment:update", { resolveOwner: staOwner })
    .input(
      z.object({
        id: z.uuid(),
        successor: z
          .object({
            sectionId: z.uuid(),
            academicYearId: z.uuid(),
            staffId: z.uuid(),
            role: staRoles,
            subjectId: z.uuid().nullable().optional(),
          })
          .optional(),
      }),
    )
    .mutation(({ ctx, input }) =>
      assignmentService.endAssignment(ctx.scope, input.id, input.successor),
    ),
});

// --- probes: terms -------------------------------------------------------------

const termOwner: OwnerResolver = async (organizationId, id) => {
  const schoolId = await termService.getTermOwnerId(organizationId, id);
  if (!schoolId) {
    throw new TRPCError({ code: "NOT_FOUND", message: "Term not found." });
  }
  return { type: "school", id: schoolId };
};

const termListRouter = makeRouter({
  probe: staffListProcedure("academic_year:read")
    .input(z.object({ academicYearId: z.uuid() }))
    .query(({ ctx, input }) =>
      termService.listTerms(ctx.scopes, input.academicYearId, ctx.canWithin(HISTORY)),
    ),
});

const termByIdRouter = makeRouter({
  probe: staffProcedure("academic_year:read", {
    resolveOwner: termOwner,
    gate: "overlap",
  }).query(async ({ ctx, input }) => {
    const term = await termService.getTermById(ctx.scope, rowId(input), ctx.can(HISTORY));
    if (!term) {
      throw new TRPCError({ code: "NOT_FOUND", message: "Term not found." });
    }
    return term;
  }),
});

const createTermRouter = makeRouter({
  probe: staffProcedure("academic_year:create")
    .input(z.object({ schoolId: z.uuid(), data: createTermSchema }))
    .mutation(({ ctx, input }) => termService.createTerm(ctx.scope as never, input.data)),
});

const updateTermRouter = makeRouter({
  probe: staffProcedure("academic_year:update", { resolveOwner: termOwner })
    .input(
      z.object({
        id: z.uuid(),
        data: z.object({ weightage: z.string().optional() }),
      }),
    )
    .mutation(({ ctx, input }) => termService.updateTerm(ctx.scope, input.id, input.data)),
});

// A marks-shaped probe: the FIRST composition of ADR-029's subjectGate. When
// the marks slice lands, its real router must look exactly like this
// (check:builders enforces it); until then this probe is the only
// HTTP-reachable surface the fact gate has, and the smoke leg waits for that
// real endpoint.
const marksCreateRouter = makeRouter({
  probe: staffProcedure("marks:create", { subjectGate: true }).mutation(
    ({ ctx }) => ({ sectionId: ctx.scope.sectionId }),
  ),
});

// --- probes: enrollments ---------------------------------------------------------

const enrollmentOwner: OwnerResolver = async (organizationId, id) => {
  const owner = await enrollmentService.getEnrollmentOwnerNode(organizationId, id);
  if (!owner) {
    throw new TRPCError({ code: "NOT_FOUND", message: "Enrollment not found." });
  }
  return owner;
};

const enrollmentListRouter = makeRouter({
  probe: staffListProcedure("enrollment:read")
    .input(
      z.object({
        academicYearId: z.uuid(),
        classId: z.uuid().optional(),
        sectionId: z.uuid().optional(),
      }),
    )
    .query(({ ctx, input }) =>
      enrollmentService.listEnrollments(
        ctx.scopes,
        input.academicYearId,
        input.classId,
        input.sectionId,
      ),
    ),
});

const enrollmentByIdRouter = makeRouter({
  probe: staffProcedure("enrollment:read", {
    resolveOwner: enrollmentOwner,
    gate: "overlap",
  }).query(async ({ ctx, input }) => {
    const enrollment = await enrollmentService.getEnrollmentById(
      ctx.scope,
      rowId(input),
    );
    if (!enrollment) {
      throw new TRPCError({ code: "NOT_FOUND", message: "Enrollment not found." });
    }
    return enrollment;
  }),
});

const leavingStatuses = z.enum(["transferred_out", "withdrawn", "expelled"]);

const createEnrollmentRouter = makeRouter({
  probe: staffProcedure("enrollment:create")
    .input(z.object({ schoolId: z.uuid(), data: createEnrollmentSchema }))
    .mutation(({ ctx, input }) =>
      enrollmentService.createEnrollment(ctx.scope as never, input.data),
    ),
});

const assignSectionRouter = makeRouter({
  probe: staffProcedure("enrollment:update", { resolveOwner: enrollmentOwner })
    .input(
      z.object({
        id: z.uuid(),
        sectionId: z.uuid(),
        rollNumber: z.string().optional(),
      }),
    )
    .mutation(({ ctx, input }) =>
      enrollmentService.assignSection(ctx.scope, input.id, {
        sectionId: input.sectionId,
        rollNumber: input.rollNumber,
      }),
    ),
});

const transitionEnrollmentRouter = makeRouter({
  probe: staffProcedure("enrollment:update", { resolveOwner: enrollmentOwner })
    .input(
      z.object({
        id: z.uuid(),
        to: leavingStatuses,
        leftOn: z.string().optional(),
        reason: z.string().optional(),
      }),
    )
    .mutation(({ ctx, input }) =>
      enrollmentService.leaveEnrollment(ctx.scope, ctx.userId, input.id, {
        to: input.to,
        leftOn: input.leftOn,
        reason: input.reason,
      }),
    ),
});

const portalEnrollmentRouter = makeRouter({
  probe: studentProcedure.query(({ ctx }) =>
    enrollmentService.listEnrollmentsForStudents(ctx.studentIds),
  ),
});

// --- probes: students ------------------------------------------------------------

const studentListRouter = makeRouter({
  probe: staffListProcedure("student:read")
    .input(z.object({ q: z.string().min(1).max(100).optional() }))
    .query(({ ctx, input }) => studentService.listStudents(ctx.scopes, input.q)),
});

const studentByIdRouter = makeRouter({
  probe: staffProcedure("student:read", {
    resolveOwner: resolveStudentOwner,
    gate: "overlap",
  }).query(async ({ ctx, input }) => {
    const student = await studentService.getStudentById(ctx.scope, rowId(input));
    if (!student) {
      throw new TRPCError({ code: "NOT_FOUND", message: "Student not found." });
    }
    return student;
  }),
});

const studentCreateRouter = makeRouter({
  probe: staffProcedure("student:create")
    .input(z.object({ schoolId: z.uuid(), data: createStudentSchema }))
    .mutation(({ ctx, input }) =>
      studentService.createStudent(ctx.scope, input.data),
    ),
});

const studentDeactivateRouter = makeRouter({
  probe: staffProcedure("student:delete", { resolveOwner: resolveStudentOwner })
    .mutation(({ ctx, input }) =>
      studentService.deactivateStudent(ctx.scope, rowId(input), ctx.userId),
    ),
});

const attendanceMarkRouter = makeRouter({
  probe: staffProcedure("attendance:create")
    // sectionId is INSIDE the mark payload (B5): naming it here is what makes
    // the addressed node the section being marked.
    .input(markAttendanceSchema)
    .mutation(({ ctx, input }) =>
      attendanceService.markAttendance(ctx.scope, input, ctx.userId),
    ),
});

const attendanceStatusRouter = makeRouter({
  probe: staffListProcedure("attendance:read")
    .input(getDailyStatusSchema)
    .query(({ ctx, input }) => attendanceService.getDailyStatus(ctx.scopes, input)),
});

const attendanceSummaryRouter = makeRouter({
  probe: staffListProcedure("attendance:read")
    .input(listSummariesSchema)
    .query(({ ctx, input }) => attendanceService.listSummaries(ctx.scopes, input)),
});

const attendancePolicyRouter = makeRouter({
  probe: staffProcedure("attendance:update")
    .input(z.object({ schoolId: z.uuid(), data: upsertPolicySchema }))
    .mutation(({ ctx, input }) =>
      attendanceService.upsertPolicy(ctx.scope, input.data, ctx.userId),
    ),
});

// --- harness -----------------------------------------------------------------

let world: IntegrationWorld;

const callerOf = (
  // An already-built router exposing exactly one "probe" procedure. One
  // deliberate cast for the whole harness: tRPC's caller types cannot be
  // matched structurally here because part of each procedure's input schema
  // is chosen at runtime by the builder (ADR-027), so every endpoint would
  // need its own nominal type for zero extra safety.
  routerArg: unknown,
  userId: string,
) => {
  const inner = (
    routerArg as {
      createCaller: (ctx: unknown) => {
        probe: (input?: Record<string, unknown>) => Promise<any>;
      };
    }
  ).createCaller({ session: { user: { id: userId } } });
  return {
    probe: (input: Record<string, unknown> = {}) => inner.probe(input),
  };
};

async function expectTrpcError(
  promise: Promise<unknown>,
  code: string,
  message?: string,
) {
  let caught: unknown;
  try {
    await promise;
  } catch (error) {
    caught = error;
  }
  expect(caught, "expected the call to throw").toBeInstanceOf(TRPCError);
  expect((caught as TRPCError).code).toBe(code);
  if (message !== undefined) {
    expect((caught as TRPCError).message).toBe(message);
  }
}

async function okIds(promise: Promise<{ id: string }[]>): Promise<string[]> {
  const rows = await promise;
  return rows.map((r) => r.id).sort();
}

beforeAll(async () => {
  world = await buildWorld();
}, 120_000);

beforeEach(() => {
  // Redis is an in-memory Map: emptying it per test makes every snapshot
  // rebuild from Postgres, so grant state written by an earlier test can
  // never leak into a later assertion through a cache.
  vi.clearAllMocks();
});

const U = () => world.users;

// --- schools -----------------------------------------------------------------

describe("schools — list and byId", () => {
  it("org admin lists exactly both branches", async () => {
    const ids = await okIds(
      callerOf(schoolListRouter, U().adminA).probe({ organizationId: world.orgAId }),
    );
    expect(ids).toEqual([world.schoolA1Id, world.schoolA2Id].sort());
  });

  it("a principal of A1 lists exactly A1 — never the sibling branch", async () => {
    const ids = await okIds(
      callerOf(schoolListRouter, U().principalA1).probe({ organizationId: world.orgAId }),
    );
    expect(ids).toEqual([world.schoolA1Id]);
  });

  it("dual grants union only their QUALIFYING grants' reach", async () => {
    // Both of her grants carry school:read (ADR-044): the principal grant
    // reaches A2 directly, the class-teacher grant reaches A1 through her
    // class's school (clamped at school level). The union is both branches.
    const ids = await okIds(
      callerOf(schoolListRouter, U().dual).probe({ organizationId: world.orgAId }),
    );
    expect(ids).toEqual([world.schoolA1Id, world.schoolA2Id].sort());
  });

  it("teaching grants list exactly their branch — class and section scopes clamp to the school", async () => {
    const cases = [
      ["class teacher (class-depth grant)", U().teacherC6],
      ["subject teacher (section-depth grant)", U().subjectS6A],
    ] as const;

    for (const [name, userId] of cases) {
      const ids = await okIds(
        callerOf(schoolListRouter, userId).probe({ organizationId: world.orgAId }),
      );
      expect(ids, name).toEqual([world.schoolA1Id]);
    }
  });

  it("assignments that grant nothing are 403 on school.list", async () => {
    const denied = [
      ["expired assignment", U().expiredT],
      ["revoked assignment (SQL-filtered)", U().revokedT],
      ["admin of ANOTHER org", U().adminB],
    ] as const;

    for (const [name, userId] of denied) {
      await expectTrpcError(
        callerOf(schoolListRouter, userId).probe({ organizationId: world.orgAId }),
        "FORBIDDEN",
        "Missing permission: school:read",
      ).catch((error) => {
        throw new Error(`${name}: ${(error as Error).message}`);
      });
    }
  });

  it("byId within scope resolves; the foreign-org branch is the generic 403", async () => {
    const own = await callerOf(schoolByIdRouter, U().adminA).probe({
      organizationId: world.orgAId,
      id: world.schoolA1Id,
    });
    expect(own.id).toBe(world.schoolA1Id);

    await expectTrpcError(
      callerOf(schoolByIdRouter, U().adminA).probe({
        organizationId: world.orgAId,
        id: world.schoolB1Id,
      }),
      "FORBIDDEN",
      "You do not have access to this resource.",
    );
  });

  it("principal of A1 byId on A2 is NOT_FOUND (held but not reaching), not 403", async () => {
    // The overlap miss is decided IN THE GATE, so the generic wording wins.
    await expectTrpcError(
      callerOf(schoolByIdRouter, U().principalA1).probe({
        organizationId: world.orgAId,
        id: world.schoolA2Id,
      }),
      "NOT_FOUND",
      "Resource not found.",
    );
  });

  it("the class teacher reads her branch by id (overlap reach); the sibling is NOT_FOUND", async () => {
    const own = await callerOf(schoolByIdRouter, U().teacherC6).probe({
      organizationId: world.orgAId,
      id: world.schoolA1Id,
    });
    expect(own.id).toBe(world.schoolA1Id);

    await expectTrpcError(
      callerOf(schoolByIdRouter, U().teacherC6).probe({
        organizationId: world.orgAId,
        id: world.schoolA2Id,
      }),
      "NOT_FOUND",
      "Resource not found.",
    );
  });
});

// --- classes -------------------------------------------------------------------

describe("classes — exact data per role", () => {
  it("each role lists exactly its classes", async () => {
    const cases = [
      ["org admin", U().adminA, [world.class6Id, world.class7Id]],
      ["branch principal", U().principalA1, [world.class6Id, world.class7Id]],
      // The count IS the tenancy property for a clipped role.
      ["class teacher — EXACTLY her class", U().teacherC6, [world.class6Id]],
      ["dual persona via her teacher grant", U().dual, [world.class6Id]],
      ["section teacher widened to class level", U().subjectS6A, [world.class6Id]],
    ] as const;

    for (const [name, userId, want] of cases) {
      const ids = await okIds(
        callerOf(classListRouter, userId).probe({
          organizationId: world.orgAId,
          schoolId: world.schoolA1Id,
        }),
      );
      expect(ids, name).toEqual([...want].sort());
    }
  });

  it("an outsider org is 403 on class.list", async () => {
    await expectTrpcError(
      callerOf(classListRouter, U().adminB).probe({
        organizationId: world.orgAId,
        schoolId: world.schoolA1Id,
      }),
      "FORBIDDEN",
      "Missing permission: class:read",
    );
  });

  it("the ungranted sibling class discriminates overlap reads", async () => {
    // Class 7 has no grants anywhere: a correct overlap read returns it for
    // callers whose grants reach the branch and NOT_FOUND for those below it.
    // The miss is decided IN THE GATE, so the wording is the generic one.
    const principal = await callerOf(classByIdRouter, U().principalA1).probe({
      organizationId: world.orgAId,
      id: world.class7Id,
    });
    expect(principal.id).toBe(world.class7Id);

    await expectTrpcError(
      callerOf(classByIdRouter, U().teacherC6).probe({
        organizationId: world.orgAId,
        id: world.class7Id,
      }),
      "NOT_FOUND",
      "Resource not found.",
    );
    await expectTrpcError(
      callerOf(classByIdRouter, U().subjectS6A).probe({
        organizationId: world.orgAId,
        id: world.class7Id,
      }),
      "NOT_FOUND",
      "Resource not found.",
    );
  });

  it("the section teacher CAN read her own class (ADR-028's reason to exist)", async () => {
    const cls = await callerOf(classByIdRouter, U().subjectS6A).probe({
      organizationId: world.orgAId,
      id: world.class6Id,
    });
    expect(cls.id).toBe(world.class6Id);
  });
});

// --- subjects — the school-level catalogue, no scope node ----------------------

describe("subjects — the school-level catalogue", () => {
  it("wide roles list exactly their branches' subjects", async () => {
    const cases = [
      [
        "org admin — both A1 subjects",
        U().adminA,
        [world.subjectA1MathId, world.subjectA1PhysicsId],
      ],
      ["branch principal", U().principalA1, [world.subjectA1MathId, world.subjectA1PhysicsId]],
      // Subjects have no class dimension, so a section-scoped teacher's list
      // widens to school level — the SAME set the principal sees, not more
      // (atSchoolLevel's entity-shape reasoning, now pinned by a live row set).
      [
        "section teacher widened to school level",
        U().subjectS6A,
        [world.subjectA1MathId, world.subjectA1PhysicsId],
      ],
    ] as const;

    for (const [name, userId, want] of cases) {
      const ids = await okIds(
        callerOf(subjectListRouter, userId).probe({
          organizationId: world.orgAId,
          schoolId: world.schoolA1Id,
        }),
      );
      expect(ids, name).toEqual([...want].sort());
    }
  });

  it("the A1 principal's list never contains the sibling branch's same-named subject", async () => {
    // "ITG Mathematics" exists in A1, A2 AND B1 — the unique index is per
    // school, so the same name is legal everywhere and NO name-based filter
    // could have saved a broken tenancy filter. If A2's row reaches A1's
    // answer, this exact-count assertion fails; that is the leak it pins.
    const ids = await okIds(
      callerOf(subjectListRouter, U().principalA1).probe({
        organizationId: world.orgAId,
        schoolId: world.schoolA1Id,
      }),
    );
    expect(ids).toEqual([world.subjectA1MathId, world.subjectA1PhysicsId].sort());
    expect(ids).not.toContain(world.subjectA2MathId);
  });

  it("an outsider org is 403 on subject.list", async () => {
    await expectTrpcError(
      callerOf(subjectListRouter, U().adminB).probe({
        organizationId: world.orgAId,
        schoolId: world.schoolA1Id,
      }),
      "FORBIDDEN",
      "Missing permission: subject:read",
    );
  });

  it("subject.byId: her branch resolves; a foreign-branch id is NOT_FOUND in the gate", async () => {
    const own = await callerOf(subjectByIdRouter, U().principalA1).probe({
      organizationId: world.orgAId,
      id: world.subjectA1PhysicsId,
    });
    expect(own.id).toBe(world.subjectA1PhysicsId);

    // The resolver finds A2's school node (same org), then the overlap gate
    // refuses her A1 grant — the generic wording, decided IN THE GATE.
    await expectTrpcError(
      callerOf(subjectByIdRouter, U().principalA1).probe({
        organizationId: world.orgAId,
        id: world.subjectA2MathId,
      }),
      "NOT_FOUND",
      "Resource not found.",
    );
  });

  it("a cross-ORG subject id is NOT_FOUND, indistinguishable from a nonexistent one", async () => {
    // The owner resolver is org-filtered, so org B's subject yields the same
    // null a fabricated id would: nothing here confirms the id exists
    // elsewhere (the property that makes cross-tenant probing useless).
    await expectTrpcError(
      callerOf(subjectByIdRouter, U().adminA).probe({
        organizationId: world.orgAId,
        id: world.subjectB1MathId,
      }),
      "NOT_FOUND",
      "Resource not found.",
    );
  });

  it("a section-scoped teacher reads her branch's subject by id (overlap reach)", async () => {
    const subject = await callerOf(subjectByIdRouter, U().subjectS6A).probe({
      organizationId: world.orgAId,
      id: world.subjectA1MathId,
    });
    expect(subject.id).toBe(world.subjectA1MathId);
  });
});

// --- sections ------------------------------------------------------------------

describe("ADR-067 — every staff list names its branch", () => {
  // The bug this pins: an org admin's grant clipped to the ORG node is one
  // org-wide scope, so a list sent with the org alone returned every branch's
  // rows on a screen about one. Same-named subjects in A1 and A2 make the
  // leak visible by id.
  it("an org admin naming A1 gets A1's subjects, never A2's", async () => {
    const ids = await okIds(
      callerOf(subjectListRouter, U().adminA).probe({
        organizationId: world.orgAId,
        schoolId: world.schoolA1Id,
      }),
    );
    expect(ids).toEqual([world.subjectA1MathId, world.subjectA1PhysicsId].sort());
    expect(ids).not.toContain(world.subjectA2MathId);
  });

  it("the same admin naming A2 gets A2's subject only", async () => {
    const ids = await okIds(
      callerOf(subjectListRouter, U().adminA).probe({
        organizationId: world.orgAId,
        schoolId: world.schoolA2Id,
      }),
    );
    expect(ids).toContain(world.subjectA2MathId);
    expect(ids).not.toContain(world.subjectA1MathId);
    expect(ids).not.toContain(world.subjectA1PhysicsId);
  });

  it("a list naming no branch is refused", async () => {
    await expectTrpcError(
      callerOf(subjectListRouter, U().adminA).probe({ organizationId: world.orgAId }),
      "BAD_REQUEST",
    );
  });

  it("a class from A1 named under A2 is refused, not silently answered for A1", async () => {
    await expectTrpcError(
      callerOf(classListRouter, U().adminA).probe({
        organizationId: world.orgAId,
        schoolId: world.schoolA2Id,
        classId: world.class6Id,
      }),
      "FORBIDDEN",
      "You do not have access to this resource.",
    );
  });

  it("a subject teacher's homework pairs follow the named branch", async () => {
    // Her open subject assignments are all in A1's sections. Before ADR-067
    // the pairs ignored the branch, so a teacher in two branches saw both.
    const a1Sections = [world.section6aId, world.section6bId];
    const inA1 = await homeworkService.teachingPairs(world.orgAId, world.schoolA1Id, U().subjectS6A);
    const inA2 = await homeworkService.teachingPairs(world.orgAId, world.schoolA2Id, U().subjectS6A);
    expect(inA1.length).toBeGreaterThan(0);
    expect(inA1.every((pair) => a1Sections.includes(pair.sectionId))).toBe(true);
    expect(inA2).toEqual([]);
  });
});

describe("sections — the exact-data crown assertions", () => {
  const listAt = (userId: string) =>
    okIds(
      callerOf(sectionListRouter, userId).probe({
        organizationId: world.orgAId,
        schoolId: world.schoolA1Id,
        academicYearId: world.currentYearAId,
      }),
    );

  it("wide roles see both sections of Class 6", async () => {
    const both = [world.section6aId, world.section6bId].sort();
    expect(await listAt(U().adminA)).toEqual(both);
    expect(await listAt(U().principalA1)).toEqual(both);
    expect(await listAt(U().teacherC6)).toEqual(both);
    expect(await listAt(U().dual)).toEqual(both);
  });

  it("the subject teacher sees EXACTLY her section — not less, not more", async () => {
    expect(await listAt(U().subjectS6A)).toEqual([world.section6aId]);
  });

  it("section.byId: hers resolves, her neighbour does not exist for her", async () => {
    const own = await callerOf(sectionByIdRouter, U().subjectS6A).probe({
      organizationId: world.orgAId,
      id: world.section6aId,
    });
    expect(own.id).toBe(world.section6aId);

    // The overlap gate denies BEFORE the service query runs, so the wording
    // is the gate's generic one, not the router's.
    await expectTrpcError(
      callerOf(sectionByIdRouter, U().subjectS6A).probe({
        organizationId: world.orgAId,
        id: world.section6bId,
      }),
      "NOT_FOUND",
      "Resource not found.",
    );
  });

  it("the class teacher reads both sections by id — she covers the whole class", async () => {
    const b = await callerOf(sectionByIdRouter, U().teacherC6).probe({
      organizationId: world.orgAId,
      id: world.section6bId,
    });
    expect(b.id).toBe(world.section6bId);
  });
});

// --- years & the read_history gate ---------------------------------------------

describe("years — visibility is a permission, not scope inference (ADR-024)", () => {
  const listFor = async (userId: string) =>
    okIds(callerOf(yearListRouter, userId).probe({
      organizationId: world.orgAId,
      schoolId: world.schoolA1Id,
    }));

  it("holders of read_history see the closed year too", async () => {
    expect(await listFor(U().adminA)).toEqual(
      [world.closedYearAId, world.currentYearAId].sort(),
    );
    expect(await listFor(U().principalA1)).toEqual(
      [world.closedYearAId, world.currentYearAId].sort(),
    );
  });

  it("callers without read_history see EXACTLY the current year", async () => {
    expect(await listFor(U().teacherC6)).toEqual([world.currentYearAId]);
    expect(await listFor(U().subjectS6A)).toEqual([world.currentYearAId]);
  });

  it("denied personas are 403, not empty", async () => {
    await expectTrpcError(
      callerOf(yearListRouter, U().revokedT).probe({
        organizationId: world.orgAId,
        schoolId: world.schoolA1Id,
      }),
      "FORBIDDEN",
      "Missing permission: academic_year:read",
    );
    await expectTrpcError(
      callerOf(yearListRouter, U().adminB).probe({
        organizationId: world.orgAId,
        schoolId: world.schoolA1Id,
      }),
      "FORBIDDEN",
      "Missing permission: academic_year:read",
    );
  });

  it("year.byId closed year: teachers NOT_FOUND, principal positive control", async () => {
    await expectTrpcError(
      callerOf(yearByIdRouter, U().teacherC6).probe({
        organizationId: world.orgAId,
        id: world.closedYearAId,
      }),
      "NOT_FOUND",
      "Academic year not found.",
    );
    await expectTrpcError(
      callerOf(yearByIdRouter, U().subjectS6A).probe({
        organizationId: world.orgAId,
        id: world.closedYearAId,
      }),
      "NOT_FOUND",
      "Academic year not found.",
    );

    // Positive control: the principal MUST still read the closed year, or the
    // two negatives above would pass merely because reads broke for everyone.
    const seen = await callerOf(yearByIdRouter, U().principalA1).probe({
      organizationId: world.orgAId,
      id: world.closedYearAId,
    });
    expect(seen.id).toBe(world.closedYearAId);
  });

  it("a branch-A2 year is NOT_FOUND for the A1 principal (owner in another branch)", async () => {
    // Overlap miss happens IN THE GATE: her A1 grant cannot reach into A2's
    // subtree, so the generic wording comes first.
    await expectTrpcError(
      callerOf(yearByIdRouter, U().principalA1).probe({
        organizationId: world.orgAId,
        id: world.currentYearBId,
      }),
      "NOT_FOUND",
      "Resource not found.",
    );
  });
});

// --- mutations -----------------------------------------------------------------

// --- terms: the year's subdivisions ---------------------------------------------

describe("terms — the year edge, history-pinned like their year", () => {
  const listAt = (userId: string, academicYearId: string) =>
    okIds(
      callerOf(termListRouter, userId).probe({
        organizationId: world.orgAId,
        schoolId: world.schoolA1Id,
        academicYearId,
      }),
    );

  it("readers of the CURRENT year see exactly its two terms", async () => {
    const want = [world.termA1T1Id, world.termA1T2Id].sort();
    expect(await listAt(U().principalA1, world.currentYearAId)).toEqual(want);
    // class_teacher and subject_teacher hold academic_year:read without
    // read_history — the current year is theirs to read, terms included.
    expect(await listAt(U().teacherC6, world.currentYearAId)).toEqual(want);
    expect(await listAt(U().subjectS6A, world.currentYearAId)).toEqual(want);
  });

  it("read_history gates the CLOSED year's terms — with a non-vacuity control", async () => {
    // The closed year HAS a term, so the teacher's empty answer is the pin
    // biting, not an empty table.
    expect(await listAt(U().teacherC6, world.closedYearAId)).toEqual([]);
    expect(await listAt(U().principalA1, world.closedYearAId)).toEqual([
      world.termClosedAId,
    ]);
  });

  it("term.byId on the closed year: teachers NOT_FOUND, principal resolves", async () => {
    const own = await callerOf(termByIdRouter, U().principalA1).probe({
      organizationId: world.orgAId,
      id: world.termClosedAId,
    });
    expect(own.id).toBe(world.termClosedAId);

    await expectTrpcError(
      callerOf(termByIdRouter, U().teacherC6).probe({
        organizationId: world.orgAId,
        id: world.termClosedAId,
      }),
      "NOT_FOUND",
      "Term not found.",
    );
  });

  it("a section teacher reads her school's term by id (overlap reach)", async () => {
    const term = await callerOf(termByIdRouter, U().subjectS6A).probe({
      organizationId: world.orgAId,
      id: world.termA1T1Id,
    });
    expect(term.id).toBe(world.termA1T1Id);
  });

  it("a cross-ORG term id is NOT_FOUND, indistinguishable from a nonexistent one", async () => {
    await expectTrpcError(
      callerOf(termByIdRouter, U().adminA).probe({
        organizationId: world.orgAId,
        id: world.termB1Id,
      }),
      "NOT_FOUND",
      "Term not found.",
    );
  });

  it("a class teacher cannot create a term (permission gate)", async () => {
    await expectTrpcError(
      callerOf(createTermRouter, U().teacherC6).probe({
        organizationId: world.orgAId,
        schoolId: world.schoolA1Id,
        data: {
          academicYearId: world.currentYearAId,
          name: "ITG Denied Term",
          sequenceNumber: 9,
          startDate: "2025-11-01",
          endDate: "2026-01-31",
        },
      }),
      "FORBIDDEN",
      "Missing permission: academic_year:create",
    );
  });

  it("creating a term refuses a FOREIGN-BRANCH year (service guard)", async () => {
    // The principal covers school A1, so the gate passes; the service's
    // in-transaction year re-read catches the smuggled parent before anything
    // is written.
    await expectTrpcError(
      callerOf(createTermRouter, U().principalA1).probe({
        organizationId: world.orgAId,
        schoolId: world.schoolA1Id,
        data: {
          academicYearId: world.currentYearBId,
          name: "ITG Smuggled Term",
          sequenceNumber: 9,
          startDate: "2025-11-01",
          endDate: "2026-01-31",
        },
      }),
      "BAD_REQUEST",
      "That session is not at this branch. Choose a session from the branch you are working in.",
    );
  });

  it("term dates outside their year are refused BY THE TRIGGER, worded", async () => {
    // The within-year rule is cross-table: a trigger, not a CHECK. This pins
    // both that it bites through the full stack and that translateErrors
    // words it — a regression to a generic 500 fails here.
    await expectTrpcError(
      callerOf(createTermRouter, U().principalA1).probe({
        organizationId: world.orgAId,
        schoolId: world.schoolA1Id,
        data: {
          academicYearId: world.currentYearAId,
          name: "ITG Outside Term",
          sequenceNumber: 9,
          startDate: "2026-04-01",
          endDate: "2026-09-30",
        },
      }),
      "CONFLICT",
      "A term's dates must sit inside its session's dates. Check the term's start and end date against the session.",
    );
  });

  it("a teacher cannot update a term (permission gate)", async () => {
    await expectTrpcError(
      callerOf(updateTermRouter, U().teacherC6).probe({
        organizationId: world.orgAId,
        id: world.termA1T1Id,
        data: { weightage: "90.00" },
      }),
      "FORBIDDEN",
      "Missing permission: academic_year:update",
    );
  });
});

// --- the subjectGate: ADR-029's fact, live ---------------------------------------

describe("the subjectGate — subject-level access is a second fact", () => {
  // A subject id nothing references — the control for "an unassigned pair is
  // indistinguishable from a nonexistent one".
  const FABRICATED_SUBJECT = "9b2f8c1a-3d4e-4f5a-8b6c-7d8e9f0a1b2c";

  const marksAt = (userId: string, sectionId: string, subjectId: string) =>
    callerOf(marksCreateRouter, userId).probe({
      organizationId: world.orgAId,
      sectionId,
      subjectId,
    });

  it("her own pair resolves — the non-vacuity control", async () => {
    const result = await marksAt(
      U().subjectS6A,
      world.section6aId,
      world.subjectA1MathId,
    );
    expect(result.sectionId).toBe(world.section6aId);
  });

  it("her OWN section, the ADJACENT subject: FORBIDDEN, honest words — the amendment", async () => {
    // She is scoped to 6-A, and the scope tree has no subject axis, so
    // can() alone would let her enter every subject in it. The assignment
    // fact still refuses — but the ADR-029 AMENDMENT made the refusal
    // FORBIDDEN with words written for the teacher it refuses (the only
    // population left reaching it), instead of the old
    // indistinguishable-from-nonexistent NOT_FOUND the UI dressed as
    // "this record may have been closed or moved."
    await expectTrpcError(
      marksAt(U().subjectS6A, world.section6aId, world.subjectA1PhysicsId),
      "FORBIDDEN",
      "You are not the assigned teacher for this paper.",
    );
    // A fabricated subject id is the same refusal — the wording names the
    // caller's own facts, never which subjects exist.
    await expectTrpcError(
      marksAt(U().subjectS6A, world.section6aId, FABRICATED_SUBJECT),
      "FORBIDDEN",
      "You are not the assigned teacher for this paper.",
    );
  });

  it("the ADJACENT SECTION is refused by the section gate first — the layering", async () => {
    // The permission gate answers the node question (her 6-A grant does not
    // cover 6-B), so FORBIDDEN with the role wording — the fact check never
    // runs. Both layers exist and the order is pinned.
    await expectTrpcError(
      marksAt(U().subjectS6A, world.section6bId, world.subjectA1MathId),
      "FORBIDDEN",
      "A role you hold has marks:create but not at this section.",
    );
  });

  it("the HOMEROOM teacher holds marks:create and enters under his scope — the amendment", async () => {
    // ADR-029 AMENDED: the assignment fact constrains only the
    // subject_teacher role. teacherC6's homeroom row confers no subject,
    // but his class_teacher grant of marks:create plus his scope IS his
    // authority — "if a role has permission then it can do it" (the
    // owner's rule). He covers 6-A, passes the gates, and the save
    // resolves.
    const result = await marksAt(
      U().teacherC6,
      world.section6aId,
      world.subjectA1MathId,
    );
    expect(result.sectionId).toBe(world.section6aId);
  });
});

// --- enrollments: the year anchor, in both tracks ----------------------------

describe("enrollments — the year anchor, in both tracks", () => {
  // The roster returns { enrollment, student } pairs; these tests pin the
  // ENROLLMENT ids (the identity the gates resolve).
  const listAt = (
    userId: string,
    filters: { classId?: string; sectionId?: string } = {},
  ) =>
    callerOf(enrollmentListRouter, userId)
      .probe({
        organizationId: world.orgAId,
        schoolId: world.schoolA1Id,
        academicYearId: world.currentYearAId,
        ...filters,
      })
      .then((rows: { enrollment: { id: string } }[]) =>
        rows.map((r) => r.enrollment.id).sort(),
      );

  it("the section teacher sees EXACTLY her student — the admitted classmate is not hers", async () => {
    // NO widening: the scope columns carry all four levels, so her section
    // grant matches only rows whose section is hers. The admitted classmate
    // has NO section yet, and a NULL never equals her section id.
    expect(await listAt(U().subjectS6A)).toEqual([world.enrollmentOwnedId]);
  });

  it("the class teacher sees ALL THREE — her class grant reaches every Class 6 row", async () => {
    // The admitted row's owning node is its CLASS (no section yet), and the
    // class teacher's class-level scope matches it. The sectioned 6-B row is
    // hers too — same class — while the exact count still pins the filter
    // (the C7 attendance fixture added the third student of 6-B).
    expect(await listAt(U().teacherC6)).toEqual(
      [
        world.enrollmentOwnedId,
        world.enrollmentUngrantedId,
        world.enrollmentSection6bId,
      ].sort(),
    );
    // The narrowing is convenience on an already-clipped answer.
    expect(await listAt(U().teacherC6, { sectionId: world.section6aId })).toEqual([
      world.enrollmentOwnedId,
    ]);
    expect(await listAt(U().teacherC6, { classId: world.class6Id })).toEqual(
      [
        world.enrollmentOwnedId,
        world.enrollmentUngrantedId,
        world.enrollmentSection6bId,
      ].sort(),
    );
  });

  it("byId: her own student resolves; the admitted classmate resolves via the CLASS owner", async () => {
    const own = await callerOf(enrollmentByIdRouter, U().subjectS6A).probe({
      organizationId: world.orgAId,
      id: world.enrollmentOwnedId,
    });
    expect(own.id).toBe(world.enrollmentOwnedId);

    // The admitted row has no section, so its owner is the CLASS node — her
    // 6-A grant reaches into Class 6, and the overlap gate admits her. The
    // class-fallback semantics, pinned.
    const admitted = await callerOf(enrollmentByIdRouter, U().subjectS6A).probe({
      organizationId: world.orgAId,
      id: world.enrollmentUngrantedId,
    });
    expect(admitted.id).toBe(world.enrollmentUngrantedId);
  });

  it("a cross-ORG enrollment is NOT_FOUND, indistinguishable from a made-up id", async () => {
    await expectTrpcError(
      callerOf(enrollmentByIdRouter, U().adminA).probe({
        organizationId: world.orgAId,
        id: world.enrollmentB1Id,
      }),
      "NOT_FOUND",
      "Enrollment not found.",
    );
  });

  it("a class teacher cannot create an enrollment (permission gate)", async () => {
    await expectTrpcError(
      callerOf(createEnrollmentRouter, U().teacherC6).probe({
        organizationId: world.orgAId,
        schoolId: world.schoolA1Id,
        data: {
          studentId: world.enrollmentOwnedId,
          academicYearId: world.currentYearAId,
          classId: world.class6Id,
        },
      }),
      "FORBIDDEN",
      "Missing permission: enrollment:create",
    );
  });

  it("creating refuses a FOREIGN-ORG student (service guard)", async () => {
    await expectTrpcError(
      callerOf(createEnrollmentRouter, U().principalA1).probe({
        organizationId: world.orgAId,
        schoolId: world.schoolA1Id,
        data: {
          studentId: world.studentB1Id,
          academicYearId: world.currentYearAId,
          classId: world.class6Id,
        },
      }),
      "BAD_REQUEST",
      "That student is not at this branch. Choose a student from the branch you are working in.",
    );
  });

  it("creating refuses a section of ANOTHER YEAR, then of ANOTHER CLASS (service guards)", async () => {
    // Both would pass every FK: the section's own year and class columns are
    // what the enrollment must agree with, and only the re-reads know them.
    // A section of ANOTHER YEAR at the same branch — find-or-created here (a
    // closed-year section of Class 6), because a cross-BRANCH section would
    // trip the section re-read before the year agreement is ever reached.
    const [staleYearSection] = await db
      .select()
      .from(sections)
      .where(
        and(
          eq(sections.classId, world.class6Id),
          eq(sections.academicYearId, world.closedYearAId),
        ),
      );
    const scratchClosed =
      staleYearSection ??
      (await academicService.createSection(
        {
          organizationId: world.orgAId,
          schoolId: world.schoolA1Id,
          classId: null,
          sectionId: null,
        },
        { name: "A", academicYearId: world.closedYearAId, classId: world.class6Id },
      ));

    await expectTrpcError(
      callerOf(createEnrollmentRouter, U().principalA1).probe({
        organizationId: world.orgAId,
        schoolId: world.schoolA1Id,
        data: {
          studentId: world.ownedStudentId,
          academicYearId: world.currentYearAId,
          classId: world.class6Id,
          sectionId: scratchClosed.id,
        },
      }),
      "BAD_REQUEST",
      "That section belongs to a different session. Enroll into the session the section belongs to.",
    );

    // A section of the SIBLING class, same year — find-or-created here so the
    // sections block's exact counts stay a two-section world.
    const [existing] = await db
      .select()
      .from(sections)
      .where(
        and(
          eq(sections.classId, world.class7Id),
          eq(sections.academicYearId, world.currentYearAId),
        ),
      );
    const scratch7a =
      existing ??
      (await academicService.createSection(
        {
          organizationId: world.orgAId,
          schoolId: world.schoolA1Id,
          classId: null,
          sectionId: null,
        },
        { name: "A", academicYearId: world.currentYearAId, classId: world.class7Id },
      ));

    await expectTrpcError(
      callerOf(createEnrollmentRouter, U().principalA1).probe({
        organizationId: world.orgAId,
        schoolId: world.schoolA1Id,
        data: {
          studentId: world.ownedStudentId,
          academicYearId: world.currentYearAId,
          classId: world.class6Id,
          sectionId: scratch7a.id,
        },
      }),
      "BAD_REQUEST",
      "That section belongs to a different class. Enroll under the class the section teaches.",
    );
  });

  it("a leaving date in the future is refused, worded", async () => {
    await expectTrpcError(
      callerOf(transitionEnrollmentRouter, U().adminA).probe({
        organizationId: world.orgAId,
        id: world.enrollmentOwnedId,
        to: "withdrawn",
        leftOn: "2999-01-01",
      }),
      "BAD_REQUEST",
      "Choose a leaving date between the day they joined and today.",
      //t state.",
    );
  });

  it("assignSection, the machine, and the transfer boundary (runs late, mutates)", async () => {
    // FIRST assignment on the admitted row: NULL section, becomes 6-B with a
    // roll number, status derived to studying.
    const assigned = await callerOf(assignSectionRouter, U().adminA).probe({
      organizationId: world.orgAId,
      id: world.enrollmentUngrantedId,
      sectionId: world.section6bId,
      rollNumber: "02",
    });
    expect(assigned.sectionId).toBe(world.section6bId);
    expect(assigned.enrollmentStatus).toBe("studying");

    // A SECOND assignment is the transfer boundary, refused in words — the
    // history-preserving path is unrepresentable to skip.
    await expectTrpcError(
      callerOf(assignSectionRouter, U().adminA).probe({
        organizationId: world.orgAId,
        id: world.enrollmentUngrantedId,
        sectionId: world.section6aId,
      }),
      "BAD_REQUEST",
      "This enrollment already has a section. Moving a student mid-year needs a transfer — that flow is not built yet.",
    );

    // Leaving moves the student too, and rejoining reopens the same row with
    // the departure filed in its history (ADR-057).
    const left = await callerOf(transitionEnrollmentRouter, U().adminA).probe({
      organizationId: world.orgAId,
      id: world.enrollmentUngrantedId,
      to: "transferred_out",
      reason: "Family moved",
    });
    expect(left.enrollmentStatus).toBe("transferred_out");
    expect(left.leftOn).not.toBeNull();
    const [gone] = await db.select().from(students).where(eq(students.id, left.studentId));
    expect(gone?.status).toBe("inactive");

    // Nothing can set a status the latest enrollment contradicts.
    await expect(
      db.update(students).set({ status: "active" }).where(eq(students.id, left.studentId)),
    ).rejects.toThrow();

    const back = await studentService.rejoinStudent(
      {
        organizationId: world.orgAId,
        schoolId: left.schoolId,
        classId: null,
        sectionId: null,
      },
      left.studentId,
    );
    expect(back?.status).toBe("active");
    const [reopened] = await db
      .select()
      .from(studentEnrollments)
      .where(eq(studentEnrollments.id, left.id));
    expect(reopened?.enrollmentStatus).toBe("studying");
    expect(reopened?.leftOn).toBeNull();
    expect(reopened?.leavingHistory).toHaveLength(1);
    expect(reopened?.leavingHistory[0]?.reason).toBe("Family moved");
  });

  it("the PORTAL list returns only the OWNED student's enrollment", async () => {
    // The parent owns one child and is the portal track's whole idea: no
    // roles, no can(), no organizationId — the owned studentId list IS the
    // filter. The inactive access row (ungrantedStudent) stays invisible.
    const rows = await callerOf(portalEnrollmentRouter, U().parent).probe();

    expect(rows.map((r: { id: string }) => r.id)).toEqual([world.enrollmentOwnedId]);
  });
});

// --- the teaching-assignment layer ----------------------------------------------

describe("the teaching-assignment layer — the template and the staffing", () => {
  // ADR-068: assignments name the staff record behind each world login.
  let staffOfTeacherC6: string;
  let staffOfSubjectS6A: string;
  beforeAll(async () => {
    staffOfTeacherC6 = await ensureStaffFor(world.orgAId, world.schoolA1Id, U().teacherC6);
    staffOfSubjectS6A = await ensureStaffFor(world.orgAId, world.schoolA1Id, U().subjectS6A);
  });

  const listMappingsAt = (userId: string) =>
    okIds(
      callerOf(mappingListRouter, userId).probe({
        organizationId: world.orgAId,
        schoolId: world.schoolA1Id,
        academicYearId: world.currentYearAId,
        classId: world.class6Id,
      }),
    );

  it("every role holding the read lists exactly Class 6's two mappings", async () => {
    const want = [world.mappingA1MathId, world.mappingA1PhysicsId].sort();
    expect(await listMappingsAt(U().principalA1)).toEqual(want);
    // The class teacher and the section teacher ask with a top-level classId;
    // the widening to school level is the same entity-shape reasoning as the
    // catalogue (a mapping has no section of its own), and the year+class
    // input is what keeps the answer exact.
    expect(await listMappingsAt(U().teacherC6)).toEqual(want);
    expect(await listMappingsAt(U().subjectS6A)).toEqual(want);
  });

  it("the sibling branch's mapping for the same-named subject never appears", async () => {
    const ids = await listMappingsAt(U().principalA1);
    expect(ids).not.toContain(world.mappingA2MathId);
    expect(ids).not.toContain(world.mappingB1MathId);
  });

  it("an outsider org is 403 on subjectMapping.list", async () => {
    await expectTrpcError(
      callerOf(mappingListRouter, U().adminB).probe({
        organizationId: world.orgAId,
        schoolId: world.schoolA1Id,
        academicYearId: world.currentYearAId,
        classId: world.class6Id,
      }),
      "FORBIDDEN",
      "Missing permission: subject:read",
    );
  });

  it("mapping.byId: her branch resolves; a foreign-branch id is NOT_FOUND in the gate", async () => {
    const own = await callerOf(mappingByIdRouter, U().principalA1).probe({
      organizationId: world.orgAId,
      id: world.mappingA1MathId,
    });
    expect(own.id).toBe(world.mappingA1MathId);

    // The resolver finds A2's school node, then the overlap gate refuses her
    // A1 grant — the gate's generic wording, not the router's.
    await expectTrpcError(
      callerOf(mappingByIdRouter, U().principalA1).probe({
        organizationId: world.orgAId,
        id: world.mappingA2MathId,
      }),
      "NOT_FOUND",
      "Resource not found.",
    );
  });

  it("a cross-ORG mapping id is NOT_FOUND, indistinguishable from a nonexistent one", async () => {
    // The resolver is org-filtered, so B1's mapping yields the resolver's own
    // "not found" — nothing here confirms the id exists elsewhere.
    await expectTrpcError(
      callerOf(mappingByIdRouter, U().adminA).probe({
        organizationId: world.orgAId,
        id: world.mappingB1MathId,
      }),
      "NOT_FOUND",
      "Subject mapping not found.",
    );
  });

  it("creating a mapping is gated on the ADDRESSED CLASS — a sibling branch's class is FORBIDDEN", async () => {
    // The create input names its parent class top-level, and the builder takes
    // the most specific id present as the addressed node — so a foreign class
    // is refused by the GATE, before the service's parent re-read ever runs.
    // The caller matters: the branch principal does not COVER the sibling
    // class, so the coverage test refuses her. (An org admin would pass the
    // gate here — see the next test.)
    await expectTrpcError(
      callerOf(createMappingRouter, U().principalA1).probe({
        organizationId: world.orgAId,
        schoolId: world.schoolA1Id,
        academicYearId: world.currentYearAId,
        classId: world.classA2Id,
        subjectId: world.subjectA1MathId,
        data: {
          academicYearId: world.currentYearAId,
          classId: world.classA2Id,
          subjectId: world.subjectA1MathId,
        },
      }),
      "FORBIDDEN",
      "A role you hold has subject:create but not at this class.",
    );
  });

  it("an ORG-SCOPED admin covers the sibling class, so the SERVICE's year re-read refuses him", async () => {
    // The complement of the gate refusal: the org admin covers both branches,
    // so no gate can catch a smuggled parent — but the year he named belongs
    // to school A1, and the class he addressed is in school A2. The re-read
    // runs INSIDE the transaction, and nothing is written.
    await expectTrpcError(
      callerOf(createMappingRouter, U().adminA).probe({
        organizationId: world.orgAId,
        schoolId: world.schoolA1Id,
        academicYearId: world.currentYearAId,
        classId: world.classA2Id,
        subjectId: world.subjectA1MathId,
        data: {
          academicYearId: world.currentYearAId,
          classId: world.classA2Id,
          subjectId: world.subjectA1MathId,
        },
      }),
      "BAD_REQUEST",
      "That session is not at this branch. Choose a session from the branch you are working in.",
    );
  });

  it("a cross-ORG class is the generic 403 — a wrong-tenant node is unresolvable", async () => {
    await expectTrpcError(
      callerOf(createMappingRouter, U().adminA).probe({
        organizationId: world.orgAId,
        schoolId: world.schoolA1Id,
        academicYearId: world.currentYearAId,
        classId: world.classB1Id,
        subjectId: world.subjectA1MathId,
        data: {
          academicYearId: world.currentYearAId,
          classId: world.classB1Id,
          subjectId: world.subjectA1MathId,
        },
      }),
      "FORBIDDEN",
      "You do not have access to this resource.",
    );
  });

  it("creating a mapping refuses a FOREIGN-ORG SUBJECT — the parent the gate cannot see", async () => {
    // The class is covered, so the gate passes and the SERVICE re-read catches
    // the smuggled subject. This assertion is why the re-read exists.
    await expectTrpcError(
      callerOf(createMappingRouter, U().principalA1).probe({
        organizationId: world.orgAId,
        schoolId: world.schoolA1Id,
        academicYearId: world.currentYearAId,
        classId: world.class6Id,
        subjectId: world.subjectB1MathId,
        data: {
          academicYearId: world.currentYearAId,
          classId: world.class6Id,
          subjectId: world.subjectB1MathId,
        },
      }),
      "BAD_REQUEST",
      "That subject is not at this branch. Choose a subject from the branch you are working in.",
    );
  });

  it("a section teacher cannot create a mapping (permission gate)", async () => {
    await expectTrpcError(
      callerOf(createMappingRouter, U().subjectS6A).probe({
        organizationId: world.orgAId,
        schoolId: world.schoolA1Id,
        academicYearId: world.currentYearAId,
        classId: world.class6Id,
        subjectId: world.subjectA1MathId,
        data: {
          academicYearId: world.currentYearAId,
          classId: world.class6Id,
          subjectId: world.subjectA1MathId,
        },
      }),
      "FORBIDDEN",
      "Missing permission: subject:create",
    );
  });

  it("open assignments per section: exactly the two staffed rows", async () => {
    const want = [world.staMath6aId, world.staHomeroom6aId].sort();
    const listAt = (userId: string) =>
      okIds(
        callerOf(staListRouter, userId).probe({
          organizationId: world.orgAId,
          schoolId: world.schoolA1Id,
          sectionId: world.section6aId,
        }),
      );
    expect(await listAt(U().principalA1)).toEqual(want);
    // Her own subject fact plus the homeroom fact — teacher_assignment:read
    // at section scope reaches her section's rows.
    expect(await listAt(U().subjectS6A)).toEqual(want);
  });

  it("the class teacher reads who teaches her section (ADR-068: the read-only grid)", async () => {
    const rows = await callerOf(staListRouter, U().teacherC6).probe({
      organizationId: world.orgAId,
      schoolId: world.schoolA1Id,
      sectionId: world.section6aId,
    });
    expect(Array.isArray(rows)).toBe(true);
  });

  it("sta.byId: her own row resolves (overlap reach); a cross-org row is NOT_FOUND", async () => {
    const own = await callerOf(staByIdRouter, U().subjectS6A).probe({
      organizationId: world.orgAId,
      id: world.staMath6aId,
    });
    expect(own.id).toBe(world.staMath6aId);

    await expectTrpcError(
      callerOf(staByIdRouter, U().adminA).probe({
        organizationId: world.orgAId,
        id: world.staB1Id,
      }),
      "NOT_FOUND",
      "Teacher assignment not found.",
    );
  });

  it("assigning into a cross-ORG section is the generic 403", async () => {
    await expectTrpcError(
      callerOf(createStaRouter, U().adminA).probe({
        organizationId: world.orgAId,
        schoolId: world.schoolA1Id,
        sectionId: world.sectionB1Id,
        academicYearId: world.yearB1Id,
        staffId: staffOfTeacherC6,
        role: "subject_teacher",
        subjectId: world.subjectA1MathId,
      }),
      "FORBIDDEN",
      "You do not have access to this resource.",
    );
  });

  it("an assignment's year must equal its section's year (service guard)", async () => {
    // The section is covered and the closed year is in the same school, so the
    // gate passes; the service refuses the mismatch before anything is written.
    await expectTrpcError(
      callerOf(createStaRouter, U().principalA1).probe({
        organizationId: world.orgAId,
        schoolId: world.schoolA1Id,
        sectionId: world.section6aId,
        academicYearId: world.closedYearAId,
        staffId: staffOfTeacherC6,
        role: "class_teacher",
      }),
      "BAD_REQUEST",
      "That session does not match the section's session. Choose the session the section belongs to.",
    );
  });

  it("a subject_teacher cannot be assigned a FOREIGN-ORG subject (service guard)", async () => {
    await expectTrpcError(
      callerOf(createStaRouter, U().principalA1).probe({
        organizationId: world.orgAId,
        schoolId: world.schoolA1Id,
        sectionId: world.section6aId,
        academicYearId: world.currentYearAId,
        staffId: staffOfTeacherC6,
        role: "subject_teacher",
        subjectId: world.subjectB1MathId,
      }),
      "BAD_REQUEST",
      "That subject is not at this branch. Choose a subject from the branch you are working in.",
    );
  });

  it("end closes the open row and the successor replaces it (runs late, mutates)", async () => {
    // The scratch row belongs to this test: the fixture keeps exactly one OPEN
    // row for (6-B, subject teacher, Physics) and this test ends it, so a
    // re-run re-opens and re-ends it — history accumulates, nothing is deleted.
    // The successor shares the scratch row's natural key, so the fixture finds
    // IT on the next run and the churn stays at one row per run.
    const ended = await callerOf(endStaRouter, U().principalA1).probe({
      organizationId: world.orgAId,
      id: world.staScratch6bId,
      successor: {
        sectionId: world.section6bId,
        academicYearId: world.currentYearAId,
        staffId: staffOfSubjectS6A,
        role: "subject_teacher",
        subjectId: world.subjectA1PhysicsId,
      },
    });
    expect(ended.closed.effectiveTo).toBeTruthy();
    expect(ended.successor?.id).toBeTruthy();
    expect(ended.successor.id).not.toBe(ended.closed.id);

    // The open-row list is served by the partial index: the closed row leaves
    // it, the successor enters it, and the seat is never vacant.
    const after = await okIds(
      callerOf(staListRouter, U().principalA1).probe({
        organizationId: world.orgAId,
        schoolId: world.schoolA1Id,
        sectionId: world.section6bId,
      }),
    );
    expect(after).toEqual([ended.successor.id]);

    // Ending it twice is a CONFLICT worded for the person who clicked twice.
    await expectTrpcError(
      callerOf(endStaRouter, U().principalA1).probe({
        organizationId: world.orgAId,
        id: ended.closed.id,
      }),
      "CONFLICT",
      "This assignment has already been ended. Refresh to see the current assignments.",
    );

    // ADR-068: the successor's assignment gave her a 6-B grant. End it so the
    // attendance tests below keep their "never the neighbour's section" world
    // (ending revokes the grant); the fixture re-opens a scratch row next run.
    await callerOf(endStaRouter, U().principalA1).probe({
      organizationId: world.orgAId,
      id: ended.successor.id,
    });
  });
});

describe("mutations — strict cover and parent verification", () => {
  it("a class teacher cannot create an academic year (gate)", async () => {
    await expectTrpcError(
      callerOf(createYearRouter, U().teacherC6).probe({
        organizationId: world.orgAId,
        schoolId: world.schoolA1Id,
        data: { name: "ITG Denied", startDate: "2045-04-01", endDate: "2046-03-31" },
      }),
      "FORBIDDEN",
      "Missing permission: academic_year:create",
    );
  });

  it("an overlapping year is refused by the DATABASE, not re-checked in app code", async () => {
    await expect(
      academicService.createAcademicYear(
        {
          organizationId: world.orgAId,
          schoolId: world.schoolA1Id,
          classId: null,
          sectionId: null,
        },
        { name: "ITG Overlap", startDate: "2025-09-01", endDate: "2026-02-28" },
      ),
    ).rejects.toThrow();
  });

  it("setCurrent across branches never moves the flag", async () => {
    // However the service reports the refusal (throw or null), the invariant
    // is the side effect that must NOT happen.
    try {
      await academicService.setCurrentAcademicYear(
        {
          organizationId: world.orgAId,
          schoolId: world.schoolA1Id,
          classId: null,
          sectionId: null,
        },
        world.currentYearBId,
      );
    } catch {
      // refused loudly — fine
    }

    // No side effects: neither school's current year moved.
    const a1 = await academicService.getAcademicYearById(
      { organizationId: world.orgAId, schoolId: world.schoolA1Id, classId: null, sectionId: null },
      world.currentYearAId,
      true,
    );
    expect(a1?.isCurrent).toBe(true);
    const a2 = await academicService.getAcademicYearById(
      { organizationId: world.orgAId, schoolId: world.schoolA2Id, classId: null, sectionId: null },
      world.currentYearBId,
      true,
    );
    expect(a2?.isCurrent).toBe(true);
  });

  it("createSection refuses a FOREIGN-BRANCH parent", async () => {
    await expectTrpcError(
      callerOf(createSectionRouter, U().adminA).probe({
        organizationId: world.orgAId,
        schoolId: world.schoolA1Id,
        data: {
          classId: world.classA2Id,
          academicYearId: world.currentYearAId,
          name: "X",
        },
      }),
      "BAD_REQUEST",
      "That class is not at this branch. Choose a class from the branch you are working in.",
    );
  });

  it("createSection refuses a FOREIGN-ORG parent identically", async () => {
    await expectTrpcError(
      callerOf(createSectionRouter, U().adminA).probe({
        organizationId: world.orgAId,
        schoolId: world.schoolA1Id,
        data: {
          classId: world.classB1Id,
          academicYearId: world.currentYearAId,
          name: "X",
        },
      }),
      "BAD_REQUEST",
      "That class is not at this branch. Choose a class from the branch you are working in.",
    );
  });
});

// --- deactivation (last: mutates shared fixture) --------------------------------

describe("deactivation semantics — runs last", () => {
  it("a deactivated class disappears from lists but stays readable by id", async () => {
    // Find-or-create the scratch row DIRECTLY: a re-run meets it already
    // deactivated, and createClass would reject the duplicate name.
    const scopeA1 = {
      organizationId: world.orgAId,
      schoolId: world.schoolA1Id,
      classId: null,
      sectionId: null,
    };
    const [existing] = await db
      .select()
      .from(classes)
      .where(and(eq(classes.schoolId, world.schoolA1Id), eq(classes.name, "ITG Scratch")));
    const scratchRow = existing ?? (await academicService.createClass(scopeA1, {
      name: "ITG Scratch",
      numericOrder: 8,
    }));

    const deactivated = await callerOf(deactivateClassRouter, U().adminA).probe({
      organizationId: world.orgAId,
      id: scratchRow.id,
    });
    expect(deactivated.isActive).toBe(false);

    const after = await okIds(
      callerOf(classListRouter, U().adminA).probe({
        organizationId: world.orgAId,
        schoolId: world.schoolA1Id,
      }),
    );
    expect(after).not.toContain(scratchRow.id);
    // Hard rule 2: the row survives — soft delete, reachable by id for those
    // whose grants reach it... but listClasses filters isActive, so byId uses
    // getClassById which does not. It stays READABLE.
    const direct = await academicService.getClassById(
      {
        organizationId: world.orgAId,
        schoolId: world.schoolA1Id,
        classId: null,
        sectionId: null,
      },
      scratchRow.id,
    );
    expect(direct?.id).toBe(scratchRow.id);
  }, 60_000);
});

// --- student track ---------------------------------------------------------------

describe("student portal — ownership without roles", () => {
  it("getOwnedStudentIds returns exactly the ACTIVE access rows (isActive pinned)", async () => {
    const ids = await getOwnedStudentIds(U().parent);
    // Two access rows exist; one is isActive=false and must be invisible.
    expect(ids).toEqual([world.ownedStudentId]);
  });

  it("assertOwnsStudent admits the owned child and rejects the inactive one", async () => {
    const ok = await callerOf(studentProbeRouter, U().parent).probe({
      studentId: world.ownedStudentId,
    });
    expect(ok.owned).toBe(true);

    await expectTrpcError(
      callerOf(studentProbeRouter, U().parent).probe({
        studentId: world.ungrantedStudentId,
      }),
      "FORBIDDEN",
      "You do not have access to this student.",
    );
  });
});

// --- the happy path through the REAL contract schemas ----------------------------

describe("the happy path through the real contract schemas", () => {
  // The denial tests above exercise the gates through hand-rolled payloads;
  // these exercises validate through the contract schemas the routers
  // actually ship, so an input-shape drift surfaces here instead of in a
  // school's admission week.

  const subjectCreateRouter = makeRouter({
    probe: staffProcedure("subject:create")
      .input(z.object({ schoolId: z.uuid(), data: createSubjectSchema }))
      .mutation(({ ctx, input }) =>
        subjectService.createSubject(ctx.scope, input.data),
      ),
  });

  it("subject create over tRPC writes the row the contract describes (self-cleaning)", async () => {
    const name = "ITG Probe Subject";
    // Find-or-create: the unique index is per school, so a previous run's
    // row must be reused rather than collided with.
    const [existing] = await db
      .select()
      .from(subjects)
      .where(
        and(eq(subjects.schoolId, world.schoolA1Id), eq(subjects.name, name)),
      );
    const created =
      existing ??
      (await callerOf(subjectCreateRouter, U().adminA).probe({
        organizationId: world.orgAId,
        schoolId: world.schoolA1Id,
        data: { name, code: "PRB" },
      }));
    expect(created.name).toBe(name);

    // Self-cleaning: the subject catalogue's exact-count assertions must stay
    // a two-subject world, so what this test writes it deactivates (soft
    // delete, idempotent on re-runs).
    const deactivated = await subjectService.deactivateSubject(
      {
        organizationId: world.orgAId,
        schoolId: world.schoolA1Id,
        classId: null,
        sectionId: null,
      },
      created.id,
    );
    expect(deactivated?.isActive).toBe(false);
  });
});

// --- students: the identity registry ---------------------------------------------

describe("students — the registry, searched and admitted", () => {
  // student:read is held by every staff role EXCEPT staff_coordinator — the
  // coordinator's FORBIDDEN cell lives in the smoke matrix.
  const listAt = (userId: string, q?: string) =>
    callerOf(studentListRouter, userId)
      .probe(q
          ? { organizationId: world.orgAId, schoolId: world.schoolA1Id, q }
          : { organizationId: world.orgAId, schoolId: world.schoolA1Id })
      .then((rows: { id: string }[]) => rows.map((r) => r.id).sort());

  it("wide and narrow roles search the SAME registry, clipped to their grants", async () => {
    // The org admin is org-wide WITHIN his org: three active students (the
    // third is the C7 attendance fixture's 6-B student). B1's student belongs
    // to the OTHER organization and stays invisible — the registry's tenancy
    // pin, same as every list before it.
    expect(await listAt(U().adminA)).toEqual(
      [
        world.ownedStudentId,
        world.ungrantedStudentId,
        world.section6bStudentId,
      ].sort(),
    );
    // School-scoped roles see their branch's three — the section teacher's
    // widening to school level pinned on a THIRD entity shape.
    expect(await listAt(U().principalA1)).toEqual(
      [
        world.ownedStudentId,
        world.ungrantedStudentId,
        world.section6bStudentId,
      ].sort(),
    );
    expect(await listAt(U().subjectS6A)).toEqual(
      [
        world.ownedStudentId,
        world.ungrantedStudentId,
        world.section6bStudentId,
      ].sort(),
    );
  });

  it("the front-desk search finds by admission number", async () => {
    const hits = await listAt(U().principalA1, "ITG-0002");
    expect(hits).toEqual([world.ungrantedStudentId]);
  });

  it("byId: a cross-org student is NOT_FOUND, indistinguishable from a made-up id", async () => {
    await expectTrpcError(
      callerOf(studentByIdRouter, U().principalA1).probe({
        organizationId: world.orgAId,
        id: world.studentB1Id,
      }),
      "NOT_FOUND",
      "Student not found.",
    );
  });

  it("a duplicate admission number is refused BY THE INDEX, worded", async () => {
    await expectTrpcError(
      callerOf(studentCreateRouter, U().principalA1).probe({
        organizationId: world.orgAId,
        schoolId: world.schoolA1Id,
        data: {
          admissionNumber: "ITG-0001",
          firstName: "Duplicate",
          lastName: "Admission",
          dateOfBirth: "2013-01-15",
          gender: "male",
        },
      }),
      "CONFLICT",
      "Admission number ITG-0001 is already used at this branch. Admission numbers are never reused — check the record, or issue the next number.",
    );
  });

  it("a teacher cannot create a student (permission gate)", async () => {
    await expectTrpcError(
      callerOf(studentCreateRouter, U().teacherC6).probe({
        organizationId: world.orgAId,
        schoolId: world.schoolA1Id,
        data: {
          admissionNumber: "ITG-DENIED",
          firstName: "Denied",
          lastName: "Admission",
          dateOfBirth: "2013-01-15",
          gender: "female",
        },
      }),
      "FORBIDDEN",
      "Missing permission: student:create",
    );
  });

  it("the happy path admits, and deactivate self-cleans (runs late, mutates)", async () => {
    // Through the REAL contract schema: the full admission payload a screen
    // will send, validated end to end. The scratch row is deterministically
    // named so a re-run finds it instead of colliding, and deactivate keeps
    // it out of the lists' exact counts either way.
    const admission = "ITG-PROBE-0001";
    const [existing] = await db
      .select()
      .from(students)
      .where(eq(students.admissionNumber, admission));
    const admitted =
      existing ??
      (await callerOf(studentCreateRouter, U().adminA).probe({
        organizationId: world.orgAId,
        schoolId: world.schoolA1Id,
        data: {
          admissionNumber: admission,
          firstName: "Probe",
          lastName: "Student",
          dateOfBirth: "2012-09-01",
          gender: "female",
        },
      }));
    expect(admitted.admissionNumber).toBe(admission);

    const deactivated = await callerOf(studentDeactivateRouter, U().adminA).probe({
      organizationId: world.orgAId,
      id: admitted.id,
    });
    expect(deactivated.status).toBe("inactive");

    // Deactivated rows leave the lists (admission pickers) but stay readable
    // by id for the enrollments and documents that point at them (hard rule 2).
    const after = await listAt(U().adminA);
    expect(after).not.toContain(admitted.id);
    const direct = await callerOf(studentByIdRouter, U().adminA).probe({
      organizationId: world.orgAId,
      id: admitted.id,
    });
    expect(direct.id).toBe(admitted.id);
  });
});


// --- attendance: the marking flow (Phase 3, C7) -------------------------------

/**
 * Weekdays (Mon-Fri) in an inclusive ISO range, computed in UTC — the same
 * walk the calendar generator uses, so the summary's expected working days
 * come from the same arithmetic rather than a hardcoded constant.
 */
function weekdaysIn(startIso: string, endIso: string): number {
  let count = 0;
  const cursor = new Date(`${startIso}T00:00:00Z`);
  const end = new Date(`${endIso}T00:00:00Z`);
  while (cursor <= end) {
    const weekday = cursor.getUTCDay();
    if (weekday >= 1 && weekday <= 5) count++;
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return count;
}

describe("attendance — the marking flow", () => {
  // July 2025: the 1st is a Tuesday. All dates below are weekdays unless
  // named otherwise, and none collides with the fixture holiday (07-03).
  const D = {
    // Only the daily happy-path test writes this date, and it never sends a
    // reason — so the null-reason assertion holds on every run.
    working: "2025-07-14",
    holiday: "2025-07-03",
    unmarked: "2024-08-15", // a date of the CLOSED year — no calendar row for the current year
    reasonDay: "2025-07-04",
    snapshotOld: "2025-07-07",
    snapshotNew: "2025-07-08",
    periodDayA: "2025-07-09",
    periodDayB: "2025-07-10",
    guardDay: "2025-07-11",
  };

  const mark = (userId: string, input: Record<string, unknown>) =>
    callerOf(attendanceMarkRouter, userId).probe({
      organizationId: world.orgAId,
      ...input,
    });

  const readDay = (userId: string, sectionId: string, date: string) =>
    callerOf(attendanceStatusRouter, userId).probe({
      organizationId: world.orgAId,
      schoolId: world.schoolA1Id,
      sectionId,
      date,
    });

  it("the calendar gate refuses a holiday, worded", async () => {
    await expectTrpcError(
      mark(U().teacherC6, {
        sectionId: world.section6aId,
        date: D.holiday,
        entries: [{ studentId: world.ownedStudentId, status: "present" }],
      }),
      "BAD_REQUEST",
      "That date is a holiday — attendance cannot be marked on it.",
    );
  });

  it("the calendar gate refuses a date the calendar does not describe", async () => {
    // Strict by design: 2024-08-15 belongs to the CLOSED year. Since ADR-069
    // the session check refuses it before the calendar lookup does.
    await expectTrpcError(
      mark(U().teacherC6, {
        sectionId: world.section6aId,
        date: D.unmarked,
        entries: [{ studentId: world.ownedStudentId, status: "present" }],
      }),
      "BAD_REQUEST",
      "2024-08-15 is outside this session (2025-04-01 to 2026-03-31). Attendance can only be marked inside the session.",
    );
  });

  it("daily marking writes the record, snapshots the section, derives directly", async () => {
    const res = await mark(U().teacherC6, {
      sectionId: world.section6aId,
      date: D.working,
      entries: [{ studentId: world.ownedStudentId, status: "present" }],
    });
    expect(res).toEqual({ marked: 1 });

    const [record] = await db
      .select()
      .from(attendanceRecords)
      .where(
        and(
          eq(attendanceRecords.studentId, world.ownedStudentId),
          eq(attendanceRecords.date, D.working),
        ),
      );
    expect(record!.sectionId).toBe(world.section6aId);
    expect(record!.classId).toBe(world.class6Id);
    expect(record!.status).toBe("present");
    expect(record!.markedBy).toBe(U().teacherC6);
    expect(record!.correctionReason).toBeNull();

    const day = await readDay(U().subjectS6A, world.section6aId, D.working);
    expect(day).toHaveLength(1);
    expect(day[0].status).toBe("present");
    expect(day[0].derivationMode).toBe("direct");
    expect(day[0].periodsPresent).toBeNull();
  });

  it("marking a student who is not on the roster is refused, worded", async () => {
    // ITG-0002 is ADMITTED with no section — not on 6-A's roster.
    await expectTrpcError(
      mark(U().teacherC6, {
        sectionId: world.section6aId,
        date: D.working,
        entries: [{ studentId: world.ungrantedStudentId, status: "present" }],
      }),
      "BAD_REQUEST",
      "One of the students marked is not on this section's roster. Attendance can only be marked for the section's own students.",
    );
  });

  it("the reason convention: stored when sent, preserved when not (ADR-030)", async () => {
    await mark(U().teacherC6, {
      sectionId: world.section6aId,
      date: D.reasonDay,
      entries: [
        { studentId: world.ownedStudentId, status: "absent", correctionReason: "Left school early" },
      ],
    });
    const [withReason] = await db
      .select()
      .from(attendanceRecords)
      .where(
        and(
          eq(attendanceRecords.studentId, world.ownedStudentId),
          eq(attendanceRecords.date, D.reasonDay),
        ),
      );
    expect(withReason!.correctionReason).toBe("Left school early");
    // Who first marked it; `updatedBy` is for an edit, checked below.
    expect(withReason!.markedBy).toBe(U().teacherC6);

    // A reason-less re-mark must NOT wipe the stored note — the don't-wipe
    // micro-rule the marking service owns.
    await mark(U().teacherC6, {
      sectionId: world.section6aId,
      date: D.reasonDay,
      entries: [{ studentId: world.ownedStudentId, status: "present" }],
    });
    const [preserved] = await db
      .select()
      .from(attendanceRecords)
      .where(
        and(
          eq(attendanceRecords.studentId, world.ownedStudentId),
          eq(attendanceRecords.date, D.reasonDay),
        ),
      );
    expect(preserved!.status).toBe("present");
    expect(preserved!.correctionReason).toBe("Left school early");
    expect(preserved!.updatedBy).toBe(U().teacherC6);
  });

  it("the snapshot pin: a transfer re-homes NEW marks, never the old rows", async () => {
    await mark(U().teacherC6, {
      sectionId: world.section6aId,
      date: D.snapshotOld,
      entries: [{ studentId: world.ownedStudentId, status: "present" }],
    });

    // The product's mid-year transfer does not exist yet (section_transfer_log
    // is a recorded deferral) — the FIXTURE performs the move the service
    // refuses, which is exactly the situation the snapshot rule exists for.
    await db
      .update(studentEnrollments)
      .set({ sectionId: world.section6bId })
      .where(eq(studentEnrollments.id, world.enrollmentOwnedId));

    try {
      await mark(U().teacherC6, {
        sectionId: world.section6bId,
        date: D.snapshotNew,
        entries: [{ studentId: world.ownedStudentId, status: "present" }],
      });

      const rows = await db
        .select()
        .from(attendanceRecords)
        .where(eq(attendanceRecords.studentId, world.ownedStudentId));
      const oldDay = rows.find((r) => r.date === D.snapshotOld);
      const newDay = rows.find((r) => r.date === D.snapshotNew);
      expect(oldDay?.sectionId).toBe(world.section6aId);
      expect(newDay?.sectionId).toBe(world.section6bId);
    } finally {
      // Repair the fixture: the world's other assertions presuppose 6-A.
      await db
        .update(studentEnrollments)
        .set({ sectionId: world.section6aId })
        .where(eq(studentEnrollments.id, world.enrollmentOwnedId));
    }
  });

  it("the double-mark guard: a second daily row is unrepresentable; a period-wise pair is not", async () => {
    // Raw inserts, deliberately NOT through the service: the service upserts,
    // so only the database guard stands between two same-day rows. This is
    // the suite-level mirror of db:verify's expression-index proof.
    const base = {
      organizationId: world.orgAId,
      schoolId: world.schoolA1Id,
      studentId: world.ownedStudentId,
      academicYearId: world.currentYearAId,
      date: D.guardDay,
      classId: world.class6Id,
      sectionId: world.section6aId,
      status: "present" as const,
      markedBy: U().adminA,
    };

    // Drizzle wraps the driver's error, so the guard's constraint name is
    // read by walking the cause chain — the same walk translateErrors does.
    const expectGuardRejection = async (p: Promise<unknown>) => {
      let current: unknown;
      try {
        await p;
      } catch (error) {
        current = error;
      }
      let found = false;
      let message = "insert was ACCEPTED but should have been rejected";
      while (current) {
        const err = current as { message?: string; constraint_name?: string; cause?: unknown };
        if (err.constraint_name === "attendance_records_student_day_period_uq") {
          found = true;
          message = err.message ?? "";
          break;
        }
        if (err.message?.includes("attendance_records_student_day_period_uq")) {
          found = true;
          message = err.message;
          break;
        }
        current = err.cause;
      }
      expect(found, message).toBe(true);
    };

    await db
      .insert(attendanceRecords)
      .values({ ...base, periodId: null })
      .onConflictDoNothing();
    await expectGuardRejection(
      db.insert(attendanceRecords).values({ ...base, periodId: null, status: "absent" }),
    );

    // Bare ON CONFLICT DO NOTHING (no inference target): the guard is an
    // expression index, and a re-run's rows already exist — the setup
    // tolerates them while the rejection assertions below still bite.
    await db
      .insert(attendanceRecords)
      .values({ ...base, periodId: world.periodA1P1Id })
      .onConflictDoNothing();
    await db
      .insert(attendanceRecords)
      .values({ ...base, periodId: world.periodA1P2Id })
      .onConflictDoNothing();
    await expectGuardRejection(
      db
        .insert(attendanceRecords)
        .values({ ...base, periodId: world.periodA1P1Id, status: "absent" }),
    );
  });

  it("period-wise derivation: homeroom_authoritative, with the first-period fallback", async () => {
    await callerOf(attendancePolicyRouter, U().adminA).probe({
      organizationId: world.orgAId,
      schoolId: world.schoolA1Id,
      data: {
        markingMode: "period_wise",
        dailyStatusRule: "homeroom_authoritative",
        thresholdPercentage: null,
        lateArrivalMinutes: 15,
      },
    });

    // No homeroom period is defined on 6-A — the day's FIRST period decides.
    await mark(U().subjectS6A, {
      sectionId: world.section6aId,
      date: D.periodDayA,
      periodId: world.periodA1P1Id,
      entries: [{ studentId: world.ownedStudentId, status: "late" }],
    });

    const day = await readDay(U().subjectS6A, world.section6aId, D.periodDayA);
    expect(day).toHaveLength(1);
    expect(day[0].status).toBe("late");
    expect(day[0].derivationMode).toBe("homeroom_authoritative");
    expect(day[0].periodsPresent).toBeNull();
  });

  it("period-wise derivation: threshold_percentage weighs the whole day", async () => {
    await callerOf(attendancePolicyRouter, U().adminA).probe({
      organizationId: world.orgAId,
      schoolId: world.schoolA1Id,
      data: {
        markingMode: "period_wise",
        dailyStatusRule: "threshold_percentage",
        thresholdPercentage: 50,
        lateArrivalMinutes: 15,
      },
    });

    const markPeriod = (periodId: string, status: "present" | "absent") =>
      mark(U().subjectS6A, {
        sectionId: world.section6aId,
        date: D.periodDayB,
        periodId,
        entries: [{ studentId: world.ownedStudentId, status }],
      });

    // Normalize the day first — both periods explicitly absent — so the
    // assertions below hold on a re-run regardless of prior state.
    await markPeriod(world.periodA1P1Id, "absent");
    await markPeriod(world.periodA1P2Id, "absent");
    let day = await readDay(U().subjectS6A, world.section6aId, D.periodDayB);
    expect(day[0].status).toBe("absent");
    expect(day[0].periodsPresent).toBe(0);
    expect(day[0].periodsTotal).toBe(2);

    // 1 of 2 = 50% — exactly at the threshold counts as present.
    await markPeriod(world.periodA1P1Id, "present");
    day = await readDay(U().subjectS6A, world.section6aId, D.periodDayB);
    expect(day[0].status).toBe("present");
    expect(day[0].periodsPresent).toBe(1);
    expect(day[0].periodsTotal).toBe(2);

    // 2 of 2 → present with the counts filled.
    await markPeriod(world.periodA1P2Id, "present");
    day = await readDay(U().subjectS6A, world.section6aId, D.periodDayB);
    expect(day[0].status).toBe("present");
    expect(day[0].periodsPresent).toBe(2);
    expect(day[0].periodsTotal).toBe(2);
  });

  it("mode mismatch is refused both ways, and the fixture policy is restored", async () => {
    // Still period-wise from the previous test: a mark without a period is
    // refused.
    await expectTrpcError(
      mark(U().subjectS6A, {
        sectionId: world.section6aId,
        date: D.periodDayA,
        entries: [{ studentId: world.ownedStudentId, status: "present" }],
      }),
      "BAD_REQUEST",
      "Choose the period this attendance is for.",
    );

    // Restore daily mode — the world does this too, but the sooner the
    // shared policy is back, the smaller the blast radius of a failure.
    await callerOf(attendancePolicyRouter, U().adminA).probe({
      organizationId: world.orgAId,
      schoolId: world.schoolA1Id,
      data: {
        markingMode: "daily",
        dailyStatusRule: "homeroom_authoritative",
        thresholdPercentage: null,
        lateArrivalMinutes: 15,
      },
    });

    // Daily mode: naming a period is refused.
    await expectTrpcError(
      mark(U().teacherC6, {
        sectionId: world.section6aId,
        date: D.working,
        periodId: world.periodA1P1Id,
        entries: [{ studentId: world.ownedStudentId, status: "present" }],
      }),
      "BAD_REQUEST",
      "This branch marks daily attendance — attendance is marked for the whole day, not per period.",
    );
  });

  it("who may mark: expired and revoked are FORBIDDEN; a foreign org is refused at the node", async () => {
    for (const userId of [U().expiredT, U().revokedT]) {
      await expectTrpcError(
        mark(userId, {
          sectionId: world.section6aId,
          date: D.working,
          entries: [{ studentId: world.ownedStudentId, status: "present" }],
        }),
        "FORBIDDEN",
        "Missing permission: attendance:create",
      );
    }

    // Org B's admin holds attendance:create in HIS org; addressing org A's
    // section fails at the node gate — the wrong-tenant 403.
    await expectTrpcError(
      callerOf(attendanceMarkRouter, U().adminB).probe({
        organizationId: world.orgBId,
        sectionId: world.section6aId,
        date: D.working,
        entries: [{ studentId: world.ownedStudentId, status: "present" }],
      }),
      "FORBIDDEN",
    );
  });

  it("the no-widening crown: a section teacher sees her section's day, never the neighbour's", async () => {
    // Setup: the neighbour section's day gets ROWS — an empty 6-B would make
    // every denial below vacuous. The org admin marks 6-B's own student.
    await mark(U().adminA, {
      sectionId: world.section6bId,
      date: D.working,
      entries: [{ studentId: world.section6bStudentId, status: "absent" }],
    });

    // The 6-A section teacher, addressing 6-B's day: the BUILDER clips her
    // grants to the addressed subtree, finds nothing reaching 6-B, and
    // refuses — the permissive list's zero-scopes answer (ADR-017). The
    // service's own four-column filter is the second layer behind it.
    await expectTrpcError(
      readDay(U().subjectS6A, world.section6bId, D.working),
      "FORBIDDEN",
      "A role you hold has attendance:read but not at this section.",
    );

    // Her own section's day is exactly hers.
    const hers = await readDay(U().subjectS6A, world.section6aId, D.working);
    expect(hers).toHaveLength(1);
    expect(hers[0].studentId).toBe(world.ownedStudentId);

    // The CLASS teacher spans both sections of her class — that is her
    // scope, not a leak.
    const classWide = await readDay(U().teacherC6, world.section6bId, D.working);
    expect(classWide).toHaveLength(1);
    expect(classWide[0].studentId).toBe(world.section6bStudentId);
  });

  it("the summary counts the calendar, not the marks", async () => {
    // Working days are CALENDAR TRUTH: weekdays minus the fixture holiday —
    // regardless of how few days anyone was marked on.
    // ADR-081: the year counts from the first day the school marked anyone.
    const [firstMark] = await db
      .select({ date: min(dailyAttendanceStatus.date) })
      .from(dailyAttendanceStatus)
      .where(
        and(
          eq(dailyAttendanceStatus.schoolId, world.schoolA1Id),
          eq(dailyAttendanceStatus.academicYearId, world.currentYearAId),
        ),
      );
    const yearStart = countingStart("2025-04-01", firstMark?.date ?? null);
    const expectedYearWorking =
      weekdaysIn(yearStart, "2026-03-31") - (yearStart <= "2025-07-03" ? 1 : 0);
    const julyStart = yearStart > "2025-07-01" ? yearStart : "2025-07-01";
    const expectedJulyWorking =
      weekdaysIn(julyStart, "2025-07-31") - (julyStart <= "2025-07-03" ? 1 : 0);

    // The section teacher's summary read is scoped through the ENROLLMENT
    // join: her section's students only, even though the summary table has
    // no section column of its own. 6-B's student has rows by now — the
    // discriminator is live.
    const summaries = await callerOf(attendanceSummaryRouter, U().subjectS6A).probe({
      organizationId: world.orgAId,
      schoolId: world.schoolA1Id,
      academicYearId: world.currentYearAId,
    });
    expect(summaries.length).toBeGreaterThan(0);
    expect(
      summaries.every((s: { studentId: string }) => s.studentId === world.ownedStudentId),
    ).toBe(true);

    const monthly = summaries.find(
      (s: { periodType: string; month: number | null }) =>
        s.periodType === "monthly" && s.month === 7,
    );
    expect(monthly).toBeDefined();
    expect(monthly!.workingDays).toBe(expectedJulyWorking);

    // The status counts are computed from the authoritative layer, not
    // assumed — the pin is that the summary MATCHES the status rows.
    const statusRows = await db
      .select()
      .from(dailyAttendanceStatus)
      .where(
        and(
          eq(dailyAttendanceStatus.studentId, world.ownedStudentId),
          eq(dailyAttendanceStatus.academicYearId, world.currentYearAId),
        ),
      );
    const july = statusRows.filter((r) => r.date.startsWith("2025-07"));
    expect(monthly!.daysPresent).toBe(july.filter((r) => r.status === "present").length);
    expect(monthly!.daysAbsent).toBe(july.filter((r) => r.status === "absent").length);
    expect(monthly!.daysLate).toBe(july.filter((r) => r.status === "late").length);

    // The annual row exists, and the percentage is the DATABASE's generated
    // column — attended/working, rounded to two decimals. The fixture
    // school's policy counts late as attended (the default, ADR-061).
    const annual = summaries.find((s: { periodType: string }) => s.periodType === "annual");
    expect(annual).toBeDefined();
    expect(annual!.workingDays).toBe(expectedYearWorking);
    expect(annual!.daysAttended).toBe(annual!.daysPresent + annual!.daysLate);
    const expectedPct =
      Math.round((annual.daysAttended / annual.workingDays) * 100 * 100) / 100;
    expect(Number(annual.attendancePercentage)).toBeCloseTo(expectedPct, 2);
  });
});
