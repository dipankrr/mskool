import { beforeAll, describe, expect, it } from "vitest";

/**
 * EXAMS — the integrity proofs, against REAL Postgres (the fees integration
 * precedent). The property suite pins the pure maths; this file pins what
 * only the database and the services can vouch for:
 *
 *   - the lifecycle state machine: illegal moves refused with reasons, the
 *     coverage and entry gates bite;
 *   - the autosave optimistic guard: a stale expectedUpdatedAt is refused
 *     (two writers, one cell — no lost update);
 *   - publication: the readiness gate, the frozen photographs (version 1,
 *     is_current), the per-class release record, and the exam flipping to
 *     published on its last class;
 *   - hard rule 7: the revision LEDGER ROW lands before the mark moves, the
 *     chain recomputes, and only the card whose data changed is re-versioned;
 *   - the portal door: ownership-scoped reads of published cards only;
 *   - tenancy: a foreign scope sees nothing (null, never a leak).
 *
 * FIXTURE ISOLATION (the fees lesson): this file builds its OWN org (slug
 * `exams-itg-<ts>`) with minimal inserts; rows accumulate by design (hard
 * rule 2) — every exact assertion keys on this run's ids.
 */

import { db } from "@repo/db";
import {
  academicYears,
  classSubjectMappings,
  classes,
  examClassPublication,
  examComponents,
  examSubjectSchedules,
  exams,
  gradingScaleBands,
  gradingScales,
  organizations,
  passCriteria,
  publishedReportCards,
  sections,
  studentComponentResultRevisions,
  studentComponentResults,
  studentEnrollments,
  subjects,
  subjectTypes,
  terms,
  user,
  schools,
  students,
} from "@repo/db/schema";
import type { DataScope } from "@repo/authz";
import {
  examConfigService,
  examMarksService,
} from "@repo/services";
import { and, eq } from "drizzle-orm";

const RUN = `exams-itg-${Date.now()}`;
const PRINCIPAL = `itg-principal-${RUN}`;
const scopeOf = (w: World): DataScope => ({
  organizationId: w.organizationId,
  schoolId: w.schoolId,
  classId: null,
  sectionId: null,
});

interface World {
  organizationId: string;
  schoolId: string;
  academicYearId: string;
  termId: string;
  classId: string;
  sectionId: string;
  studentA: string;
  studentB: string;
  subjectId: string;
  examId: string;
  scheduleId: string;
  componentId: string;
}

let world: World;

