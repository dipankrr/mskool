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
  gradingScaleBands,
  gradingScales,
  organizations,
  schools,
  sections,
  publishedReportCards,
  publishedResultSheets,
  studentComponentResults,
  studentEnrollments,
  studentSubjectExceptionEvents,
  students,
  subjectParts,
  subjectTypes,
  subjects,
  terms,
  user,
} from "@repo/db/schema";
import { admitCardService, assignmentService, checkTermEntriesForPublish, classSubjectSetupService, examConfigService, examMarksService, marksBatchService, resultNotesService, resultSetupService, reportCardDesignsService, resultsPublishService, resultsV2Service, setCarriesTermGrades } from "@repo/services";
import { REPORT_CARD_STARTERS } from "@repo/contracts/report-card-starters";
import { renderReportCards, type RenderInput } from "@repo/contracts/report-card-render";
import { and, eq } from "drizzle-orm";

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
    Object.assign(ids, { year: year!.id, term: term!.id, klass: klass!.id, ut: ut!.id, hy: hy!.id, section: sec!.id });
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

describe("batch marks save", () => {
  it("saves good cells, refuses each bad one with its reason, in one call", async () => {
    const [exam] = await db.insert(exams).values({ organizationId: scope.organizationId, schoolId: scope.schoolId!, academicYearId: ids.year!, termId: ids.term!, name: "Batch test", status: "marks_entry", createdBy: USER }).returning();
    const [paper] = await db.insert(examSubjectSchedules).values({ organizationId: scope.organizationId, schoolId: scope.schoolId!, examId: exam!.id, classId: ids.klass!, subjectId: ids.English!, examDate: "2038-09-20", startTime: "09:00:00", durationMinutes: 60, passMarks: "16.50" }).returning();
    const [part] = await db.insert(examComponents).values({ organizationId: scope.organizationId, schoolId: scope.schoolId!, scheduleId: paper!.id, name: "Written", maxMarks: "50.00", passMarks: "16.50", weightagePercentage: "100.00" }).returning();
    const call = (cells: Parameters<typeof marksBatchService.saveBatch>[2]["cells"]) =>
      marksBatchService.saveBatch(scope, USER, { examId: exam!.id, scheduleId: paper!.id, sectionId: ids.section!, subjectId: ids.English!, cells });
    const cell = (studentId: string, o: Record<string, unknown>) => ({ componentId: part!.id, studentId, isAbsent: false, isExempted: false, isMedical: false, ...o });

    const first = await call([cell(ids.Riya!, { marks: "45" }), cell(ids.Arun!, { marks: "60" })]);
    expect(first.saved.map((s) => [s.studentId, s.marksObtained, s.resultStatus])).toEqual([[ids.Riya, "45.00", "entered"]]);
    expect(first.failed).toEqual([{ studentId: ids.Arun, componentId: part!.id, reason: "More than the full marks." }]);

    // Medical implies absent and clears the mark; a stale cell is refused.
    const second = await call([
      cell(ids.Arun!, { isMedical: true, marks: "10", remark: "Fever" }),
      cell(ids.Riya!, { marks: "46", expectedUpdatedAt: new Date(0).toISOString() }),
    ]);
    expect(second.saved).toHaveLength(1);
    expect(second.saved[0]).toMatchObject({ studentId: ids.Arun, isAbsent: true, isMedical: true, marksObtained: null, remark: "Fever" });
    expect(second.failed[0]!.reason).toBe("Someone else changed this mark. Refresh and type it again.");

    // A cell sent without a remark keeps the saved one; null clears it.
    const kept = await call([cell(ids.Arun!, { isMedical: true })]);
    expect(kept.saved[0]!.remark).toBe("Fever");
    const cleared = await call([cell(ids.Arun!, { isMedical: true, remark: null })]);
    expect(cleared.saved[0]!.remark).toBeNull();

    // A typed grade must be on the subject's scale (here the school default):
    // any case is taken as the scale's own label, a made-up one is refused.
    let [scale] = await db.select().from(gradingScales).where(and(eq(gradingScales.schoolId, scope.schoolId!), eq(gradingScales.isDefault, true)));
    if (!scale) {
      [scale] = await db.insert(gradingScales).values({ organizationId: scope.organizationId, schoolId: scope.schoolId!, name: `ITG scale ${Date.now()}`, isDefault: true }).returning();
      await db.insert(gradingScaleBands).values([
        { organizationId: scope.organizationId, schoolId: scope.schoolId!, gradingScaleId: scale!.id, minMarks: "50.00", maxMarks: "100.00", gradeLabel: "A", sequenceNumber: 1 },
        { organizationId: scope.organizationId, schoolId: scope.schoolId!, gradingScaleId: scale!.id, minMarks: "0.00", maxMarks: "49.99", gradeLabel: "B", sequenceNumber: 2 },
      ]);
    }
    const [band] = await db.select().from(gradingScaleBands).where(eq(gradingScaleBands.gradingScaleId, scale!.id)).limit(1);
    // English takes marks, so a grade is refused; as a grade-only subject it is read.
    const refused = await call([cell(ids.Arun!, { grade: band!.gradeLabel })]);
    expect(refused.failed[0]!.reason).toBe("This subject takes marks, not a grade.");
    const [mapping] = await db.select().from(classSubjectMappings).where(and(eq(classSubjectMappings.classId, ids.klass!), eq(classSubjectMappings.subjectId, ids.English!)));
    const [gradeType] = await db.insert(subjectTypes).values({ organizationId: scope.organizationId, schoolId: scope.schoolId!, name: `Grade only ${Date.now()}`, isGradedOnly: true, countsTowardResult: false }).returning();
    await db.update(classSubjectMappings).set({ subjectTypeId: gradeType!.id }).where(eq(classSubjectMappings.id, mapping!.id));
    const graded = await call([cell(ids.Arun!, { grade: band!.gradeLabel.toLowerCase() }), cell(ids.Riya!, { grade: "A1B2" })]);
    expect(graded.saved.map((r) => [r.studentId, r.gradeObtained])).toEqual([[ids.Arun, band!.gradeLabel]]);
    expect(graded.failed[0]!.reason).toMatch(/^That grade isn't on this subject's scale. Use one of: /);
    await db.update(classSubjectMappings).set({ subjectTypeId: mapping!.subjectTypeId }).where(eq(classSubjectMappings.id, mapping!.id));

    // A checked mark can't be changed by the batch.
    await db.update(studentComponentResults).set({ resultStatus: "verified" }).where(eq(studentComponentResults.componentId, part!.id));
    const third = await call([cell(ids.Riya!, { marks: "47" })]);
    expect(third.saved).toHaveLength(0);
    expect(third.failed[0]!.reason).toBe("This mark is checked. Uncheck it to change it.");
  });

  it("refuses a section that doesn't match the paper", async () => {
    await expect(
      marksBatchService.saveBatch(scope, USER, { examId: ids.hy!, scheduleId: "00000000-0000-4000-8000-000000000000", sectionId: ids.section!, subjectId: ids.English!, cells: [{ componentId: "00000000-0000-4000-8000-000000000000", studentId: ids.Riya!, isAbsent: false, isExempted: false, isMedical: false }] }),
    ).rejects.toThrow("That paper was not found.");
  });
});

