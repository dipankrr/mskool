import { beforeAll, describe, expect, it } from "vitest";

/**
 * STAFF HOME READS (ADR-072), against real Postgres, through the real router.
 *
 *   - attendanceToday: a principal sees the whole branch, a subject teacher
 *     only her own section, a foreign org admin is refused;
 *   - myPapers: answers from the caller's own assignments only;
 *   - org: an org admin sees every branch, a branch principal only hers, and
 *     a branch-only figure stays null without the grant there.
 *
 * FIXTURE ISOLATION: the shared authz world (read-only here).
 */
import { db } from "@repo/db";
import { examComponents, examSubjectSchedules, exams } from "@repo/db/schema";
import { eq } from "drizzle-orm";
import { appRouter } from "../router";
import { buildWorld, type IntegrationWorld } from "./world";

type Call = (path: string, input: unknown) => Promise<any>;

function makeCaller(userId: string): Call {
  const inner = (appRouter as unknown as {
    createCaller: (ctx: unknown) => Record<string, unknown>;
  }).createCaller({ db, session: { user: { id: userId } }, req: { headers: {} }, res: {} });
  return (path, input) => {
    const fn = path.split(".").reduce<any>((acc, key) => acc?.[key], inner);
    return fn(input);
  };
}

async function code(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
    return "OK";
  } catch (error) {
    return (error as { code?: string }).code ?? "UNKNOWN";
  }
}

const TODAY = new Date().toISOString().slice(0, 10);

