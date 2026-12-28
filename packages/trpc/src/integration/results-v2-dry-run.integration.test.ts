import { beforeAll, describe, expect, it } from "vitest";

/**
 * RESULTS v2 DRY RUN (ADR-079): one class through a whole year, against real
 * Postgres, through the same service calls the screens make. Every expected
 * number is worked out by hand in the comment beside it.
 *
 * Year: Term 1 = UT1 (25) 20% + Half-yearly (100) 80%; Term 2 = UT2 (25) 20%
 * + Annual (100) 80%; Final = average of the two terms; pass rule Simple 33%;
 * when failed: compartment for up to 1 subject. Subjects English, Maths,
 * Science; students A (topper), B (weak in Maths), C (weak everywhere),
 * D (absent in Half-yearly English), E (joined after UT1).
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
  publishedReportCards,
  schools,
  sections,
  studentComponentResults,
  studentEnrollments,
  students,
  subjectTypes,
  subjects,
  terms,
  user,
} from "@repo/db/schema";
import { examConfigService, marksBatchService, resultSetupService, resultsPublishService, resultsV2Service } from "@repo/services";
import { and, eq } from "drizzle-orm";

const RUN = `rv2-dry-${Date.now()}`;
const USER = `u-${RUN}`;
const SUBJECTS = ["English", "Maths", "Science"] as const;
type Subj = (typeof SUBJECTS)[number];
type ExamKey = "ut1" | "hy" | "ut2" | "an";

let scope: DataScope;
const ids: Record<string, string> = {};
const papers: Record<string, { schedule: string; component: string }> = {};

beforeAll(async () => {
  await db.transaction(async (tx) => {
    const [org] = await tx.insert(organizations).values({ name: "Dry run", legalName: "Dry run Trust", slug: RUN }).returning();
    const [school] = await tx.insert(schools).values({ organizationId: org!.id, name: "Dry School", legalName: "Dry School", code: "DRY" }).returning();
    const base = { organizationId: org!.id, schoolId: school!.id };
    const [year] = await tx.insert(academicYears).values({ ...base, name: "2040-41", startDate: "2040-04-01", endDate: "2041-03-31", originalEndDate: "2041-03-31" }).returning();
    const [t1] = await tx.insert(terms).values({ ...base, academicYearId: year!.id, name: "Term 1", sequenceNumber: 1, startDate: "2040-04-01", endDate: "2040-09-30" }).returning();
    const [t2] = await tx.insert(terms).values({ ...base, academicYearId: year!.id, name: "Term 2", sequenceNumber: 2, startDate: "2040-10-01", endDate: "2041-03-31" }).returning();
    const [klass] = await tx.insert(classes).values({ ...base, name: "Dry 8", numericOrder: 8 }).returning();
    await tx.insert(classes).values({ ...base, name: "Dry 9", numericOrder: 9 });
    const [sec] = await tx.insert(sections).values({ ...base, academicYearId: year!.id, classId: klass!.id, name: "A" }).returning();
    const [main] = await tx.insert(subjectTypes).values({ ...base, name: "Main" }).returning();
    await tx.insert(user).values({ id: USER, name: "Dry", email: `${RUN}@test.local`, emailVerified: true });
    for (const n of SUBJECTS) {
      const [s] = await tx.insert(subjects).values({ ...base, name: `${n} ${RUN}` }).returning();
      await tx.insert(classSubjectMappings).values({ ...base, academicYearId: year!.id, classId: klass!.id, subjectId: s!.id, subjectTypeId: main!.id });
      ids[n] = s!.id;
    }
    const exam = async (key: ExamKey, name: string, termId: string, date: string, max: string) => {
      const [e] = await tx.insert(exams).values({ ...base, academicYearId: year!.id, termId, name, status: "marks_entry", createdBy: USER }).returning();
      ids[key] = e!.id;
      for (const n of SUBJECTS) {
        const [p] = await tx.insert(examSubjectSchedules).values({ ...base, examId: e!.id, classId: klass!.id, subjectId: ids[n]!, examDate: date, startTime: "09:00:00", durationMinutes: 90, passMarks: "33.00" }).returning();
        const [c] = await tx.insert(examComponents).values({ ...base, scheduleId: p!.id, name: "Written", maxMarks: max, passMarks: (Number(max) * 0.33).toFixed(2), weightagePercentage: "100.00" }).returning();
        papers[`${key}:${n}`] = { schedule: p!.id, component: c!.id };
      }
    };
    await exam("ut1", "UT1", t1!.id, "2040-05-10", "25.00");
    await exam("hy", "Half-yearly", t1!.id, "2040-09-10", "100.00");
    await exam("ut2", "UT2", t2!.id, "2040-12-10", "25.00");
    await exam("an", "Annual", t2!.id, "2041-03-10", "100.00");
    for (const [key, joined] of [["A", "2040-04-01"], ["B", "2040-04-01"], ["C", "2040-04-01"], ["D", "2040-04-01"], ["E", "2040-06-01"]] as const) {
      const [s] = await tx.insert(students).values({ ...base, admissionNumber: `${RUN}-${key}`, firstName: key, lastName: "Dry", dateOfBirth: "2028-01-01", gender: "female" }).returning();
      await tx.insert(studentEnrollments).values({ ...base, studentId: s!.id, academicYearId: year!.id, classId: klass!.id, sectionId: sec!.id, enrollmentDate: joined });
      ids[key] = s!.id;
    }
    scope = { organizationId: org!.id, schoolId: school!.id, classId: null, sectionId: null };
    Object.assign(ids, { year: year!.id, t1: t1!.id, t2: t2!.id, klass: klass!.id, sec: sec!.id });
  });
});

/** Types one exam's marks the way the marks screen does: one batch per paper. */
async function typeMarks(key: ExamKey, rows: Record<string, Partial<Record<Subj, string | "AB">>>) {
  for (const n of SUBJECTS) {
    const cells = Object.entries(rows).flatMap(([who, m]) => {
      const v = m[n];
      if (v === undefined) return [];
      return [{ studentId: ids[who]!, componentId: papers[`${key}:${n}`]!.component, marks: v === "AB" ? null : v, isAbsent: v === "AB", isExempted: false, isMedical: false }];
    });
    if (cells.length === 0) continue;
    const out = await marksBatchService.saveBatch(scope, USER, { examId: ids[key]!, scheduleId: papers[`${key}:${n}`]!.schedule, sectionId: ids.sec!, subjectId: ids[n]!, cells });
    expect(out.failed).toEqual([]);
  }
}