describe("publish, re-issue, correct, lock", () => {
  it("publishes only on a matching digest, re-issues only changed cards, and locks", async () => {
    const base = { organizationId: scope.organizationId, schoolId: scope.schoolId! };
    const [exam] = await db.insert(exams).values({ ...base, academicYearId: ids.year!, termId: ids.term!, name: "Publish test", status: "under_verification", createdBy: USER }).returning();
    const [paper] = await db.insert(examSubjectSchedules).values({ ...base, examId: exam!.id, classId: ids.klass!, subjectId: ids.English!, examDate: "2038-09-25", startTime: "09:00:00", durationMinutes: 60, passMarks: "33.00" }).returning();
    const [part] = await db.insert(examComponents).values({ ...base, scheduleId: paper!.id, name: "Written", maxMarks: "100.00", passMarks: "33.00", weightagePercentage: "100.00" }).returning();
    const [riyaMark, arunMark] = await db.insert(studentComponentResults).values([
      { ...base, studentId: ids.Riya!, examId: exam!.id, scheduleId: paper!.id, componentId: part!.id, marksObtained: "70.00", resultStatus: "entered" },
      { ...base, studentId: ids.Arun!, examId: exam!.id, scheduleId: paper!.id, componentId: part!.id, marksObtained: "20.00", resultStatus: "entered" },
    ]).returning();
    const target = { kind: "exam" as const, examId: exam!.id };
    const view = () => resultsV2Service.classResult(scope, { academicYearId: ids.year!, classId: ids.klass!, target });
    const publish = (digest: string, reason?: string) => resultsPublishService.publish(scope, USER, { academicYearId: ids.year!, classId: ids.klass!, target, digest, reason: reason ?? null });

    const v1 = await view();
    expect(v1.publication.published).toBe(false);
    await expect(publish("not-the-digest")).rejects.toThrow("Marks or the rules changed after you opened this.");
    expect(await publish(v1.digest)).toEqual({ issued: 2, unchanged: 0 });
    const frozen = await db.select().from(studentComponentResults).where(eq(studentComponentResults.componentId, part!.id));
    expect(frozen.every((r) => r.resultStatus === "published")).toBe(true);

    // Nothing changed: publishing again issues nothing.
    const v2 = await view();
    expect([v2.publication.published, v2.publication.cardsDiffer]).toEqual([true, 0]);
    expect(await publish(v2.digest)).toEqual({ issued: 0, unchanged: 2 });

    // A correction: the ledger, then one card differs, then re-issue makes version 2 for Riya only.
    await resultsPublishService.correctMark(scope, USER, { componentResultId: riyaMark!.id, marks: "75.00", grade: null, isAbsent: false, isMedical: false, isExempted: false, exemptionType: null, reason: "Totalled wrong", revisionType: "marks_correction" });
    const v3 = await view();
    expect(v3.publication.cardsDiffer).toBe(1);
    expect(v3.students.find((s) => s.studentId === ids.Riya)!.cardDiffers).toBe(true);
    expect(await publish(v3.digest, "Totalled wrong")).toEqual({ issued: 1, unchanged: 1 });
    const cards = await db.select().from(publishedReportCards).where(and(eq(publishedReportCards.examId, exam!.id), eq(publishedReportCards.studentId, ids.Riya!)));
    expect(cards.map((c) => [c.version, c.isCurrent, c.revisionReason]).sort()).toEqual([[1, false, null], [2, true, "Totalled wrong"]]);

    // ADR-080: a correction that moves the ranks re-issues only that student's card; the ranks move on a new sheet.
    await resultsPublishService.correctMark(scope, USER, { componentResultId: arunMark!.id, marks: "80.00", grade: null, isAbsent: false, isMedical: false, isExempted: false, exemptionType: null, reason: "Page missed", revisionType: "marks_correction" });
    const v4 = await view();
    expect(v4.publication.cardsDiffer).toBe(1);
    expect(v4.students.find((s) => s.studentId === ids.Riya)!.cardDiffers).toBe(false);
    expect(await publish(v4.digest, "Page missed")).toEqual({ issued: 1, unchanged: 1 });
    const sheets = await db.select().from(publishedResultSheets).where(eq(publishedResultSheets.examId, exam!.id));
    expect(sheets.map((x) => [x.version, x.isCurrent]).sort()).toEqual([[1, false], [2, false], [3, true]]);
    const printed = await resultsPublishService.currentCards(scope, { academicYearId: ids.year!, classId: ids.klass!, target });
    expect(printed.sheet?.ranks[ids.Arun!]?.class).toBe(1);
    expect(printed.sheet?.ranks[ids.Riya!]?.class).toBe(2);
    expect(printed.sheet?.stats.subjects.find((x) => x.subjectId === ids.English)?.class).toMatchObject({ sat: 2, highest: "80.00", average: "77.50" });
    const riyaCard = printed.cards.find((c) => c.studentId === ids.Riya)!;
    expect([riyaCard.version, riyaCard.student.firstName, riyaCard.snapshot.card.subjects[0]?.marks]).toEqual([2, "Riya", "75.00"]);
    expect(riyaCard.snapshot.card).not.toHaveProperty("ranks");

    // Lock closes corrections; unlock needs a reason and opens them again.
    await db.update(exams).set({ status: "published" }).where(eq(exams.id, exam!.id));
    await resultsPublishService.lock(scope, USER, exam!.id);
    const fix = { componentResultId: riyaMark!.id, marks: "76.00", grade: null, isAbsent: false, isMedical: false, isExempted: false, exemptionType: null, reason: "Again", revisionType: "marks_correction" as const };
    await expect(resultsPublishService.correctMark(scope, USER, fix)).rejects.toThrow("This exam is locked.");
    await resultsPublishService.unlock(scope, USER, exam!.id, "Found a mistake while issuing a TC");
    await expect(resultsPublishService.correctMark(scope, USER, fix)).resolves.toEqual({ componentResultId: riyaMark!.id });
    // Slow only from a laptop: every query inside a publish transaction is a full round trip.
  }, 240_000);

  it("a term can't publish before the exams it uses", async () => {
    const v = await resultsV2Service.classResult(scope, { academicYearId: ids.year!, classId: ids.klass!, target: { kind: "term", termId: ids.term! } });
    await expect(
      resultsPublishService.publish(scope, USER, { academicYearId: ids.year!, classId: ids.klass!, target: { kind: "term", termId: ids.term! }, digest: v.digest, confirmDefault: true }),
    ).rejects.toThrow(/Publish every exam this result uses first|marks missing/);
  });
});

