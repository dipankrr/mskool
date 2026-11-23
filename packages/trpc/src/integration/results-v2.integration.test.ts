import { beforeAll, describe, expect, it } from "vitest";

/**
 * RESULTS v2 against real Postgres (ADR-079): class subject setup (parts,
 * a combined subject), an optional subject ticked per student, a named pass
 * rule, a saved term setup (weighted) and the default final, read back
 * through the result service. Its own org per run (nothing deleted, hard
 * rule 2), like the other exam integration tests.
 */

import type { DataScope } from "@repo/authz";
import { db } from "@repo/db";
import {
  academicYears,
  classSubjectMappings,
  classes,
  examComponents,
  examSubjectSchedules,
  exams,
  organizations,
  schools,
  sections,
  studentComponentResults,
  studentEnrollments,
  studentSubjectExceptionEvents,
  students,
  subjectTypes,
  subjects,
  terms,
  user,
} from "@repo/db/schema";
import { classSubjectSetupService, resultSetupService, resultsV2Service } from "@repo/services";
import { eq } from "drizzle-orm";

const RUN = `rv2-itg-${Date.now()}`;
const USER = `u-${RUN}`;

let scope: DataScope;
const ids: Record<string, string> = {};

beforeAll(async () => {
  await db.transaction(async (tx) => {
    const [org] = await tx.insert(organizations).values({ name: "Results v2", legalName: "Results v2 Trust", slug: RUN }).returning();
    const [school] = await tx.insert(schools).values({ organizationId: org!.id, name: "RV2 School", legalName: "RV2 School", code: "RV2" }).returning();
    const base = { organizationId: org!.id, schoolId: school!.id };
    const [year] = await tx.insert(academicYears).values({ ...base, name: "2038-39", startDate: "2038-04-01", endDate: "2039-03-31", originalEndDate: "2039-03-31" }).returning();
    const [term] = await tx.insert(terms).values({ ...base, academicYearId: year!.id, name: "Term 1", sequenceNumber: 1, startDate: "2038-04-01", endDate: "2038-09-30" }).returning();
    const [klass] = await tx.insert(classes).values({ ...base, name: "RV2 9", numericOrder: 9 }).returning();
    // Class 10 exists, so Class 9 is not the last class: its final reads Promoted, not Passed.
    await tx.insert(classes).values({ ...base, name: "RV2 10", numericOrder: 10 });
    const [sec] = await tx.insert(sections).values({ ...base, academicYearId: year!.id, classId: klass!.id, name: "A" }).returning();
    const [main] = await tx.insert(subjectTypes).values({ ...base, name: "Main Subjects" }).returning();
    await tx.insert(user).values({ id: USER, name: "RV2", email: `${RUN}@test.local`, emailVerified: true });
    const [ut] = await tx.insert(exams).values({ ...base, academicYearId: year!.id, termId: term!.id, name: "Unit Test", examType: "test", createdBy: USER }).returning();
    const [hy] = await tx.insert(exams).values({ ...base, academicYearId: year!.id, termId: term!.id, name: "Half-yearly", createdBy: USER }).returning();

    const subject = async (name: string, elective = false) => {
      const [s] = await tx.insert(subjects).values({ ...base, name: `${name} ${RUN}` }).returning();
      const [m] = await tx.insert(classSubjectMappings).values({ ...base, academicYearId: year!.id, classId: klass!.id, subjectId: s!.id, subjectTypeId: main!.id, isElective: elective }).returning();
      ids[name] = s!.id;
      ids[`${name}:m`] = m!.id;
      return s!.id;
    };
    for (const n of ["English", "Physics", "Chemistry", "Biology"]) await subject(n);
    await subject("Science");
    await subject("Computer", true);

    const paper = async (examId: string, name: string, date: string, max: string) => {
      const [p] = await tx.insert(examSubjectSchedules).values({ ...base, examId, classId: klass!.id, subjectId: ids[name]!, examDate: date, startTime: "09:00:00", durationMinutes: 90, passMarks: "33.00" }).returning();
      const [c] = await tx.insert(examComponents).values({ ...base, scheduleId: p!.id, name: "Written", maxMarks: max, passMarks: (Number(max) * 0.33).toFixed(2), weightagePercentage: "100.00" }).returning();
      return { schedule: p!.id, component: c!.id };
    };
    const papers: Record<string, { schedule: string; component: string }> = {};
    for (const n of ["English", "Physics", "Chemistry", "Biology", "Computer"]) {
      papers[`ut:${n}`] = await paper(ut!.id, n, "2038-05-10", "40.00");
      papers[`hy:${n}`] = await paper(hy!.id, n, "2038-09-10", "100.00");
    }

    const kid = async (key: string) => {
      const [s] = await tx.insert(students).values({ ...base, admissionNumber: `${RUN}-${key}`, firstName: key, lastName: "Itg", dateOfBirth: "2023-01-01", gender: "female" }).returning();
      await tx.insert(studentEnrollments).values({ ...base, studentId: s!.id, academicYearId: year!.id, classId: klass!.id, sectionId: sec!.id, enrollmentDate: "2038-04-01" });
      ids[key] = s!.id;
      return s!.id;
    };
    const riya = await kid("Riya");
    const arun = await kid("Arun");

    const mark = (studentId: string, exam: string, examId: string, subjectName: string, marks: string) => ({
      ...base,
      studentId,
      examId,
      scheduleId: papers[`${exam}:${subjectName}`]!.schedule,
      componentId: papers[`${exam}:${subjectName}`]!.component,
      marksObtained: marks,
    });
    await tx.insert(studentComponentResults).values([
      // Riya: UT 20/40 (50%), HY 80 → weighted 20/80 = 74 in English.
      mark(riya, "ut", ut!.id, "English", "20.00"),
      mark(riya, "hy", hy!.id, "English", "80.00"),
      mark(riya, "ut", ut!.id, "Physics", "20.00"),
      mark(riya, "hy", hy!.id, "Physics", "45.00"),
      mark(riya, "ut", ut!.id, "Chemistry", "20.00"),
      mark(riya, "hy", hy!.id, "Chemistry", "28.00"),
      mark(riya, "ut", ut!.id, "Biology", "20.00"),
      mark(riya, "hy", hy!.id, "Biology", "50.00"),
      mark(riya, "ut", ut!.id, "Computer", "40.00"),
      mark(riya, "hy", hy!.id, "Computer", "90.00"),
      // Arun doesn't take Computer; his Computer marks must not count.
      mark(arun, "ut", ut!.id, "English", "10.00"),
      mark(arun, "hy", hy!.id, "English", "30.00"),
      mark(arun, "ut", ut!.id, "Physics", "10.00"),
      mark(arun, "hy", hy!.id, "Physics", "30.00"),
      mark(arun, "ut", ut!.id, "Chemistry", "10.00"),
      mark(arun, "hy", hy!.id, "Chemistry", "30.00"),
      mark(arun, "ut", ut!.id, "Biology", "10.00"),
      mark(arun, "hy", hy!.id, "Biology", "30.00"),
    ]);

    scope = { organizationId: org!.id, schoolId: school!.id, classId: null, sectionId: null };
    Object.assign(ids, { year: year!.id, term: term!.id, klass: klass!.id, ut: ut!.id, hy: hy!.id });
  });
});