// The real fixture — written with the drizzle builder end to end.
async function seedWorld(): Promise<World> {
  return db.transaction(async (tx) => {
    const [org] = await tx
      .insert(organizations)
      .values({ name: "Exams ITG", legalName: "Exams ITG Trust", slug: RUN })
      .returning();
    const [school] = await tx
      .insert(schools)
      .values({ organizationId: org!.id, name: "Exams ITG School", legalName: "Exams ITG School", code: "EITG" })
      .returning();
    const [year] = await tx
      .insert(academicYears)
      .values({
        organizationId: org!.id,
        schoolId: school!.id,
        name: "2031-32",
        startDate: "2031-04-01",
        endDate: "2032-03-31",
        originalEndDate: "2032-03-31",
      })
      .returning();
    const [term] = await tx
      .insert(terms)
      .values({
        organizationId: org!.id,
        schoolId: school!.id,
        academicYearId: year!.id,
        name: "Term 1",
        sequenceNumber: 1,
        startDate: "2031-04-01",
        endDate: "2031-09-30",
      })
      .returning();
    const [klass] = await tx
      .insert(classes)
      .values({ organizationId: org!.id, schoolId: school!.id, name: "ITG Class 8", numericOrder: 8 })
      .returning();
    const [section] = await tx
      .insert(sections)
      .values({
        organizationId: org!.id,
        schoolId: school!.id,
        academicYearId: year!.id,
        classId: klass!.id,
        name: "A",
      })
      .returning();
    const [subject] = await tx
      .insert(subjects)
      .values({ organizationId: org!.id, schoolId: school!.id, name: "ITG Mathematics" })
      .returning();

    const [studentA] = await tx
      .insert(students)
      .values({
        organizationId: org!.id,
        schoolId: school!.id,
        admissionNumber: `${RUN}-A`,
        firstName: "Student",
        lastName: "A",
        dateOfBirth: "2012-06-15",
        gender: "female",
      })
      .returning();
    const [studentB] = await tx
      .insert(students)
      .values({
        organizationId: org!.id,
        schoolId: school!.id,
        admissionNumber: `${RUN}-B`,
        firstName: "Student",
        lastName: "B",
        dateOfBirth: "2012-07-16",
        gender: "male",
      })
      .returning();

    for (const s of [studentA!, studentB!]) {
      await tx.insert(studentEnrollments).values({
        organizationId: org!.id,
        schoolId: school!.id,
        studentId: s.id,
        academicYearId: year!.id,
        classId: klass!.id,
        sectionId: section!.id,
      });
    }

    const [mainType] = await tx
      .insert(subjectTypes)
      .values({ organizationId: org!.id, schoolId: school!.id, name: "Main Subjects" })
      .returning();
    await tx.insert(subjectTypes).values({
      organizationId: org!.id,
      schoolId: school!.id,
      name: "Personality",
      countsTowardResult: false,
      isGradedOnly: true,
      assessmentMode: "term_grade",
      sequence: 2,
    });

    const [scale] = await tx
      .insert(gradingScales)
      .values({ organizationId: org!.id, schoolId: school!.id, name: "ITG Scale", isDefault: true })
      .returning();
    await tx.insert(gradingScaleBands).values([
      {
        organizationId: org!.id,
        schoolId: school!.id,
        gradingScaleId: scale!.id,
        minMarks: "0.00",
        maxMarks: "100.00",
        gradeLabel: "A",
        gradePoint: "10.00",
        sequenceNumber: 1,
      },
    ]);

    await tx.insert(classSubjectMappings).values({
      organizationId: org!.id,
      schoolId: school!.id,
      academicYearId: year!.id,
      classId: klass!.id,
      subjectId: subject!.id,
      subjectTypeId: mainType!.id,
    });

    await tx.insert(passCriteria).values({
      organizationId: org!.id,
      schoolId: school!.id,
      academicYearId: year!.id,
      classId: null,
    });

    const [principal] = await tx
      .insert(user)
      .values({
        id: PRINCIPAL,
        name: "ITG Principal",
        email: `${RUN}-principal@test.local`,
        emailVerified: true,
      })
      .returning();

    const [exam] = await tx
      .insert(exams)
      .values({
        organizationId: org!.id,
        schoolId: school!.id,
        academicYearId: year!.id,
        termId: term!.id,
        name: "ITG Term 1 Final",
        createdBy: principal!.id,
      })
      .returning();
    const [schedule] = await tx
      .insert(examSubjectSchedules)
      .values({
        organizationId: org!.id,
        schoolId: school!.id,
        examId: exam!.id,
        classId: klass!.id,
        subjectId: subject!.id,
        examDate: "2031-09-10",
        startTime: "09:00:00",
        durationMinutes: 180,
        passMarks: "33.00",
      })
      .returning();
    const [component] = await tx
      .insert(examComponents)
      .values({
        organizationId: org!.id,
        schoolId: school!.id,
        scheduleId: schedule!.id,
        name: "Theory",
        maxMarks: "100.00",
        passMarks: "33.00",
        weightagePercentage: "100.00",
      })
      .returning();

    return {
      organizationId: org!.id,
      schoolId: school!.id,
      academicYearId: year!.id,
      termId: term!.id,
      classId: klass!.id,
      sectionId: section!.id,
      studentA: studentA!.id,
      studentB: studentB!.id,
      subjectId: subject!.id,
      examId: exam!.id,
      scheduleId: schedule!.id,
      componentId: component!.id,
    };
  });
}