describe("remarks, holds, adjustments", () => {
  it("shows a remark, a hold until released, and an adjustment with its reason", async () => {
    const target = { kind: "exam" as const, examId: ids.hy! };
    const key = { academicYearId: ids.year!, classId: ids.klass!, target };
    const view = () => resultsV2Service.classResult(scope, key);
    const who = (v: Awaited<ReturnType<typeof view>>, id: string) => v.students.find((s) => s.studentId === id)!;

    await resultNotesService.saveRemarks(scope, USER, { ...key, remarks: [{ studentId: ids.Riya!, remark: "Good progress" }, { studentId: ids.Arun!, remark: "Needs practice" }] });
    await resultNotesService.saveRemarks(scope, USER, { ...key, remarks: [{ studentId: ids.Arun!, remark: null }] });
    let v = await view();
    expect([who(v, ids.Riya!).remark, who(v, ids.Arun!).remark]).toEqual(["Good progress", null]);

    await resultNotesService.hold(scope, USER, { ...key, studentIds: [ids.Arun!], reason: "Library books not returned" });
    expect(who(await view(), ids.Arun!).heldReason).toBe("Library books not returned");
    await resultNotesService.release(scope, USER, { ...key, studentIds: [ids.Arun!] });
    expect(who(await view(), ids.Arun!).heldReason).toBeNull();

    await resultNotesService.setAdjustment(scope, USER, { ...key, studentId: ids.Riya!, subjectId: ids.English!, marks: "2", reason: "Sports quota" });
    v = await view();
    expect(who(v, ids.Riya!).subjects.find((s) => s.subjectId === ids.English)).toMatchObject({ marks: "82.00", adjustmentMarks: "2.00" });
    await resultNotesService.setAdjustment(scope, USER, { ...key, studentId: ids.Riya!, subjectId: ids.English!, marks: null, reason: "Removed" });
    expect(who(await view(), ids.Riya!).subjects.find((s) => s.subjectId === ids.English)!.marks).toBe("80.00");
  }, 120_000);
});