const read = (target: { kind: "term"; termId: string } | { kind: "final" } | { kind: "exam"; examId: string }) =>
  resultsV2Service.classResult(scope, { academicYearId: ids.year!, classId: ids.klass!, target });
const subj = (row: Awaited<ReturnType<typeof read>>["students"][number], name: string) => row.subjects.find((s) => s.subjectId === ids[name]);

describe("results v2 integration", () => {
  it("the default term is its last exam, out of each paper's own full marks", async () => {
    const v = await read({ kind: "term", termId: ids.term! });
    expect(v.result.isDefault).toBe(true);
    const riya = v.students.find((s) => s.studentId === ids.Riya)!;
    expect(subj(riya, "English")!.marks).toBe("80.00");
    // Optional Computer isn't ticked yet: nobody takes it.
    expect(subj(riya, "Computer")).toBeUndefined();
  });

  it("parts, a combined Science, and Computer ticked for Riya only", async () => {
    await classSubjectSetupService.saveParts(scope, USER, {
      mappingId: ids["Physics:m"]!,
      parts: [{ name: "Written", defaultMaxMarks: "100", defaultPassPercent: "33", mustPassOnOwn: false, gradingScaleId: null }],
    });
    await classSubjectSetupService.saveCombined(scope, USER, {
      mappingId: ids["Science:m"]!,
      combine: { method: "average", memberMappingIds: [ids["Physics:m"]!, ids["Chemistry:m"]!, ids["Biology:m"]!] },
    });
    await classSubjectSetupService.setStudentSubjects(scope, USER, {
      academicYearId: ids.year!,
      classId: ids.klass!,
      changes: [{ studentId: ids.Riya!, mappingId: ids["Computer:m"]!, takes: true }, { studentId: ids.Arun!, mappingId: ids["Computer:m"]!, takes: false }],
    });
    const events = await db.select().from(studentSubjectExceptionEvents).where(eq(studentSubjectExceptionEvents.mappingId, ids["Computer:m"]!));
    expect(events).toHaveLength(2);

    const choices = await classSubjectSetupService.studentSubjects(scope, { academicYearId: ids.year!, classId: ids.klass! });
    expect(choices.noOptionalPicked).toBe(1);

    const v = await read({ kind: "term", termId: ids.term! });
    const riya = v.students.find((s) => s.studentId === ids.Riya)!;
    const arun = v.students.find((s) => s.studentId === ids.Arun)!;
    expect(subj(riya, "Science")!.percent).toBe("41.00");
    expect(subj(riya, "Physics")!.counts).toBe(false);
    expect(subj(riya, "Computer")!.marks).toBe("90.00");
    expect(subj(arun, "Computer")).toBeUndefined();
  });

  it("a saved weighted term (UT 20, HY 80) and a named pass rule", async () => {
    const rule = await resultSetupService.applyPassRulePreset(scope, USER, "simple_33");
    await resultSetupService.saveSetup(scope, USER, {
      academicYearId: ids.year!,
      forClassId: null,
      kind: "term",
      termId: ids.term!,
      examId: null,
      choice: "weighted",
      lines: [
        { sources: [{ examId: ids.ut! }], best: null, partNames: null, weight: "20", mustPass: false },
        { sources: [{ examId: ids.hy! }], best: null, partNames: null, weight: "80", mustPass: false },
      ],
      display: "full_marks",
      rankBy: "percent",
      rankTies: "competition",
      showRank: true,
      passRuleId: rule.id,
      noPassFail: false,
      final: null,
    });
    const v = await read({ kind: "term", termId: ids.term! });
    expect(v.result.isDefault).toBe(false);
    const riya = v.students.find((s) => s.studentId === ids.Riya)!;
    // 50% × 0.2 + 80% × 0.8 = 74
    expect(subj(riya, "English")!.percent).toBe("74.00");
    expect(riya.passed).toBe(true);
    const arun = v.students.find((s) => s.studentId === ids.Arun)!;
    // 25% × 0.2 + 30% × 0.8 = 29: fails at 33.
    expect(subj(arun, "English")!.percent).toBe("29.00");
    expect(arun.passed).toBe(false);
    expect(riya.ranks.class).toBe(1);
  });

  it("saving the setup again replaces its lines, and the final defaults to the last term", async () => {
    const save = (choice: "average" | "add_up") =>
      resultSetupService.saveSetup(scope, USER, {
        academicYearId: ids.year!, forClassId: null, kind: "term", termId: ids.term!, examId: null, choice,
        lines: [
          { sources: [{ examId: ids.ut! }], best: null, partNames: null, weight: null, mustPass: false },
          { sources: [{ examId: ids.hy! }], best: null, partNames: null, weight: null, mustPass: false },
        ],
        display: "full_marks", rankBy: "percent", rankTies: "competition", showRank: true, passRuleId: null, noPassFail: false, final: null,
      });
    await save("add_up");
    const setup = await resultSetupService.getSetup(scope, { academicYearId: ids.year!, forClassId: null, kind: "term", termId: ids.term!, examId: null });
    expect(setup!.lines).toHaveLength(2);
    const riya = (await read({ kind: "term", termId: ids.term! })).students.find((s) => s.studentId === ids.Riya)!;
    // Add up: (20 + 80) / 140
    expect([subj(riya, "English")!.marks, subj(riya, "English")!.fullMarks]).toEqual(["100.00", "140.00"]);

    const final = await read({ kind: "final" });
    expect(final.result.isDefault).toBe(true);
    expect(final.students.find((s) => s.studentId === ids.Riya)!.outcome).toBe("promoted");
  });

  it("refuses a setup whose weights don't add up", async () => {
    await expect(
      resultSetupService.saveSetup(scope, USER, {
        academicYearId: ids.year!, forClassId: null, kind: "term", termId: ids.term!, examId: null, choice: "weighted",
        lines: [
          { sources: [{ examId: ids.ut! }], best: null, partNames: null, weight: "20", mustPass: false },
          { sources: [{ examId: ids.hy! }], best: null, partNames: null, weight: "70", mustPass: false },
        ],
        display: "full_marks", rankBy: "percent", rankTies: "competition", showRank: true, passRuleId: null, noPassFail: false, final: null,
      }),
    ).rejects.toThrow("The weights add up to 90, not 100.");
  });
});