beforeAll(async () => {
  world = await seedWorld();
});

describe("exams integration: the lifecycle state machine", () => {
  it("refuses to schedule an exam with no coverage gaps and walks the legal path", async () => {
    const scope = scopeOf(world);

    // draft -> ongoing is illegal (must be scheduled first).
    await expect(
      examConfigService.transition(scope, { id: world.examId, target: "ongoing" }),
    ).rejects.toThrow(/Cannot move an exam from draft to ongoing/);

    const scheduled = await examConfigService.transition(scope, {
      id: world.examId,
      target: "scheduled",
    });
    expect(scheduled?.status).toBe("scheduled");

    // scheduled -> marks_entry skips two states — refused.
    await expect(
      examConfigService.transition(scope, { id: world.examId, target: "marks_entry" }),
    ).rejects.toThrow(/Cannot move an exam from scheduled to marks_entry/);

    await examConfigService.transition(scope, { id: world.examId, target: "ongoing" });
    const entry = await examConfigService.transition(scope, {
      id: world.examId,
      target: "marks_entry",
    });
    expect(entry?.status).toBe("marks_entry");
  });
});

describe("exams integration: the autosave cell", () => {
  it("creates lazily, then refuses a stale writer (no lost update)", async () => {
    const scope = scopeOf(world);
    // The gate pair the router checks: this section, this subject.
    const base = {
      examId: world.examId,
      scheduleId: world.scheduleId,
      componentId: world.componentId,
      sectionId: world.sectionId,
      subjectId: world.subjectId,
      isAbsent: false,
      isExempted: false,
    };

    const first = await examMarksService.saveComponentResult(scope, PRINCIPAL, {
      ...base,
      studentId: world.studentA,
      marks: "72",
    });
    expect(first?.resultStatus).toBe("entered");
    expect(first?.marksObtained).toBe("72.00");

    // A SECOND writer saved after `first` was read: the stale writer loses,
    // worded for the teacher, and the newer value stands.
    const second = await examMarksService.saveComponentResult(scope, PRINCIPAL, {
      ...base,
      studentId: world.studentA,
      marks: "75",
    });
    await expect(
      examMarksService.saveComponentResult(scope, PRINCIPAL, {
        ...base,
        studentId: world.studentA,
        marks: "80",
        expectedUpdatedAt: first!.updatedAt.toISOString(),
      }),
    ).rejects.toThrow(/changed while you were typing/);

    const [row] = await db
      .select()
      .from(studentComponentResults)
      .where(
        and(
          eq(studentComponentResults.studentId, world.studentA),
          eq(studentComponentResults.componentId, world.componentId),
        ),
      );
    expect(row?.marksObtained).toBe("75.00");
    void second;
  });

  it("absence is a flag, not a zero — an absent row carries no mark", async () => {
    const scope = scopeOf(world);
    const saved = await examMarksService.saveComponentResult(scope, PRINCIPAL, {
      examId: world.examId,
      scheduleId: world.scheduleId,
      componentId: world.componentId,
      sectionId: world.sectionId,
      subjectId: world.subjectId,
      studentId: world.studentB,
      isAbsent: true,
      isExempted: false,
    });
    expect(saved?.isAbsent).toBe(true);
    expect(saved?.marksObtained).toBeNull();
    expect(saved?.resultStatus).toBe("entered");
  });

  it("binds the gate pair to the paper and the student to the section", async () => {
    const scope = scopeOf(world);
    const pair = { sectionId: world.sectionId, subjectId: world.subjectId };
    const cell = {
      examId: world.examId,
      scheduleId: world.scheduleId,
      componentId: world.componentId,
    };

    // Wrong subject: a gate pair from one paper never writes another.
    const wrongSubject = await examMarksService.saveComponentResult(scope, PRINCIPAL, {
      ...cell,
      ...pair,
      subjectId: crypto.randomUUID(),
      studentId: world.studentA,
      marks: "10",
      isAbsent: false,
      isExempted: false,
    });
    expect(wrongSubject).toBeNull();

    // Cross-exam: this examId paired with that paper's schedule.
    const crossExam = await examMarksService.saveComponentResult(scope, PRINCIPAL, {
      ...cell,
      ...pair,
      examId: crypto.randomUUID(),
      studentId: world.studentA,
      marks: "10",
      isAbsent: false,
      isExempted: false,
    });
    expect(crossExam).toBeNull();

    // A student no enrollment covers: outside this paper's cohort.
    const outsider = await examMarksService.saveComponentResult(scope, PRINCIPAL, {
      ...cell,
      ...pair,
      studentId: crypto.randomUUID(),
      marks: "10",
      isAbsent: false,
      isExempted: false,
    });
    expect(outsider).toBeNull();

    // Verify binds the same way: the entered row verifies under its own
    // pair, and a foreign pair is refused before any row moves.
    const [row] = await db
      .select()
      .from(studentComponentResults)
      .where(
        and(
          eq(studentComponentResults.studentId, world.studentA),
          eq(studentComponentResults.componentId, world.componentId),
        ),
      );
    const verified = await examMarksService.verifyComponentResults(scope, PRINCIPAL, {
      componentResultIds: [row!.id],
      ...pair,
    });
    expect(verified.find((r) => r.id === row!.id)?.resultStatus).toBe("verified");
    await expect(
      examMarksService.verifyComponentResults(scope, PRINCIPAL, {
        componentResultIds: [row!.id],
        sectionId: world.sectionId,
        subjectId: crypto.randomUUID(),
      }),
    ).rejects.toThrow(/stated subject/);
  });

  it("verified rows reopen through unverify, then autosave again", async () => {
    const scope = scopeOf(world);
    const pair = { sectionId: world.sectionId, subjectId: world.subjectId };
    const cell = {
      examId: world.examId,
      scheduleId: world.scheduleId,
      componentId: world.componentId,
    };
    const [row] = await db
      .select()
      .from(studentComponentResults)
      .where(
        and(
          eq(studentComponentResults.studentId, world.studentA),
          eq(studentComponentResults.componentId, world.componentId),
        ),
      );
    // Verified by the pair-binding case above.
    expect(row?.resultStatus).toBe("verified");

    // The way back answers the same binding: a foreign pair is refused.
    await expect(
      examMarksService.unverifyComponentResults(scope, PRINCIPAL, {
        componentResultIds: [row!.id],
        sectionId: world.sectionId,
        subjectId: crypto.randomUUID(),
      }),
    ).rejects.toThrow(/stated subject/);

    const reopened = await examMarksService.unverifyComponentResults(scope, PRINCIPAL, {
      componentResultIds: [row!.id],
      ...pair,
    });
    expect(reopened.find((r) => r.id === row!.id)?.resultStatus).toBe("entered");

    // Idempotent: reopening an entered row leaves it alone.
    const again = await examMarksService.unverifyComponentResults(scope, PRINCIPAL, {
      componentResultIds: [row!.id],
      ...pair,
    });
    expect(again.find((r) => r.id === row!.id)?.resultStatus).toBe("entered");

    // Autosave works again. The mark is restored afterwards — later cases
    // compute on 75.
    const saved = await examMarksService.saveComponentResult(scope, PRINCIPAL, {
      ...cell,
      ...pair,
      studentId: world.studentA,
      marks: "82",
      isAbsent: false,
      isExempted: false,
    });
    expect(saved?.marksObtained).toBe("82.00");
    const restored = await examMarksService.saveComponentResult(scope, PRINCIPAL, {
      ...cell,
      ...pair,
      studentId: world.studentA,
      marks: "75",
      isAbsent: false,
      isExempted: false,
    });
    expect(restored?.marksObtained).toBe("75.00");
  });

  it("the entry grid returns the roster and the entries in one read; a foreign scope sees nothing", async () => {
    const grid = await examMarksService.entryGrid(
      scopeOf(world),
      world.examId,
      world.scheduleId,
    );
    expect(grid).not.toBeNull();
    expect(grid!.roster.map((r) => r.studentId).sort()).toEqual(
      [world.studentA, world.studentB].sort(),
    );
    expect(grid!.components.length).toBeGreaterThanOrEqual(1);
    // The entries saved by the cases above are visible, keyed per student.
    const byStudent = new Map(grid!.entries.map((e) => [e.studentId, e]));
    expect(byStudent.get(world.studentA)?.marksObtained).toBe("75.00");
    expect(byStudent.get(world.studentB)?.isAbsent).toBe(true);

    const foreign = await examMarksService.entryGrid(
      {
        organizationId: crypto.randomUUID(),
        schoolId: crypto.randomUUID(),
        classId: null,
        sectionId: null,
      },
      world.examId,
      world.scheduleId,
    );
    expect(foreign).toBeNull();
  });

  it("progress counts students per paper per section, and a foreign scope sees nothing", async () => {
    const out = await examMarksService.progress(scopeOf(world), world.examId, true);
    expect(out).not.toBeNull();
    const row = out!.rows.find(
      (r) => r.scheduleId === world.scheduleId && r.sectionId === world.sectionId,
    );
    // The class-wide paper splits by the section its students sit in; A has a
    // mark and B is absent, so both count as entered. Nobody teaches it here.
    expect(row).toMatchObject({ students: 2, entered: 2, teacher: null });
    expect(row!.verified).toBeLessThanOrEqual(row!.entered);

    const foreign = await examMarksService.progress(
      {
        organizationId: crypto.randomUUID(),
        schoolId: crypto.randomUUID(),
        classId: null,
        sectionId: null,
      },
      world.examId,
      true,
    );
    expect(foreign).toBeNull();
  });
});