describe("staff Home reads (ADR-072)", () => {
  let w: IntegrationWorld;

  beforeAll(async () => {
    w = await buildWorld();
  });

  it("attendanceToday: the principal sees the whole branch", async () => {
    const out = await makeCaller(w.users.principalA1)("home.attendanceToday", {
      organizationId: w.orgAId,
      schoolId: w.schoolA1Id,
      academicYearId: w.currentYearAId,
      date: TODAY,
    });
    expect(out.wholeSchool).toBe(true);
    const ids = out.sections.map((s: { sectionId: string }) => s.sectionId);
    expect(ids).toContain(w.section6aId);
    expect(ids).toContain(w.section6bId);
    for (const s of out.sections) {
      expect(s.marked).toBeGreaterThanOrEqual(0);
      expect(s.present).toBeLessThanOrEqual(s.marked);
      if (s.marked === 0) expect(s.markedBy).toBeNull();
    }
  });

  it("attendanceToday: a subject teacher sees only her own section", async () => {
    const out = await makeCaller(w.users.subjectS6A)("home.attendanceToday", {
      organizationId: w.orgAId,
      schoolId: w.schoolA1Id,
      academicYearId: w.currentYearAId,
      date: TODAY,
    });
    expect(out.wholeSchool).toBe(false);
    const ids = out.sections.map((s: { sectionId: string }) => s.sectionId);
    expect(ids).toContain(w.section6aId);
    expect(ids).not.toContain(w.section6bId);
  });

  it("attendanceToday: another org's admin is refused", async () => {
    const result = await code(
      makeCaller(w.users.adminB)("home.attendanceToday", {
        organizationId: w.orgAId,
        schoolId: w.schoolA1Id,
        academicYearId: w.currentYearAId,
        date: TODAY,
      }),
    );
    expect(result).toBe("FORBIDDEN");
  });

  it("myPapers: answers from the caller's own pairs, never someone else's", async () => {
    const mine = await makeCaller(w.users.subjectS6A)("home.myPapers", {
      organizationId: w.orgAId,
      schoolId: w.schoolA1Id,
      date: TODAY,
    });
    for (const paper of mine.open) expect(paper.sectionId).toBe(w.section6aId);

    // The foreign admin teaches nothing in org A: empty, not an error.
    const foreign = await makeCaller(w.users.adminB)("home.myPapers", {
      organizationId: w.orgAId,
      schoolId: w.schoolA1Id,
      date: TODAY,
    });
    expect(foreign).toEqual({ open: [], upcoming: [] });
  });

  it("myPapers: the class teacher gets her section's term grades from the exam that carries them", async () => {
    // ADR-079: a hidden, date-less entry per term-grade subject. Made here and
    // removed after; no mark is ever typed in it.
    const tenant = { organizationId: w.orgAId, schoolId: w.schoolA1Id };
    const [exam] = await db
      .insert(exams)
      .values({ ...tenant, academicYearId: w.currentYearAId, termId: w.termA1T1Id, name: `ITG term grades ${Date.now()}`, status: "marks_entry", carriesTermGrades: true, createdBy: w.users.teacherC6 })
      .returning();
    try {
      const [entry] = await db
        .insert(examSubjectSchedules)
        .values({ ...tenant, examId: exam!.id, classId: w.class6Id, subjectId: w.subjectA1PhysicsId, examDate: "2025-09-30", startTime: "00:00:00", durationMinutes: 0, passMarks: "0.00", isTermGrade: true })
        .returning();
      await db.insert(examComponents).values({ ...tenant, scheduleId: entry!.id, name: "Grade", maxMarks: "100.00", passMarks: "0.00", weightagePercentage: "100.00" });

      const mine = await makeCaller(w.users.teacherC6)("home.myPapers", { ...tenant, date: TODAY });
      const term = mine.open.filter((p: { examId: string }) => p.examId === exam!.id);
      expect(term.map((p: { sectionId: string; scheduleId: string }) => [p.sectionId, p.scheduleId])).toEqual([[w.section6aId, entry!.id]]);
      // Never listed as an upcoming exam day.
      expect(mine.upcoming.some((u: { examName: string }) => u.examName === exam!.name)).toBe(false);

      // A teacher assigned that subject gets it for her own section only:
      // this one teaches 6-A Maths and 6-B Physics, so 6-B and never 6-A.
      const other = await makeCaller(w.users.subjectS6A)("home.myPapers", { ...tenant, date: TODAY });
      const hers = other.open.filter((p: { examId: string }) => p.examId === exam!.id).map((p: { sectionId: string }) => p.sectionId);
      expect(hers).toEqual([w.section6bId]);
    } finally {
      const ids = (await db.select({ id: examSubjectSchedules.id }).from(examSubjectSchedules).where(eq(examSubjectSchedules.examId, exam!.id))).map((r) => r.id);
      for (const id of ids) await db.delete(examComponents).where(eq(examComponents.scheduleId, id));
      await db.delete(examSubjectSchedules).where(eq(examSubjectSchedules.examId, exam!.id));
      await db.delete(exams).where(eq(exams.id, exam!.id));
    }
  });

  it("results v2: a section-scoped subject teacher and the class teacher read their class's result; another class and org are refused", async () => {
    const input = (classId: string) => ({ organizationId: w.orgAId, schoolId: w.schoolA1Id, academicYearId: w.currentYearAId, classId, target: { kind: "final" } });
    expect(await code(makeCaller(w.users.subjectS6A)("exam.resultsV2.class", input(w.class6Id)))).toBe("OK");
    expect(await code(makeCaller(w.users.teacherC6)("exam.resultsV2.class", input(w.class6Id)))).toBe("OK");
    // Class 7: no grant reaches it.
    expect(await code(makeCaller(w.users.subjectS6A)("exam.resultsV2.class", input(w.class7Id)))).not.toBe("OK");
    expect(await code(makeCaller(w.users.adminB)("exam.resultsV2.class", input(w.class6Id)))).toBe("FORBIDDEN");
  }, 120_000);

  it("org: the org admin sees every branch, the branch principal only hers", async () => {
    const all = await makeCaller(w.users.adminA)("home.org", { organizationId: w.orgAId, date: TODAY });
    const allIds = all.branches.map((b: { schoolId: string }) => b.schoolId);
    expect(allIds).toContain(w.schoolA1Id);
    expect(allIds).toContain(w.schoolA2Id);
    const a1 = all.branches.find((b: { schoolId: string }) => b.schoolId === w.schoolA1Id);
    expect(a1.session?.id).toBe(w.currentYearAId);
    expect(a1.attendance).not.toBeNull();

    const result = await code(
      makeCaller(w.users.principalA1)("home.org", { organizationId: w.orgAId, date: TODAY }).then((out) => {
        const ids = out.branches.map((b: { schoolId: string }) => b.schoolId);
        expect(ids).toContain(w.schoolA1Id);
        expect(ids).not.toContain(w.schoolA2Id);
      }),
    );
    // A principal without school:read is refused outright, which is also right.
    expect(["OK", "FORBIDDEN"]).toContain(result);
  });

  it("org: another org's admin is refused", async () => {
    expect(await code(makeCaller(w.users.adminB)("home.org", { organizationId: w.orgAId, date: TODAY }))).toBe(
      "FORBIDDEN",
    );
  });
});