describe("term grades go with an exam", () => {
  it("adds hidden entries, takes grades through marks entry, shows them on the term, and stays off the date sheet", async () => {
    const base = { organizationId: scope.organizationId, schoolId: scope.schoolId! };
    const [tgType] = await db.insert(subjectTypes).values({ ...base, name: "Term grade", countsTowardResult: false, isGradedOnly: true, assessmentMode: "term_grade" }).returning();
    const [disc] = await db.insert(subjects).values({ ...base, name: `Discipline ${RUN}` }).returning();
    await db.insert(classSubjectMappings).values({ ...base, academicYearId: ids.year!, classId: ids.klass!, subjectId: disc!.id, subjectTypeId: tgType!.id });

    // The half-yearly carries the term grades (it has papers for the class already).
    expect(await setCarriesTermGrades(scope, { examId: ids.hy!, on: true })).toEqual({ created: 1 });
    expect(await setCarriesTermGrades(scope, { examId: ids.hy!, on: true })).toEqual({ created: 0 });
    const [hidden] = await db.select().from(examSubjectSchedules).where(and(eq(examSubjectSchedules.examId, ids.hy!), eq(examSubjectSchedules.subjectId, disc!.id)));
    expect(hidden!.isTermGrade).toBe(true);
    const [gradePart] = await db.select().from(examComponents).where(eq(examComponents.scheduleId, hidden!.id));

    await db.update(exams).set({ status: "marks_entry" }).where(eq(exams.id, ids.hy!));
    const saved = await marksBatchService.saveBatch(scope, USER, {
      examId: ids.hy!, scheduleId: hidden!.id, sectionId: ids.section!, subjectId: disc!.id,
      cells: [{ componentId: gradePart!.id, studentId: ids.Riya!, grade: "A", isAbsent: false, isExempted: false, isMedical: false }],
    });
    expect(saved.failed).toEqual([]);

    const term = await resultsV2Service.classResult(scope, { academicYearId: ids.year!, classId: ids.klass!, target: { kind: "term", termId: ids.term! } });
    const riya = term.students.find((s) => s.studentId === ids.Riya)!;
    expect(riya.subjects.find((s) => s.subjectId === disc!.id)).toMatchObject({ grade: "A", counts: false });
    // Arun's grade isn't typed yet: his term result says so.
    expect(term.students.find((s) => s.studentId === ids.Arun)!.incomplete).toBe(true);

    // Not on the admit card's date sheet.
    // The admit card's own paper read (private), called directly to check its filter.
    const card = (await (admitCardService as unknown as { papers: (e: string, c: string, s: string | null) => Promise<{ subjectName: string }[]> }).papers(ids.hy!, ids.klass!, null));
    expect(card.length).toBeGreaterThan(0);
    expect(card.some((p) => p.subjectName.startsWith("Discipline"))).toBe(false);

    // The toggle can't go off once a grade is typed.
    await expect(setCarriesTermGrades(scope, { examId: ids.hy!, on: false })).rejects.toThrow("Term grades were already typed in this exam.");
  }, 120_000);

  it("a once-a-term subject with marks takes its full marks from the class subject and counts in the term", async () => {
    const base = { organizationId: scope.organizationId, schoolId: scope.schoolId! };
    const [marksType] = await db.insert(subjectTypes).values({ ...base, name: `Term marks ${RUN}`, countsTowardResult: true, isGradedOnly: false, assessmentMode: "term_grade" }).returning();
    const [project] = await db.insert(subjects).values({ ...base, name: `Project ${RUN}` }).returning();
    const [mapping] = await db.insert(classSubjectMappings).values({ ...base, academicYearId: ids.year!, classId: ids.klass!, subjectId: project!.id, subjectTypeId: marksType!.id }).returning();
    const before = await read({ kind: "term", termId: ids.term! });
    const riyaBefore = before.students.find((s) => s.studentId === ids.Riya)!;

    // The half-yearly already carries the term grades: switching it on again adds Project's entry.
    expect(await setCarriesTermGrades(scope, { examId: ids.hy!, on: true })).toEqual({ created: 1 });
    const [hidden] = await db.select().from(examSubjectSchedules).where(and(eq(examSubjectSchedules.examId, ids.hy!), eq(examSubjectSchedules.subjectId, project!.id)));
    // No full marks on the class subject yet: nothing to type into, and Publish says why.
    expect((await examMarksService.entryGrid(scope, ids.hy!, hidden!.id))!.components).toEqual([]);
    await expect(db.transaction((tx) => checkTermEntriesForPublish(tx, { ...base, examId: ids.hy!, classId: ids.klass!, academicYearId: ids.year! }))).rejects.toThrow(`Set the full marks for Project ${RUN} on the class's subjects first.`);

    // Out of 20 on the class subject; the marks screen picks it up on open.
    await db.insert(subjectParts).values({ ...base, mappingId: mapping!.id, name: "Written", defaultMaxMarks: "20.00", defaultPassPercent: "33.00" });
    const grid = await examMarksService.entryGrid(scope, ids.hy!, hidden!.id);
    expect(grid!.isGradedOnly).toBe(false);
    expect(grid!.components.map((c) => [c.name, c.maxMarks])).toEqual([["Written", "20.00"]]);

    const saved = await marksBatchService.saveBatch(scope, USER, {
      examId: ids.hy!, scheduleId: hidden!.id, sectionId: ids.section!, subjectId: project!.id,
      cells: [{ componentId: grid!.components[0]!.id, studentId: ids.Riya!, marks: "17", isAbsent: false, isExempted: false, isMedical: false }],
    });
    expect(saved.failed).toEqual([]);

    const term = await read({ kind: "term", termId: ids.term! });
    const riya = term.students.find((s) => s.studentId === ids.Riya)!;
    expect(riya.subjects.find((s) => s.subjectId === project!.id)).toMatchObject({ marks: "17.00", fullMarks: "20.00", counts: true });
    // Counted: the term total grows by 17 out of 20.
    expect(Number(riya.total) - Number(riyaBefore.total)).toBe(17);
    expect(Number(riya.fullMarks) - Number(riyaBefore.fullMarks)).toBe(20);
  }, 120_000);
});