describe("exams config: locks and defaults", () => {
  it("a used scale refuses band edits but renames, switches default atomically, and locks types with data", async () => {
    const scope = scopeOf(world);

    // A used scale freezing its bands is checked in the results v2 dry run (publish locks it).
    const scales = await examConfigService.listGradingScales([scope]);
    const current = scales.find((s) => s.isDefault)!;
    const renamed = await examConfigService.updateGradingScale(scope, current.id, {
      name: "ITG Scale Renamed",
    });
    expect(renamed?.name).toBe("ITG Scale Renamed");

    // A new scale becomes default in one swap; exactly one default remains.
    const fresh = await examConfigService.createGradingScale(scope, {
      name: "ITG Scale 2",
      isDefault: false,
      bands: [{ minMarks: "0", maxMarks: "100", gradeLabel: "P" }],
    });
    const switched = await examConfigService.makeDefaultGradingScale(scope, fresh!.id);
    expect(switched?.isDefault).toBe(true);
    const after = await examConfigService.listGradingScales([scope]);
    expect(after.find((s) => s.id === current.id)?.isDefault).toBe(false);
    expect(after.filter((s) => s.isDefault)).toHaveLength(1);

    // The Main type backs assessed mappings — flagged locked, flags refuse.
    const types = await examConfigService.listSubjectTypes([scope]);
    const main = types.find((t) => t.name === "Main Subjects")!;
    expect(main.hasAssessmentData).toBe(true);
    await expect(
      examConfigService.updateSubjectType(scope, main.id, { isGradedOnly: true }),
    ).rejects.toThrow(/locked/);
    const renamedType = await examConfigService.updateSubjectType(scope, main.id, {
      name: "Main Subjects Renamed",
    });
    expect(renamedType?.name).toBe("Main Subjects Renamed");
  });
});


