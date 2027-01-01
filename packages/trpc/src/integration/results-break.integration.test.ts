import { db } from "@repo/db";
import * as T from "@repo/db/schema";
import { academicService, attendanceService, enrollmentService, examConfigService, examMarksService, resultNotesService, resultSetupService, resultsPublishService } from "@repo/services";
import { and, eq, inArray, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { school, type Comp } from "./results-world";

/** Every fault found by breaking exams and results on purpose (ADR-118). All but "publish pressed three times" failed before the fixes. */

const W100: Comp[] = [{ name: "Written", max: 100, pass: 33 }];
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const attempt = async (f: () => Promise<unknown>): Promise<string> => {
  try { await f(); return "ok"; } catch (e) { return (e as Error).message; }
};
const rowsOf = (scheduleId: string) => db.select().from(T.studentComponentResults).where(eq(T.studentComponentResults.scheduleId, scheduleId));

async function one(kidsWanted = 1, comps = W100, exam: Record<string, unknown> = {}, paper: { passMarks?: string } = {}) {
  const S = await school();
  const c = await S.klass();
  const s = await S.subject(c.id, "Maths");
  const kids: Awaited<ReturnType<typeof S.kid>>[] = [];
  for (let i = 0; i < kidsWanted; i++) kids.push(await S.kid(c.id, c.sections[0]!));
  const e = await S.exam(0, exam);
  const p = await S.paper(e.id, c.id, s.id, "2026-05-10", comps, paper);
  const t = { kind: "exam" as const, examId: e.id };
  const type = (studentId: string, marks: string, part = 0, on = p) => S.enter(on, c.sections[0]!, [{ studentId, componentId: on.comps[part]!.id, marks }]);
  const see = async (studentId = kids[0]!.id, target: unknown = t) => (await S.view(c.id, target)).students.find((x) => x.studentId === studentId)!;
  const publish = async (target: unknown = t, extra = {}) => S.publish(c.id, target, (await S.view(c.id, target)).digest, extra);
  const setStatus = (status: string, id = e.id) => db.update(T.exams).set({ status } as never).where(eq(T.exams.id, id));
  return { S, c, s, kids, e, p, t, type, see, publish, setStatus };
}
type World = Awaited<ReturnType<typeof one>>;
const setup = (S: World["S"], x: Record<string, unknown>) =>
  resultSetupService.saveSetup(S.scope, S.userId, { academicYearId: S.year.id, forClassId: null, kind: "term", termId: S.terms[0]!.id, examId: null, choice: "average", display: "full_marks", rankBy: "percent", rankTies: "competition", showRank: true, passRuleId: null, noPassFail: false, confirm: true, final: null, ...x } as never);
const line = (examId: string, weight: string | null = null) => ({ sources: [{ examId }], best: null, partNames: null, weight, mustPass: false });

describe("working out a result", () => {
  it("uses the pass mark typed for the paper", async () => {
    const w = await one(1, W100, {}, { passMarks: "50.00" });
    await w.type(w.kids[0]!.id, "40");
    expect((await w.see()).passed).toBe(false);
  });

  it("a class with no pass or fail has none in its exams, terms and final, and the nearest choice wins", async () => {
    const w = await one(1);
    await w.type(w.kids[0]!.id, "10");
    const term = { kind: "term" as const, termId: w.S.terms[0]!.id };
    const all = async () => [(await w.see()).passed, (await w.see(w.kids[0]!.id, term)).passed, (await w.see(w.kids[0]!.id, { kind: "final" })).passed];
    const rule = (name: string) => resultSetupService.savePassRule(w.S.scope, w.S.userId, { name, subjectPassPercent: "33", minSubjects: null, mustPassSubjectIds: [], failingGrades: [], overallPercentMin: null, grace: null, absentFailsPaper: true, exemptLeavesFullMarks: true });
    const say = (forClassId: string | null, passRuleId: string | null, noPassFail: boolean) => resultSetupService.saveClassDefaults(w.S.scope, w.S.userId, { academicYearId: w.S.year.id, forClassId, passRuleId, noPassFail, gradingScaleId: null });
    const strict = await rule("Strict");
    await say(null, strict.id, false);
    expect(await all()).toEqual([false, false, false]);
    await say(w.c.id, null, true);
    expect(await all()).toEqual([null, null, null]);
    const child = await w.see();
    expect([child.percent, child.subjects[0]!.passed]).toEqual(["10.00", null]);
    await w.publish();
    // A rule on the term for every class doesn't bring it back; one on this class's own term does.
    await setup(w.S, { lines: [line(w.e.id)], choice: "one_only", passRuleId: strict.id });
    expect((await all())[1]).toBe(null);
    await setup(w.S, { lines: [line(w.e.id)], choice: "one_only", passRuleId: strict.id, forClassId: w.c.id });
    expect(await all()).toEqual([null, false, null]);
    // The whole school without, and this class with a rule of its own.
    await say(null, null, true);
    await say(w.c.id, null, false);
    expect((await all())[0]).toBe(null);
    await say(w.c.id, strict.id, false);
    expect((await all())[0]).toBe(false);
    expect(await attempt(() => say(w.c.id, strict.id, true))).toContain("not both");
  });

  it("keeps a subject's full marks when one child is exempt from a part", async () => {
    const w = await one(2);
    const split: Comp[] = [{ name: "Theory", max: 30, pass: 10 }, { name: "Practical", max: 20, pass: 7 }];
    const computer = await w.S.subject(w.c.id, "Computer");
    const second = await w.S.exam(0);
    for (const [i, e] of [w.e, second].entries()) {
      const pm = i === 0 ? w.p : await w.S.paper(e.id, w.c.id, w.s.id, "2026-06-10", W100);
      const pc = await w.S.paper(e.id, w.c.id, computer.id, "2026-06-11", split);
      await w.S.enter(pm, w.c.sections[0]!, w.kids.map((k) => ({ studentId: k.id, componentId: pm.comps[0]!.id, marks: "40" })));
      await w.S.enter(pc, w.c.sections[0]!, w.kids.flatMap((k, n) => [
        { studentId: k.id, componentId: pc.comps[0]!.id, marks: "27" },
        n === 1 && i === 1 ? { studentId: k.id, componentId: pc.comps[1]!.id, isExempted: true, exemptionType: "other" } : { studentId: k.id, componentId: pc.comps[1]!.id, marks: "18" },
      ]) as never);
    }
    await setup(w.S, { lines: [line(w.e.id), line(second.id)] });
    const v = await w.S.view(w.c.id, { kind: "term", termId: w.S.terms[0]!.id });
    expect(v.students.map((x) => [x.subjects.find((q) => q.subjectId === computer.id)!.fullMarks, x.percent, x.ranks.class])).toEqual([["50.00", "56.67", 1], ["50.00", "56.67", 1]]);
  });

  it("gives no verdict to a child with no marks at all, and no empty card", async () => {
    const w = await one(1);
    const late = await w.S.kid(w.c.id, w.c.sections[0]!, "2026-06-15");
    await w.type(w.kids[0]!.id, "60");
    expect((await w.see(late.id)).passed).toBeNull();
    expect((await w.see(late.id, { kind: "final" })).outcome).toBeNull();
    expect(await w.publish()).toMatchObject({ issued: 1 });
    expect((await w.S.view(w.c.id, w.t)).publication.cardsDiffer).toBe(0);
  });

  it("does not round marks on the way: 1 out of 150 stays 1", async () => {
    const w = await one(1, [{ name: "Written", max: 150, pass: 50 }]);
    await w.type(w.kids[0]!.id, "1");
    await setup(w.S, { choice: "one_only", lines: [line(w.e.id)] });
    await setup(w.S, { kind: "final", termId: null, choice: "one_only", lines: [{ ...line(w.e.id), sources: [{ termId: w.S.terms[0]!.id }] }], final: { whenFailed: "not_promoted", compartmentMaxSubjects: null, minAttendancePercent: null } });
    expect((await w.see(w.kids[0]!.id, { kind: "final" })).subjects[0]!.marks).toBe("1.00");
  });

  it("follows a child who wrote one section's paper and then changed section", async () => {
    const S = await school(); const c = await S.klass(); const s = await S.subject(c.id, "Maths"); const k = await S.kid(c.id, c.sections[0]!); const e = await S.exam(0);
    const pa = await S.paper(e.id, c.id, s.id, "2026-05-10", W100, { sectionId: c.sections[0]! });
    await S.paper(e.id, c.id, s.id, "2026-05-10", W100, { sectionId: c.sections[1]! });
    await S.enter(pa, c.sections[0]!, [{ studentId: k.id, componentId: pa.comps[0]!.id, marks: "80" }]);
    const t = { kind: "exam", examId: e.id };
    await S.publish(c.id, t, (await S.view(c.id, t)).digest);
    await enrollmentService.moveEnrollment(S.scope, k.enrollment, { classId: c.id, sectionId: c.sections[1]! }, S.userId);
    const v = await S.view(c.id, t);
    expect([v.students[0]!.percent, v.students[0]!.incomplete]).toEqual(["80.00", false]);
    expect(await attempt(() => S.publish(c.id, t, v.digest, { reason: "moved" }))).toBe("ok");
  });
});

describe("second chances", () => {
  async function failedAndPassed(capped = true, comps = W100) {
    const w = await one(2);
    await w.type(w.kids[0]!.id, "20");
    await w.type(w.kids[1]!.id, "80");
    const sup = await w.S.exam(0, { examType: "supplementary", linkedExamId: w.e.id, supplementaryCappedAtPass: capped, countsTowardTermResult: false });
    const ps = await w.S.paper(sup.id, w.c.id, w.s.id, "2026-06-10", comps);
    return { ...w, sup, ps };
  }
  it("asks for marks only from those who failed", async () => {
    const w = await failedAndPassed();
    const grid = await examMarksService.entryGrid(w.S.scope, w.sup.id, w.ps.id);
    expect(JSON.stringify(grid)).toContain(w.kids[0]!.id);
    expect(JSON.stringify(grid)).not.toContain(w.kids[1]!.id);
    await w.type(w.kids[0]!.id, "70", 0, w.ps);
    expect(await attempt(() => examConfigService.transition(w.S.scope, { id: w.sup.id, target: "under_verification" } as never))).toBe("ok");
    const m = (await w.see()).subjects[0]!;
    expect([m.marks, m.passed]).toEqual(["33.00", true]);
  });
  it("never lowers a child who had passed, and reads a shorter paper on the first paper's marks", async () => {
    const w = await failedAndPassed(false, [{ name: "Written", max: 50, pass: 17 }]);
    await w.type(w.kids[0]!.id, "30", 0, w.ps);
    await w.type(w.kids[1]!.id, "20", 0, w.ps);
    expect((await w.see(w.kids[0]!.id)).subjects[0]!.marks).toBe("60.00");
    expect((await w.see(w.kids[1]!.id)).subjects[0]!.marks).toBe("80.00");
  });
});

describe("cases that got stuck", () => {
  it("a child added after publishing can be given marks, and gets a card", async () => {
    const w = await one(1);
    await w.type(w.kids[0]!.id, "50");
    await w.publish();
    const late = await w.S.kid(w.c.id, w.c.sections[0]!);
    expect((await w.type(late.id, "70")).failed).toEqual([]);
    expect(await w.publish(w.t, { reason: "one more" })).toMatchObject({ issued: 1 });
    // A published mark still only changes by a correction.
    expect((await w.type(late.id, "99")).failed).toHaveLength(1);
    expect((await w.see(late.id)).percent).toBe("70.00");
  });
  it("a child who joined after the paper doesn't hold up the results, even with a mark typed and cleared", async () => {
    const w = await one(1);
    const late = await w.S.kid(w.c.id, w.c.sections[0]!, "2026-06-15");
    await w.type(w.kids[0]!.id, "20");
    await w.type(late.id, "20");
    await w.S.enter(w.p, w.c.sections[0]!, [{ studentId: late.id, componentId: w.p.comps[0]!.id, marks: null }]);
    expect((await w.see(late.id)).incomplete).toBe(false);
    expect(await attempt(() => examConfigService.transition(w.S.scope, { id: w.e.id, target: "under_verification" } as never))).toBe("ok");
  });
  it("a term with a once-a-term subject can be published on its default", async () => {
    const w = await one(1);
    const conduct = await w.S.subject(w.c.id, "Conduct", { graded: true, oncePerTerm: true });
    const second = await w.S.exam(0, { carriesTermGrades: true });
    const p2 = await w.S.paper(second.id, w.c.id, w.s.id, "2026-07-10", W100);
    const pc = await w.S.paper(second.id, w.c.id, conduct.id, "2026-07-10", W100, { isTermGrade: true });
    await w.type(w.kids[0]!.id, "50");
    await w.type(w.kids[0]!.id, "70", 0, p2);
    await w.S.enter(pc, w.c.sections[0]!, [{ studentId: w.kids[0]!.id, componentId: pc.comps[0]!.id, grade: "A" }]);
    await w.publish();
    await w.publish({ kind: "exam", examId: second.id });
    const term = { kind: "term", termId: w.S.terms[0]!.id };
    expect(await w.publish(term, { confirmDefault: true })).toMatchObject({ issued: 1 });
    expect((await w.see(w.kids[0]!.id, term)).percent).toBe("70.00");
  });
  it("a final on its default keeps the school's older compartment setting when published", async () => {
    const w = await one(1);
    await db.insert(T.passCriteria).values({ ...w.S.base, academicYearId: w.S.year.id, compartmentAllowed: true, maxSubjectsForCompartment: 2 });
    const later = await w.S.exam(1);
    const p2 = await w.S.paper(later.id, w.c.id, w.s.id, "2026-11-10", W100);
    await w.type(w.kids[0]!.id, "50");
    await w.type(w.kids[0]!.id, "20", 0, p2);
    await w.publish();
    await w.publish({ kind: "exam", examId: later.id });
    expect(await w.publish({ kind: "final" }, { confirmDefault: true })).toMatchObject({ issued: 1 });
    expect((await w.see(w.kids[0]!.id, { kind: "final" })).outcome).toBe("compartment");
  });
  it("a final doesn't wait for a term that has nothing in it", async () => {
    const w = await one(1);
    const mock = await w.S.exam(1, { examType: "mock" });
    const pm = await w.S.paper(mock.id, w.c.id, w.s.id, "2026-11-10", W100);
    await w.type(w.kids[0]!.id, "50");
    await w.type(w.kids[0]!.id, "60", 0, pm);
    const both = w.S.terms.map((t) => ({ ...line(w.e.id), sources: [{ termId: t.id }] }));
    await setup(w.S, { kind: "final", termId: null, lines: both, final: { whenFailed: "not_promoted", compartmentMaxSubjects: null, minAttendancePercent: null } });
    expect(await attempt(() => w.publish({ kind: "final" }))).toContain("Publish every term");
    await w.publish();
    expect(await w.publish({ kind: "final" })).toMatchObject({ issued: 1 });
  });
  it("ranks by percentage when the scale has no grade points to rank by", async () => {
    const w = await one(2);
    await w.type(w.kids[0]!.id, "60");
    await w.type(w.kids[1]!.id, "90");
    await setup(w.S, { kind: "exam", termId: null, examId: w.e.id, choice: "one_only", lines: [line(w.e.id)], rankBy: "grade_point", final: null });
    const v = await w.S.view(w.c.id, { kind: "exam", examId: w.e.id });
    expect(v.students.find((s) => s.studentId === w.kids[1]!.id)!.ranks.class).toBe(1);
    expect(v.students.find((s) => s.studentId === w.kids[0]!.id)!.ranks.class).toBe(2);
  });
  it("one more school day doesn't mark every published card as changed", async () => {
    const w = await one(2);
    for (const k of w.kids) await w.type(k.id, "60");
    await db.insert(T.academicCalendar).values(["2026-12-21", "2026-12-22"].map((date) => ({ ...w.S.base, academicYearId: w.S.year.id, date, dayType: "working" })) as never);
    const mark = (date: string) => attendanceService.markAttendance(w.S.scope, { sectionId: w.c.sections[0]!, date, entries: w.kids.map((k) => ({ studentId: k.id, status: "present" })) } as never, w.S.userId);
    await mark("2026-12-21");
    await w.publish();
    await w.publish({ kind: "final" }, { confirmDefault: true });
    await mark("2026-12-22");
    expect((await w.S.view(w.c.id, { kind: "final" })).publication.cardsDiffer).toBe(0);
  });
});

describe("two people at once", () => {
  it("checking a mark while it is being published leaves it published", async () => {
    const w = await one(2);
    for (const k of w.kids) await w.type(k.id, "60");
    const v = await w.S.view(w.c.id, w.t);
    const ids = (await rowsOf(w.p.id)).map((r) => r.id);
    const input = { componentResultIds: ids, sectionId: w.c.sections[0]!, subjectId: w.s.id } as never;
    let published!: Promise<string>, checked!: Promise<string>;
    await db.transaction(async (tx) => {
      await tx.select().from(T.studentComponentResults).where(inArray(T.studentComponentResults.id, ids)).for("update");
      published = attempt(() => w.S.publish(w.c.id, w.t, v.digest));
      await sleep(400);
      checked = attempt(() => examMarksService.verifyComponentResults(w.S.scope, w.S.userId, input));
      await sleep(300);
    });
    await Promise.all([published, checked]);
    await attempt(() => examMarksService.unverifyComponentResults(w.S.scope, w.S.userId, input));
    if ((await published) === "ok") expect((await rowsOf(w.p.id)).map((r) => r.resultStatus)).toEqual(["published", "published"]);
    else expect(await w.publish()).toMatchObject({ issued: 2 });
  });
  it("an exam can't be sent back to marks entry in the middle of publishing", async () => {
    const w = await one(1, W100, { status: "under_verification" });
    await w.type(w.kids[0]!.id, "60");
    const v = await w.S.view(w.c.id, w.t);
    let published!: Promise<string>, back!: Promise<string>;
    await db.transaction(async (tx) => {
      await tx.execute(sql`select 1 from exams where id = ${w.e.id} for no key update`);
      published = attempt(() => w.S.publish(w.c.id, w.t, v.digest));
      await sleep(400);
      back = attempt(() => examConfigService.transition(w.S.scope, { id: w.e.id, target: "marks_entry" } as never));
      await sleep(300);
    });
    expect(await published).toBe("ok");
    expect(await back).not.toBe("ok");
    expect((await db.select().from(T.exams).where(eq(T.exams.id, w.e.id)))[0]!.status).toBe("published");
  });
  it("publish pressed three times issues one set of cards", async () => {
    const w = await one(3);
    for (const k of w.kids) await w.type(k.id, "60");
    const v = await w.S.view(w.c.id, w.t);
    await Promise.all([1, 2, 3].map(() => attempt(() => w.S.publish(w.c.id, w.t, v.digest))));
    expect(await db.select().from(T.publishedReportCards).where(eq(T.publishedReportCards.examId, w.e.id))).toHaveLength(3);
  });
  it("no child is left in a section retired at the same moment", async () => {
    const S = await school();
    for (let i = 0; i < 10; i++) {
      const c = await S.klass(["A"]);
      const [st] = await db.insert(T.students).values({ ...S.base, admissionNumber: `R${i}-${S.userId}`, firstName: "R", lastName: "R", dateOfBirth: "2015-01-01", gender: "male" }).returning();
      await Promise.all([
        attempt(() => enrollmentService.createEnrollment(S.scope, { studentId: st!.id, academicYearId: S.year.id, classId: c.id, sectionId: c.sections[0]!, enrollmentDate: "2026-05-01" } as never)),
        sleep(i % 6).then(() => attempt(() => academicService.deactivateSection(S.scope, c.sections[0]!))),
      ]);
      const [sec] = await db.select().from(T.sections).where(eq(T.sections.id, c.sections[0]!));
      const inside = await db.select().from(T.studentEnrollments).where(eq(T.studentEnrollments.sectionId, c.sections[0]!));
      expect(sec!.status === "active" || inside.length === 0).toBe(true);
    }
  });
  it("no marks are left behind by a class change at the same moment", async () => {
    const S = await school();
    for (let i = 0; i < 10; i++) {
      const c = await S.klass(["A"]); const d = await S.klass(["A"]); const s = await S.subject(c.id, "M"); const k = await S.kid(c.id, c.sections[0]!); const e = await S.exam(0);
      const p = await S.paper(e.id, c.id, s.id, "2026-05-10", W100);
      await Promise.all([
        attempt(() => enrollmentService.moveEnrollment(S.scope, k.enrollment, { classId: d.id, sectionId: d.sections[0]! }, S.userId)),
        sleep((i * 3) % 16).then(() => attempt(() => S.enter(p, c.sections[0]!, [{ studentId: k.id, componentId: p.comps[0]!.id, marks: "60" }]))),
      ]);
      const [en] = await db.select().from(T.studentEnrollments).where(eq(T.studentEnrollments.id, k.enrollment));
      expect(en!.classId === c.id || (await rowsOf(p.id)).length === 0).toBe(true);
    }
  });
});

describe("things the server let through", () => {
  it("adjustments stay between 0 and full marks, in this class's subjects, one at a time", async () => {
    const w = await one(1);
    const other = await w.S.subject((await w.S.klass()).id, "Other class");
    await w.type(w.kids[0]!.id, "95");
    const adjust = (marks: string, subjectId = w.s.id) => attempt(() => resultNotesService.setAdjustment(w.S.scope, w.S.userId, { academicYearId: w.S.year.id, classId: w.c.id, target: w.t, studentId: w.kids[0]!.id, subjectId, marks, reason: "test" } as never));
    expect(await adjust("20")).toContain("more than the subject's full marks");
    expect(await adjust("-500")).toContain("below 0");
    expect(await adjust("5", other.id)).not.toBe("ok");
    expect((await w.see()).subjects[0]!.marks).toBe("95.00");
    expect(await Promise.all([adjust("2"), adjust("2"), adjust("2")])).toEqual(["ok", "ok", "ok"]);
    expect((await w.see()).subjects[0]!.marks).toBe("97.00");
    expect(await db.select().from(T.resultAdjustments).where(and(eq(T.resultAdjustments.studentId, w.kids[0]!.id), eq(T.resultAdjustments.isActive, true)))).toHaveLength(1);
  });
  it("a correction obeys the rules marks entry does", async () => {
    const w = await one(1);
    await w.type(w.kids[0]!.id, "60");
    await w.publish();
    const [r] = await rowsOf(w.p.id);
    const fix = (o: Record<string, unknown>) => attempt(() => resultsPublishService.correctMark(w.S.scope, w.S.userId, { componentResultId: r!.id, marks: null, grade: null, isAbsent: false, isMedical: false, isExempted: false, exemptionType: null, reason: "test", revisionType: "marks_correction", ...o } as never));
    expect(await fix({ marks: "-20" })).toContain("negative");
    expect(await fix({ marks: "150" })).toContain("full marks");
    expect(await fix({ grade: "A" })).toContain("takes marks");
    expect((await w.see()).percent).toBe("60.00");
    expect(await fix({ marks: "61" })).toBe("ok");
  });
  it("a marks subject refuses a grade", async () => {
    const w = await one(1);
    expect((await w.S.enter(w.p, w.c.sections[0]!, [{ studentId: w.kids[0]!.id, componentId: w.p.comps[0]!.id, grade: "B" }])).failed).toHaveLength(1);
  });
  it("papers must fit the school, class, section and session", async () => {
    const w = await one(1, W100, { status: "draft" });
    const X = await school(); const xc = await X.klass(); const c2 = await w.S.klass(); const only2 = await w.S.subject(c2.id, "Only class 2");
    const extra = await w.S.subject(w.c.id, "Extra");
    const save = (o: Record<string, unknown>) => attempt(() => examConfigService.saveSchedules(w.S.scope, { id: w.e.id, schedules: [{ classId: w.c.id, subjectId: extra.id, examDate: "2026-05-10", startTime: "09:00", durationMinutes: 60, ...o }] } as never));
    expect(await save({ classId: xc.id })).not.toBe("ok");
    expect(await save({ subjectId: only2.id })).not.toBe("ok");
    expect(await save({ sectionId: c2.sections[0] })).not.toBe("ok");
    expect(await save({ examDate: "2031-01-01" })).toContain("outside session");
    expect(await save({})).toBe("ok");
  });
  it("a typed pass mark stays; a default one follows the parts", async () => {
    const w = await one(1, W100, { status: "draft" });
    const part = (passMarks: string) => ({ id: w.p.id, components: [{ name: "Written", maxMarks: "100", passMarks, weightagePercentage: "100", isMandatoryPass: false }] }) as never;
    const stored = async () => (await db.select().from(T.examSubjectSchedules).where(eq(T.examSubjectSchedules.id, w.p.id)))[0]!;
    await examConfigService.saveComponents(w.S.scope, part("40"));
    expect(await stored()).toMatchObject({ passMarks: "40.00", passMarksOwn: false });
    const paper = (o: object) => examConfigService.saveSchedules(w.S.scope, { id: w.e.id, schedules: [{ classId: w.c.id, subjectId: w.s.id, examDate: "2026-05-10", startTime: "09:00", durationMinutes: 60, ...o }] } as never);
    await paper({ passMarks: "50" });
    await examConfigService.saveComponents(w.S.scope, part("35"));
    expect(await stored()).toMatchObject({ passMarks: "50.00", passMarksOwn: true });
    await paper({ passMarks: null });
    expect(await stored()).toMatchObject({ passMarks: "35.00", passMarksOwn: false });
  });
});