describe("papers link parts; a subject turned optional keeps its students", () => {
  it("links a paper's parts to the subject's parts by name", async () => {
    await classSubjectSetupService.saveParts(scope, USER, {
      mappingId: ids["Biology:m"]!,
      parts: [
        { name: "Theory", defaultMaxMarks: "70", defaultPassPercent: "33", mustPassOnOwn: true, gradingScaleId: null },
        { name: "Practical", defaultMaxMarks: "30", defaultPassPercent: "33", mustPassOnOwn: true, gradingScaleId: null },
      ],
    });
    const base = { organizationId: scope.organizationId, schoolId: scope.schoolId! };
    const [exam] = await db.insert(exams).values({ ...base, academicYearId: ids.year!, termId: ids.term!, name: "Parts test", createdBy: USER }).returning();
    const [paper] = await db.insert(examSubjectSchedules).values({ ...base, examId: exam!.id, classId: ids.klass!, subjectId: ids.Biology!, examDate: "2038-09-28", startTime: "09:00:00", durationMinutes: 60 }).returning();
    await examConfigService.saveComponents(scope, {
      id: paper!.id,
      components: [
        { name: "theory", maxMarks: "70.00", passMarks: "23.10", weightagePercentage: "70.00", isMandatoryPass: true },
        { name: "Practical", maxMarks: "30.00", passMarks: "9.90", weightagePercentage: "30.00", isMandatoryPass: true },
      ],
    });
    const rows = await db.select().from(examComponents).where(eq(examComponents.scheduleId, paper!.id));
    expect(rows.every((r) => r.partId !== null)).toBe(true);

    // A part added to the subject after the paper exists links to it too.
    await db.update(examComponents).set({ name: "Internal", partId: null }).where(and(eq(examComponents.scheduleId, paper!.id), eq(examComponents.name, "Practical")));
    const parts = await classSubjectSetupService.classSubjects(scope, { academicYearId: ids.year!, classId: ids.klass! });
    const bio = parts.find((m) => m.mappingId === ids["Biology:m"])!;
    await classSubjectSetupService.saveParts(scope, USER, {
      mappingId: ids["Biology:m"]!,
      parts: [
        ...bio.parts.map((x) => ({ id: x.id, name: x.name, defaultMaxMarks: x.defaultMaxMarks, defaultPassPercent: x.defaultPassPercent, mustPassOnOwn: x.mustPassOnOwn, gradingScaleId: null })),
        { name: "internal", defaultMaxMarks: "10", defaultPassPercent: "33", mustPassOnOwn: false, gradingScaleId: null },
      ],
    });
    const [internal] = await db.select().from(examComponents).where(and(eq(examComponents.scheduleId, paper!.id), eq(examComponents.name, "Internal")));
    expect(internal!.partId).not.toBeNull();
  }, 60_000);

  it("a paper waits only for the students who take its subject", async () => {
    const mapping = ids["Biology:m"]!;
    const choose = (studentId: string, takes: boolean) => classSubjectSetupService.setStudentSubjects(scope, USER, { academicYearId: ids.year!, classId: ids.klass!, changes: [{ studentId, mappingId: mapping, takes }] });
    const base = { organizationId: scope.organizationId, schoolId: scope.schoolId! };
    const [exam] = await db.insert(exams).values({ ...base, academicYearId: ids.year!, termId: ids.term!, name: "Elective test", status: "marks_entry", createdBy: USER }).returning();
    const [paper] = await db.insert(examSubjectSchedules).values({ ...base, examId: exam!.id, classId: ids.klass!, subjectId: ids.Biology!, examDate: "2038-09-28", startTime: "09:00:00", durationMinutes: 60, passMarks: "33.00" }).returning();
    const [part] = await db.insert(examComponents).values({ ...base, scheduleId: paper!.id, name: "Written", maxMarks: "100.00", passMarks: "33.00", weightagePercentage: "100.00" }).returning();
    const students = (await classSubjectSetupService.studentSubjects(scope, { academicYearId: ids.year!, classId: ids.klass! })).students.map((s) => s.studentId);
    const totals = async () => (await examMarksService.progress(scope, exam!.id, false))!.rows.reduce((a, x) => ({ students: a.students + x.students, entered: a.entered + x.entered }), { students: 0, entered: 0 });
    await assignmentService.updateClassSubjectMapping(scope, mapping, { isElective: true });
    // Nobody picked yet: the paper is named, not passed as finished.
    for (const s of students) await choose(s, false);
    expect(await totals()).toEqual({ students: 0, entered: 0 });
    expect((await examMarksService.progress(scope, exam!.id, false))!.rows.length).toBeGreaterThan(0);
    await expect(examConfigService.transition(scope, { id: exam!.id, target: "under_verification" })).rejects.toThrow(/Nobody is picked yet for Biology/);
    await choose(ids.Riya!, true);
    expect(await totals()).toEqual({ students: 1, entered: 0 });
    await expect(examConfigService.transition(scope, { id: exam!.id, target: "under_verification" })).rejects.toThrow("1 mark entries");

    // A mark left from someone who has since dropped it doesn't stand in for hers.
    const mark = { ...base, examId: exam!.id, scheduleId: paper!.id, componentId: part!.id, marksObtained: "50.00", resultStatus: "entered" as const };
    await db.insert(studentComponentResults).values({ ...mark, studentId: ids.Arun! });
    expect(await totals()).toEqual({ students: 1, entered: 0 });
    await expect(examConfigService.transition(scope, { id: exam!.id, target: "under_verification" })).rejects.toThrow("1 mark entries");
    await db.insert(studentComponentResults).values({ ...mark, studentId: ids.Riya! });
    expect(await totals()).toEqual({ students: 1, entered: 1 });
    expect((await examConfigService.transition(scope, { id: exam!.id, target: "under_verification" }))?.status).toBe("under_verification");

    for (const s of students) await choose(s, true);
    await assignmentService.updateClassSubjectMapping(scope, mapping, { isElective: false });
  }, 60_000);

  it("turning a subject optional ticks every current student", async () => {
    await assignmentService.updateClassSubjectMapping(scope, ids["Biology:m"]!, { isElective: true });
    const choices = await classSubjectSetupService.studentSubjects(scope, { academicYearId: ids.year!, classId: ids.klass! });
    for (const s of choices.students) expect(s.takes).toContain(ids["Biology:m"]);
    await assignmentService.updateClassSubjectMapping(scope, ids["Biology:m"]!, { isElective: false });
    const after = await classSubjectSetupService.studentSubjects(scope, { academicYearId: ids.year!, classId: ids.klass! });
    for (const s of after.students) expect(s.takes).toContain(ids["Biology:m"]);
  }, 60_000);
});