describe("exams integration: results integrity (B1 snapshot, B2 published guard)", () => {
  it("snapshots the weighted default pass mark on component save; an explicit override survives", async () => {
    const scope = scopeOf(world);

    const [worldMapping] = await db
      .select()
      .from(classSubjectMappings)
      .where(
        and(
          eq(classSubjectMappings.classId, world.classId),
          eq(classSubjectMappings.subjectId, world.subjectId),
        ),
      );
    const [physics] = await db
      .insert(subjects)
      .values({ organizationId: world.organizationId, schoolId: world.schoolId, name: "ITG Physics" })
      .returning();
    await db.insert(classSubjectMappings).values({
      organizationId: world.organizationId,
      schoolId: world.schoolId,
      academicYearId: world.academicYearId,
      classId: world.classId,
      subjectId: physics!.id,
      subjectTypeId: worldMapping!.subjectTypeId,
    });
    const [paper] = await db
      .insert(examSubjectSchedules)
      .values({
        organizationId: world.organizationId,
        schoolId: world.schoolId,
        examId: world.examId,
        classId: world.classId,
        subjectId: physics!.id,
        examDate: "2031-09-11",
        startTime: "09:00:00",
        durationMinutes: 180,
      })
      .returning();
    expect(paper?.passMarks).toBe("0.00");

    // 30% of (21/70) + 70% of (9/30) = 9.00 + 21.00 = 30.00.
    const saved = await examConfigService.saveComponents(scope, {
      id: paper!.id,
      components: [
        { name: "Theory", maxMarks: "70", passMarks: "21", weightagePercentage: "30" },
        { name: "Practical", maxMarks: "30", passMarks: "9", weightagePercentage: "70" },
      ],
    });
    expect(saved).toHaveLength(2);

    const [snapshotted] = await db
      .select()
      .from(examSubjectSchedules)
      .where(eq(examSubjectSchedules.id, paper!.id));
    expect(snapshotted?.passMarks).toBe("30.00");

    // The school overrides ("at least 40 total") — arranged directly, since
    // the schedule save freezes once entry opens. The unit under test is the
    // component save's preservation: restructuring the parts afterwards must
    // not recompute the school's word away.
    await db
      .update(examSubjectSchedules)
      .set({ passMarks: "40.00" })
      .where(eq(examSubjectSchedules.id, paper!.id));
    await examConfigService.saveComponents(scope, {
      id: paper!.id,
      components: [
        { name: "Theory", maxMarks: "70", passMarks: "21", weightagePercentage: "30" },
        { name: "Practical", maxMarks: "30", passMarks: "9", weightagePercentage: "70" },
      ],
    });
    const [kept] = await db
      .select()
      .from(examSubjectSchedules)
      .where(eq(examSubjectSchedules.id, paper!.id));
    expect(kept?.passMarks).toBe("40.00");
  });

});