type Target = { kind: "exam"; examId: string } | { kind: "term"; termId: string } | { kind: "final" };
const view = (target: Target) => resultsV2Service.classResult(scope, { academicYearId: ids.year!, classId: ids.klass!, target });
const who = (v: Awaited<ReturnType<typeof view>>, key: string) => v.students.find((s) => s.studentId === ids[key])!;
const pct = (v: Awaited<ReturnType<typeof view>>, key: string, n: Subj) => who(v, key).subjects.find((s) => s.subjectId === ids[n])?.percent ?? null;
async function publish(target: Target, reason?: string) {
  if (target.kind === "exam") await db.update(exams).set({ status: "under_verification" }).where(eq(exams.id, target.examId));
  const v = await view(target);
  return resultsPublishService.publish(scope, USER, { academicYearId: ids.year!, classId: ids.klass!, target, digest: v.digest, reason: reason ?? null });
}

const all = (v: string) => ({ English: v, Maths: v, Science: v });

describe("results v2 dry run: one class, one year", () => {
  it("runs the year end to end and every number matches the hand working", async () => {
    // ---- Setup, as the admin does it once a year.
    const rule = await resultSetupService.applyPassRulePreset(scope, USER, "simple_33");
    const scale = await examConfigService.createGradingScale(scope, { name: `Dry scale ${RUN}`, isDefault: false, bands: [{ minMarks: "0", maxMarks: "100", gradeLabel: "P" }] });
    await resultSetupService.saveClassDefaults(scope, USER, { academicYearId: ids.year!, forClassId: null, passRuleId: rule.id, gradingScaleId: scale!.id });
    const common = { forClassId: null, examId: null, display: "full_marks" as const, rankBy: "percent" as const, rankTies: "competition" as const, showRank: true, passRuleId: null, noPassFail: false };
    for (const [term, ut, ex] of [["t1", "ut1", "hy"], ["t2", "ut2", "an"]] as const) {
      await resultSetupService.saveSetup(scope, USER, {
        ...common,
        academicYearId: ids.year!,
        kind: "term",
        termId: ids[term]!,
        choice: "weighted",
        lines: [
          { sources: [{ examId: ids[ut]! }], best: null, partNames: null, weight: "20", mustPass: false },
          { sources: [{ examId: ids[ex]! }], best: null, partNames: null, weight: "80", mustPass: false },
        ],
        final: null,
      });
    }
    await resultSetupService.saveSetup(scope, USER, {
      ...common,
      academicYearId: ids.year!,
      kind: "final",
      termId: null,
      choice: "average",
      lines: [
        { sources: [{ termId: ids.t1! }], best: null, partNames: null, weight: null, mustPass: false },
        { sources: [{ termId: ids.t2! }], best: null, partNames: null, weight: null, mustPass: false },
      ],
      final: { whenFailed: "compartment", compartmentMaxSubjects: 1, minAttendancePercent: null },
    });

    // ---- Term 1 marks. E joined after UT1: no UT1 marks, not "missing".
    await typeMarks("ut1", { A: all("25"), B: { English: "10", Maths: "5", Science: "15" }, C: all("5"), D: all("20") });
    await typeMarks("hy", { A: all("100"), B: { English: "50", Maths: "20", Science: "60" }, C: all("20"), D: { English: "AB", Maths: "80", Science: "80" }, E: all("50") });

    const ut1 = await view({ kind: "exam", examId: ids.ut1! });
    expect(who(ut1, "E").incomplete).toBe(false); // not a source for E
    expect(ut1.students.some((s) => s.incomplete)).toBe(false);

    // Term 1 before the exams are published: worked out, can't publish yet.
    const t1 = await view({ kind: "term", termId: ids.t1! });
    expect(t1.result.isDefault).toBe(false);
    // A: 100 everywhere. B English: 40%×0.2 + 50×0.8 = 48; Maths: 20×0.2 + 20×0.8 = 20; Science 60.
    expect([pct(t1, "A", "English"), pct(t1, "B", "English"), pct(t1, "B", "Maths"), pct(t1, "B", "Science")]).toEqual(["100.00", "48.00", "20.00", "60.00"]);
    // D English: UT1 80% × 0.2 + absent 0 × 0.8 = 16. E: Half-yearly alone, 50.
    expect([pct(t1, "D", "English"), pct(t1, "E", "English")]).toEqual(["16.00", "50.00"]);
    expect([who(t1, "A").passed, who(t1, "B").passed, who(t1, "C").passed, who(t1, "D").passed, who(t1, "E").passed]).toEqual([true, false, false, false, true]);
    expect(who(t1, "A").ranks.class).toBe(1);
    await expect(publish({ kind: "term", termId: ids.t1! })).rejects.toThrow(/Publish every exam this result uses first/);

    // ---- Publish Term 1: its exams, then the term (5 cards each).
    // E joined after UT1, so there is nothing to put on a UT1 card.
    expect(await publish({ kind: "exam", examId: ids.ut1! })).toEqual({ issued: 4, unchanged: 0 });
    // Publishing locks the scale the results read: its bands can no longer change.
    await expect(examConfigService.replaceGradingScaleBands(scope, scale!.id, { bands: [{ minMarks: "0", maxMarks: "100", gradeLabel: "Z" }] })).rejects.toThrow(/locked/);
    expect(await publish({ kind: "exam", examId: ids.hy! })).toEqual({ issued: 5, unchanged: 0 });
    expect(await publish({ kind: "term", termId: ids.t1! })).toEqual({ issued: 5, unchanged: 0 });

    // ---- A correction after publish: B's Half-yearly Maths 20 → 40.
    const [bMaths] = await db.select().from(studentComponentResults).where(and(eq(studentComponentResults.studentId, ids.B!), eq(studentComponentResults.componentId, papers["hy:Maths"]!.component)));
    expect(bMaths!.resultStatus).toBe("published");
    await resultsPublishService.correctMark(scope, USER, { componentResultId: bMaths!.id, marks: "40.00", grade: null, isAbsent: false, isMedical: false, isExempted: false, exemptionType: null, reason: "Page 3 not counted", revisionType: "marks_correction" });
    const hyAfter = await view({ kind: "exam", examId: ids.hy! });
    expect(hyAfter.publication.cardsDiffer).toBe(1);
    const t1After = await view({ kind: "term", termId: ids.t1! });
    // B Maths: 20 × 0.2 + 40 × 0.8 = 36: now passes Maths, and so Term 1.
    expect(pct(t1After, "B", "Maths")).toBe("36.00");
    expect(who(t1After, "B").passed).toBe(true);
    expect(t1After.publication.cardsDiffer).toBeGreaterThanOrEqual(1);
    expect(await publish({ kind: "exam", examId: ids.hy! }, "Page 3 not counted")).toEqual({ issued: 1, unchanged: 4 });
    const reissued = await publish({ kind: "term", termId: ids.t1! }, "Page 3 not counted");
    expect(reissued.issued).toBeGreaterThanOrEqual(1);
    const bCards = await db.select().from(publishedReportCards).where(and(eq(publishedReportCards.studentId, ids.B!), eq(publishedReportCards.examId, ids.hy!)));
    expect(bCards.map((c) => c.version).sort()).toEqual([1, 2]);

    // ---- Term 2 and the final.
    await typeMarks("ut2", { A: all("25"), B: { English: "10", Maths: "5", Science: "15" }, C: all("5"), D: all("20"), E: all("10") });
    await typeMarks("an", { A: all("100"), B: { English: "50", Maths: "20", Science: "60" }, C: all("20"), D: all("80"), E: all("60") });
    const fin = await view({ kind: "final" });
    // Final = average of the terms. B Maths: (36 + 20) / 2 = 28: fails one subject → compartment.
    expect(pct(fin, "B", "Maths")).toBe("28.00");
    // D English: (16 + 80) / 2 = 48 → passes; E English: (50 + 56) / 2 = 53.
    expect([pct(fin, "D", "English"), pct(fin, "E", "English")]).toEqual(["48.00", "53.00"]);
    expect([who(fin, "A").outcome, who(fin, "B").outcome, who(fin, "C").outcome, who(fin, "D").outcome, who(fin, "E").outcome]).toEqual([
      "promoted",
      "compartment",
      "not_promoted",
      "promoted",
      "promoted",
    ]);
    await expect(publish({ kind: "final" })).rejects.toThrow(/Publish every exam this result uses first|Publish every term/);
    for (const k of ["ut2", "an"] as const) await publish({ kind: "exam", examId: ids[k]! });
    await publish({ kind: "term", termId: ids.t2! });
    expect(await publish({ kind: "final" })).toEqual({ issued: 5, unchanged: 0 });

    // ---- Lock the Annual: corrections closed until unlocked with a reason.
    // Publishing the last class moved the Annual to Published by itself.
    expect((await db.select({ status: exams.status }).from(exams).where(eq(exams.id, ids.an!)))[0]!.status).toBe("published");
    await resultsPublishService.lock(scope, USER, ids.an!);
    const [cMaths] = await db.select().from(studentComponentResults).where(and(eq(studentComponentResults.studentId, ids.C!), eq(studentComponentResults.componentId, papers["an:Maths"]!.component)));
    const fix = { componentResultId: cMaths!.id, marks: "25.00", grade: null, isAbsent: false, isMedical: false, isExempted: false, exemptionType: null, reason: "Re-check", revisionType: "re_evaluation" as const };
    await expect(resultsPublishService.correctMark(scope, USER, fix)).rejects.toThrow("This exam is locked.");
    await resultsPublishService.unlock(scope, USER, ids.an!, "Re-evaluation asked by parent");
    await expect(resultsPublishService.correctMark(scope, USER, fix)).resolves.toEqual({ componentResultId: cMaths!.id });
  }, 600_000);
});