describe("report card designs (ADR-080)", () => {
  it("saves designs with one default, refuses a duplicate name, removes, and previews the class's live result", async () => {
    const classic = REPORT_CARD_STARTERS.find((x) => x.key === "classic")!.design;
    const a = await reportCardDesignsService.save(scope, USER, { name: "Primary", isDefault: true, design: classic });
    const b = await reportCardDesignsService.save(scope, USER, { name: "Senior", isDefault: true, resultKinds: ["final"], applicableClassIds: [ids.klass!], design: classic });
    const listed = await reportCardDesignsService.list(scope);
    expect(listed.filter((d) => d.isDefault).map((d) => d.id)).toEqual([b.id]);
    expect(listed.find((d) => d.id === b.id)).toMatchObject({ resultKinds: ["final"], applicableClassIds: [ids.klass] });
    await expect(reportCardDesignsService.save(scope, USER, { name: "Primary", design: classic })).rejects.toThrow("Another design already has that name.");
    await reportCardDesignsService.remove(scope, a.id);
    expect((await reportCardDesignsService.list(scope)).map((d) => d.id)).toEqual([b.id]);

    const out = await reportCardDesignsService.renderInputs(scope, { academicYearId: ids.year!, classId: ids.klass!, target: { kind: "term", termId: ids.term! } }, "live");
    expect(out.inputs.length).toBeGreaterThan(0);
    const first = out.inputs[0] as RenderInput;
    expect(first.main.sheet.result.kind).toBe("term");
    expect(first.terms[0]).toBe(first.main);
    const drawn = renderReportCards(classic, out.inputs as RenderInput[]);
    expect(drawn.pages).toBe(out.inputs.length);
    expect(drawn.html).toContain(first.student.name);
  }, 120_000);
});