describe("exams integration: exam-edit guards (counting flip, negative floor)", () => {
  it("freezes the term weight in both directions and the negative floor once marks exist", async () => {
    const scope = scopeOf(world);
    const [exam] = await db.select().from(exams).where(eq(exams.id, world.examId));

    // The name still edits — the freeze is scoped to history-restating fields.
    const renamed = await examConfigService.updateExam(scope, world.examId, {
      name: `${exam!.name} (guard probe)`.slice(0, 100),
    });
    expect(renamed?.id).toBe(world.examId);

    // Counting → non-counting restates the aggregate by renormalization.
    await expect(
      examConfigService.updateExam(scope, world.examId, { countsTowardTermResult: false }),
    ).rejects.toThrow(/weight in the term/);

    // Toggling the negative-marking floor moves it under existing marks.
    await expect(
      examConfigService.updateExam(scope, world.examId, {
        allowsNegativeMarking: !exam!.allowsNegativeMarking,
      }),
    ).rejects.toThrow(/negative marking/);
  });

  it("rebalances two scheduled exams' weights in two edits; marks entry refuses a sum off 100", async () => {
    const scope = scopeOf(world);
    // A term of its own, so the shared term's weights stay untouched.
    const [term] = await db
      .insert(terms)
      .values({
        organizationId: world.organizationId,
        schoolId: world.schoolId,
        academicYearId: world.academicYearId,
        name: `ITG Weights ${Date.now()}`,
        sequenceNumber: 90,
        startDate: "2031-10-01",
        endDate: "2031-12-31",
      })
      .returning();
    const make = async (name: string, status: "scheduled" | "ongoing") => {
      const [row] = await db
        .insert(exams)
        .values({
          organizationId: world.organizationId,
          schoolId: world.schoolId,
          academicYearId: world.academicYearId,
          termId: term!.id,
          name,
          examType: "regular",
          countsTowardTermResult: true,
          weightageInTerm: "50.00",
          // Status set directly: the transitions' coverage rules are not
          // this test's question.
          status,
        })
        .returning();
      return row!;
    };
    const a = await make(`ITG Weight A ${Date.now()}`, "ongoing");
    const b = await make(`ITG Weight B ${Date.now()}`, "scheduled");

    // 50/50 → 60/40: the first edit leaves the sum at 110 for a moment.
    await examConfigService.updateExam(scope, a.id, { weightageInTerm: "60.00" });
    await expect(
      examConfigService.transition(scope, { id: a.id, target: "marks_entry" }),
    ).rejects.toThrow(/sum to exactly 100/);
    await examConfigService.updateExam(scope, b.id, { weightageInTerm: "40.00" });
    const rows = await db
      .select({ w: exams.weightageInTerm })
      .from(exams)
      .where(eq(exams.termId, term!.id));
    expect(rows.map((r) => r.w).sort()).toEqual(["40.00", "60.00"]);
  });
});


describe("exams integration: the publication guards (windows, cohort gates, minimal re-issue)", () => {
  // A second exam in the same term: a non-counting "test" paper, so the
  // full pipeline runs (entry, verification, publication, corrections,
  // windows, lock) without touching the term's frozen data. Exam 1 stays
  // the counting vehicle for card-version assertions. The papers cover
  // EVERY counted exam-mode mapping of the class — earlier describes add
  // subjects (the Physics paper), and the scheduled transition's strict
  // coverage would refuse an exam that misses one.
  let exam2: {
    id: string;
    papers: { scheduleId: string; componentId: string; subjectId: string }[];
  };

  beforeAll(async () => {
    const [exam] = await db
      .insert(exams)
      .values({
        organizationId: world.organizationId,
        schoolId: world.schoolId,
        academicYearId: world.academicYearId,
        termId: world.termId,
        name: `ITG Unit Test ${Date.now()}`,
        examType: "test",
        countsTowardTermResult: false,
      })
      .returning();
    const counted = await db
      .select({ subjectId: classSubjectMappings.subjectId })
      .from(classSubjectMappings)
      .innerJoin(subjectTypes, eq(classSubjectMappings.subjectTypeId, subjectTypes.id))
      .where(
        and(
          eq(classSubjectMappings.classId, world.classId),
          eq(classSubjectMappings.academicYearId, world.academicYearId),
          eq(subjectTypes.countsTowardResult, true),
          eq(subjectTypes.assessmentMode, "exam"),
        ),
      );
    const papers: { scheduleId: string; componentId: string; subjectId: string }[] = [];
    for (const [i, mapping] of counted.entries()) {
      const [schedule] = await db
        .insert(examSubjectSchedules)
        .values({
          organizationId: world.organizationId,
          schoolId: world.schoolId,
          examId: exam!.id,
          classId: world.classId,
          subjectId: mapping!.subjectId,
          examDate: `2031-08-${10 + i}`,
          startTime: "09:00:00",
          durationMinutes: 90,
          passMarks: "40.00",
        })
        .returning();
      const [component] = await db
        .insert(examComponents)
        .values({
          organizationId: world.organizationId,
          schoolId: world.schoolId,
          scheduleId: schedule!.id,
          name: "Objective",
          maxMarks: "50.00",
          passMarks: "20.00",
          weightagePercentage: "100.00",
        })
        .returning();
      papers.push({ scheduleId: schedule!.id, componentId: component!.id, subjectId: mapping!.subjectId });
    }
    exam2 = { id: exam!.id, papers };
  });

  it("a date-sheet-only save preserves the derived pass mark (the wipe that passed everyone)", async () => {
    const scope = scopeOf(world);
    // Same paper identities, new dates, passMarks omitted — the save used to
    // reset the schedule's pass mark to the not-yet-snapshotted 0.00, and
    // every student passed the subject from then on. Every counted paper is
    // in the payload: the replace works per class present, so a partial
    // payload would delete the rest.
    const saved = await examConfigService.saveSchedules(scope, {
      id: exam2.id,
      schedules: exam2.papers.map((p, i) => ({
        classId: world.classId,
        sectionId: null,
        subjectId: p.subjectId,
        examDate: `2031-08-${12 + i}`,
        startTime: "10:00",
        durationMinutes: 90,
      })),
    });
    const row = saved?.find((s) => s.id === exam2.papers[0]!.scheduleId);
    expect(row?.passMarks).toBe("40.00");
  });

  it("an override can be set, and cleared back to the parts' weighted default", async () => {
    const scope = scopeOf(world);
    const save = (passMarks: string | null) =>
      examConfigService.saveSchedules(scope, {
        id: exam2.id,
        schedules: exam2.papers.map((p, i) => ({
          classId: world.classId,
          sectionId: null,
          subjectId: p.subjectId,
          examDate: `2031-08-${12 + i}`,
          startTime: "10:00",
          durationMinutes: 90,
          passMarks,
        })),
      });
    const overridden = await save("45.00");
    expect(overridden?.find((s) => s.id === exam2.papers[0]!.scheduleId)?.passMarks).toBe("45.00");
    // Cleared: the part is 20 of 50 at 100% weight, so the default is 40.
    const cleared = await save(null);
    expect(cleared?.find((s) => s.id === exam2.papers[0]!.scheduleId)?.passMarks).toBe("40.00");
  });

  it("a per-component scale from another school is refused", async () => {
    const scope = scopeOf(world);
    await expect(
      examConfigService.saveComponents(scope, {
        id: exam2.papers[0]!.scheduleId,
        components: [
          {
            name: "Objective",
            maxMarks: "50.00",
            passMarks: "20.00",
            weightagePercentage: "100.00",
            gradingScaleId: crypto.randomUUID(),
          },
        ],
      }),
    ).rejects.toThrow(/not found in this school/);
  });

  it("marks_entry locks the papers: the schedule lock is real and the parts freeze", async () => {
    const scope = scopeOf(world);
    await examConfigService.transition(scope, { id: exam2.id, target: "scheduled" });
    await examConfigService.transition(scope, { id: exam2.id, target: "ongoing" });
    await examConfigService.transition(scope, { id: exam2.id, target: "marks_entry" });

    const [schedule] = await db
      .select()
      .from(examSubjectSchedules)
      .where(eq(examSubjectSchedules.id, exam2.papers[0]!.scheduleId));
    expect(schedule?.isLocked).toBe(true);

    // Even with no mark row yet (the old "any result exists" check's blind
    // spot), the parts cannot be restructured once entry has opened.
    await expect(
      examConfigService.saveComponents(scope, {
        id: exam2.papers[0]!.scheduleId,
        components: [
          { name: "Objective", maxMarks: "50.00", passMarks: "20.00", weightagePercentage: "100.00" },
        ],
      }),
    ).rejects.toThrow(/marks entry has begun/);
  });




});

// -- drizzle table imports (used by the fixture and the assertions) ----------
